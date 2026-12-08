"""카드사 연결과 내역 가져오기.

카드사 로그인·조회는 조회 업체가 카드사 사이트를 거치느라 수십 초가 걸린다. 요청을 붙잡아
두면 프록시 타임아웃에 걸리므로, 연결과 가져오기는 **백그라운드 작업**으로 돌리고 화면은
GET /connections 를 다시 물어 상태를 본다.

- 진행 중 표시: Redis `conn:busy:{user}:{기관}` = connecting | syncing (TTL — 서버가 중간에
  죽어도 스스로 풀린다). 같은 기관의 작업이 겹치지 않게 하는 잠금이기도 하다.
- 연결 실패 사유: 아직 DB 행이 없으므로 Redis `conn:error:{user}:{기관}` 에 잠깐 둔다.
- 가져오기 실패 사유·마지막 결과: connections 행.
"""
import asyncio
import json
import logging
from collections import Counter
from datetime import date, timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid4

import asyncpg

from app.db import acquire
from app.providers import Provider, ProviderError, source_type
from app.redis_client import acquire_redis
from app.transactions.schemas import TransactionIn
from app.transactions.service import categorize_transactions, insert_transactions, today_kst

logger = logging.getLogger(__name__)

FIRST_SYNC_DAYS = 90  # 처음 가져올 때 거슬러 올라가는 기간
OVERLAP_DAYS = 7      # 이후에는 지난번 끝에서 이만큼 겹쳐 받는다 — 늦게 올라온 승인·취소를 잡는다
_BUSY_TTL = 600
_ERROR_TTL = 600

_tasks: set[asyncio.Task[None]] = set()


def _busy_key(user_id: UUID, institution: str) -> str:
    return f"conn:busy:{user_id}:{institution}"


def _error_key(user_id: UUID, institution: str) -> str:
    return f"conn:error:{user_id}:{institution}"


async def claim(user_id: UUID, institution: str, state: str) -> bool:
    """이 기관의 작업을 맡는다. 이미 진행 중이면 False."""
    async with acquire_redis() as r:
        return bool(await r.set(_busy_key(user_id, institution), state, nx=True, ex=_BUSY_TTL))


async def release(user_id: UUID, institution: str) -> None:
    async with acquire_redis() as r:
        await r.delete(_busy_key(user_id, institution))


def spawn(coro: Any) -> None:
    """백그라운드 작업 시작. 끝날 때까지 참조를 쥐고 있는다(가비지 컬렉션 방지)."""
    task = asyncio.create_task(coro)
    _tasks.add(task)
    task.add_done_callback(_tasks.discard)


async def wait_idle() -> None:
    """진행 중인 작업이 모두 끝날 때까지 기다린다(테스트용)."""
    while _tasks:
        await asyncio.gather(*list(_tasks), return_exceptions=True)


def _error_json(exc: Exception) -> str:
    if isinstance(exc, ProviderError):
        return json.dumps({"code": exc.code, "message": exc.message}, ensure_ascii=False)
    return json.dumps({"code": "INTERNAL", "message": ""})


async def list_connections(
    conn: asyncpg.Connection, user_id: UUID, provider: Provider
) -> list[dict[str, Any]]:
    rows = {
        r["institution"]: r
        for r in await conn.fetch(
            """
            SELECT institution, last_synced_at, last_error, last_inserted, last_skipped
            FROM connections WHERE user_id = $1 AND provider = $2
            """,
            user_id, provider.NAME,
        )
    }
    keys = [i.key for i in provider.INSTITUTIONS]
    async with acquire_redis() as r:
        busy = await r.mget([_busy_key(user_id, k) for k in keys])
        errors = await r.mget([_error_key(user_id, k) for k in keys])
    out = []
    for inst, busy_state, connect_error in zip(provider.INSTITUTIONS, busy, errors, strict=True):
        row = rows.get(inst.key)
        error = (row["last_error"] if row else None) or connect_error
        out.append({
            "institution": inst.key,
            "name": inst.name,
            "state": busy_state or ("connected" if row else "none"),
            "last_synced_at": row["last_synced_at"] if row else None,
            "last_inserted": row["last_inserted"] if row else None,
            "last_skipped": row["last_skipped"] if row else None,
            "error": json.loads(error) if error else None,
        })
    return out


async def connected_institutions(
    conn: asyncpg.Connection, user_id: UUID, provider: Provider
) -> list[str]:
    rows = await conn.fetch(
        "SELECT institution FROM connections WHERE user_id = $1 AND provider = $2 "
        "ORDER BY institution",
        user_id, provider.NAME,
    )
    return [r["institution"] for r in rows]


async def _connected_id(
    conn: asyncpg.Connection, user_id: UUID, provider: Provider
) -> str | None:
    """이 사용자가 이 업체에서 쓰는 connected_id — 카드사가 여러 곳이어도 하나다."""
    return await conn.fetchval(
        "SELECT connected_id FROM connections WHERE user_id = $1 AND provider = $2 LIMIT 1",
        user_id, provider.NAME,
    )


async def run_connect(
    provider: Provider, user_id: UUID, institution: str, login_id: str, password: str
) -> None:
    """카드사를 연결하고 이어서 첫 가져오기까지 한다. claim()을 얻은 뒤 spawn으로 부른다."""
    try:
        async with acquire_redis() as r:
            await r.delete(_error_key(user_id, institution))
        async with acquire() as conn:
            existing = await _connected_id(conn, user_id, provider)
        connected_id = await provider.register(existing, institution, login_id, password)
        async with acquire() as conn:
            await conn.execute(
                """
                INSERT INTO connections (user_id, institution, provider, connected_id)
                VALUES ($1, $2, $3, $4)
                ON CONFLICT (user_id, institution) DO UPDATE
                  SET provider = EXCLUDED.provider, connected_id = EXCLUDED.connected_id,
                      last_error = NULL
                """,
                user_id, institution, provider.NAME, connected_id,
            )
    except Exception as exc:  # noqa: BLE001 — 어떤 실패든 사유를 남기고 잠금을 푼다
        if not isinstance(exc, ProviderError):
            logger.exception("connect failed institution=%s", institution)
        async with acquire_redis() as r:
            await r.set(_error_key(user_id, institution), _error_json(exc), ex=_ERROR_TTL)
        await release(user_id, institution)
        return
    async with acquire_redis() as r:
        await r.set(_busy_key(user_id, institution), "syncing", ex=_BUSY_TTL)
    await run_sync(provider, user_id, institution)


async def _drop_already_uploaded(
    conn: asyncpg.Connection,
    user_id: UUID,
    institution: str,
    own_source: str,
    txns: list[TransactionIn],
    start: date,
    end: date,
) -> tuple[list[TransactionIn], int]:
    """같은 카드사의 엑셀로 이미 올린 거래와 겹치는 것을 뺀다. (남은 거래, 뺀 수)

    엑셀 내역에는 승인번호가 없는 카드사가 있어(우리카드) 날짜·금액·취소 여부로 맞춘다.
    엑셀에 n건 있으면 가져온 것 중 n건을 뺀다. 어느 것을 뺄지가 가져올 때마다 달라지면
    뺐던 거래가 다음에 들어와 중복이 되므로, 항상 같은 순서(날짜·승인번호)로 고른다.
    """
    rows = await conn.fetch(
        """
        SELECT txn_date, abs(amount) AS amount, is_canceled, count(*) AS n
        FROM transactions
        WHERE user_id = $1 AND source_type LIKE $2 AND source_type <> $3
          AND txn_date BETWEEN $4 AND $5
        GROUP BY 1, 2, 3
        """,
        user_id, institution + "%", own_source, start, end,
    )
    uploaded: Counter[tuple[date, Decimal, bool]] = Counter(
        {(r["txn_date"], r["amount"].normalize(), r["is_canceled"]): r["n"] for r in rows}
    )
    kept: list[TransactionIn] = []
    for t in sorted(txns, key=lambda t: (t.txn_date, t.approval_no or "", t.is_canceled)):
        key = (t.txn_date, abs(t.amount).normalize(), t.is_canceled)
        if uploaded[key] > 0:
            uploaded[key] -= 1
        else:
            kept.append(t)
    return kept, len(txns) - len(kept)


async def run_sync(provider: Provider, user_id: UUID, institution: str) -> None:
    """한 카드사의 승인내역을 가져와 저장한다. claim()을 얻은 뒤 spawn으로 부른다."""
    try:
        async with acquire() as conn:
            row = await conn.fetchrow(
                "SELECT connected_id, synced_through FROM connections "
                "WHERE user_id = $1 AND institution = $2 AND provider = $3",
                user_id, institution, provider.NAME,
            )
        if row is None:
            return
        end = today_kst()
        start = (
            row["synced_through"] - timedelta(days=OVERLAP_DAYS)
            if row["synced_through"] else end - timedelta(days=FIRST_SYNC_DAYS)
        )
        own_source = source_type(institution, provider.NAME)
        name = next(i.name for i in provider.INSTITUTIONS if i.key == institution)
        try:
            txns = await provider.fetch_card_approvals(
                row["connected_id"], institution, start, end)
            total = len(txns)
            async with acquire() as conn:
                txns, overlapped = await _drop_already_uploaded(
                    conn, user_id, institution, own_source, txns, start, end)
            await categorize_transactions(user_id, txns)
            source_file_id = uuid4()
            async with acquire() as conn, conn.transaction():
                await conn.execute(
                    """
                    INSERT INTO source_files
                      (id, user_id, source_type, filename, rows_total, rows_inserted, rows_skipped)
                    VALUES ($1, $2, $3, $4, $5, 0, 0)
                    """,
                    source_file_id, user_id, own_source, f"{name} 자동 가져오기", total,
                )
                inserted, skipped = await insert_transactions(
                    conn, user_id, source_file_id, own_source, txns)
                skipped += overlapped
                await conn.execute(
                    "UPDATE source_files SET rows_inserted = $1, rows_skipped = $2 WHERE id = $3",
                    inserted, skipped, source_file_id,
                )
                await conn.execute(
                    """
                    UPDATE connections
                    SET last_synced_at = now(), synced_through = $3, last_error = NULL,
                        last_inserted = $4, last_skipped = $5
                    WHERE user_id = $1 AND institution = $2
                    """,
                    user_id, institution, end, inserted, skipped,
                )
        except Exception as exc:  # noqa: BLE001 — 어떤 실패든 사유를 남긴다
            if not isinstance(exc, ProviderError):
                logger.exception("sync failed institution=%s", institution)
            async with acquire() as conn:
                await conn.execute(
                    "UPDATE connections SET last_error = $3 "
                    "WHERE user_id = $1 AND institution = $2",
                    user_id, institution, _error_json(exc),
                )
    finally:
        await release(user_id, institution)


async def disconnect(
    conn: asyncpg.Connection, provider: Provider, user_id: UUID, institution: str
) -> bool:
    """연결 해제 — 업체에 등록된 로그인을 지우고 행을 지운다. 연결이 없었으면 False.

    업체 쪽 삭제가 실패하면 ProviderError가 그대로 올라가고 행은 남는다(다시 시도할 수 있게).
    이미 가져온 거래는 지우지 않는다.
    """
    connected_id = await conn.fetchval(
        "SELECT connected_id FROM connections "
        "WHERE user_id = $1 AND institution = $2 AND provider = $3",
        user_id, institution, provider.NAME,
    )
    if connected_id is None:
        return False
    await provider.unregister(connected_id, institution)
    await conn.execute(
        "DELETE FROM connections WHERE user_id = $1 AND institution = $2", user_id, institution)
    async with acquire_redis() as r:
        await r.delete(_error_key(user_id, institution))
    return True
