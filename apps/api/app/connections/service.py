"""카드사 연결과 내역 가져오기.

카드사 로그인·조회는 조회 업체가 카드사 사이트를 거치느라 수십 초가 걸린다. 요청을 붙잡아
두면 프록시 타임아웃에 걸리므로, 연결과 가져오기는 **백그라운드 작업**으로 돌리고 화면은
GET /connections 를 다시 물어 상태를 본다.

- 진행 중 표시: Redis `conn:busy:{user}:{기관}` = `<connecting|syncing>|<작업 토큰>` (TTL —
  서버가 중간에 죽어도 스스로 풀린다). 같은 기관의 작업이 겹치지 않게 하는 잠금이기도 하다.
  토큰은 잠금의 주인을 가린다 — TTL이 지나 다른 작업이 새로 잡은 잠금을, 늦게 끝난 앞 작업이
  지우지 못하게.
- 서버가 내려갈 때(배포·재시작)는 shutdown()이 잠깐 기다렸다가 남은 작업을 취소한다. 취소된
  작업도 잠금은 풀고 끝나므로 화면이 TTL 동안 "가져오는 중"에 머물지 않는다.
- 연결 실패 사유: 아직 DB 행이 없으므로 Redis `conn:error:{user}:{기관}` 에 잠깐 둔다.
- 연결은 CONNECTION_HOURS 동안만 유지한다. 그동안은 로그인 정보를 다시 묻지 않고 가져올 수
  있고, 시간이 지나면 run_expiry_loop()가 업체에 등록된 카드사 로그인을 지우고 행도 지운다.
  만료된 행은 지워지기 전에도 "연결 안 됨"으로 취급한다.
- 로그인 거절 횟수: 카드사가 아이디·비밀번호를 거절한 연결 시도를 Redis
  `conn:badlogin:{user}:{기관}` 에 센다(연결에 성공하면 지운다). 카드사는 여러 번 틀리면 계정을
  잠그므로 화면이 지금까지 몇 번 틀렸는지 보여준다.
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
# 이후에는 지난번 끝에서 이만큼 겹쳐 받는다 — 늦게 올라온 승인·취소를 잡는다. 우리·NH농협카드는
# 취소가 원거래 행의 표시로만 오므로, 이 구간 밖에서 취소된 거래는 취소 행이 생기지 않는다.
# 겹친 거래는 dedup_hash로 걸러지고 조회 호출 수도 그대로라 넉넉하게 잡는다.
OVERLAP_DAYS = 30
CONNECTION_HOURS = 6  # 연결을 유지하는 시간 — 지나면 업체에 등록된 로그인을 지운다
_EXPIRY_SWEEP_SECONDS = 300  # 만료된 연결을 찾아 지우는 주기
_BUSY_TTL = 600
_ERROR_TTL = 600
# 카드사의 오류 횟수는 시간이 지나도 풀리지 않는다(로그인에 성공해야 풀린다) — 길게 기억한다.
_BAD_LOGIN_TTL = 30 * 86400
_SHUTDOWN_GRACE = 5.0  # 초 — 내려갈 때 진행 중인 작업을 기다려 주는 시간

# 잠금 값이 내 토큰으로 끝날 때만 지운다 / 바꾼다 (compare-and-delete, compare-and-set).
# ARGV[1] = "|<토큰>" — 상태 표시(connecting → syncing)가 바뀌었어도 토큰이 같으면 내 것이다.
_RELEASE_LUA = """
local v = redis.call('get', KEYS[1])
if v and string.sub(v, -string.len(ARGV[1])) == ARGV[1] then return redis.call('del', KEYS[1]) end
return 0
"""
_RESTATE_LUA = """
local v = redis.call('get', KEYS[1])
if v and string.sub(v, -string.len(ARGV[1])) == ARGV[1] then
  return redis.call('set', KEYS[1], ARGV[2], 'EX', ARGV[3])
end
return false
"""

_tasks: set[asyncio.Task[None]] = set()


def _busy_key(user_id: UUID, institution: str) -> str:
    return f"conn:busy:{user_id}:{institution}"


def _error_key(user_id: UUID, institution: str) -> str:
    return f"conn:error:{user_id}:{institution}"


def _bad_login_key(user_id: UUID, institution: str) -> str:
    return f"conn:badlogin:{user_id}:{institution}"


def _busy_value(state: str, token: str) -> str:
    return f"{state}|{token}"


def _busy_state(value: str | None) -> str | None:
    """화면에 보여줄 진행 상태. 만료 정리 중("expiring")은 사용자의 작업이 아니라 숨긴다."""
    state = value.split("|", 1)[0] if value else None
    return state if state in ("connecting", "syncing") else None


async def claim(user_id: UUID, institution: str, state: str) -> str | None:
    """이 기관의 작업을 맡는다. 맡았으면 작업 토큰, 이미 진행 중이면 None.

    토큰은 release()·작업 함수에 그대로 넘긴다.
    """
    token = uuid4().hex
    async with acquire_redis() as r:
        ok = await r.set(
            _busy_key(user_id, institution), _busy_value(state, token), nx=True, ex=_BUSY_TTL)
    return token if ok else None


async def release(user_id: UUID, institution: str, token: str) -> None:
    """내가 잡은 잠금만 푼다 — TTL이 지나 다른 작업이 새로 잡은 잠금은 그대로 둔다."""
    async with acquire_redis() as r:
        # execute_command — redis-py의 eval()은 동기·비동기 겸용 타입이라 타입 검사에 걸린다.
        await r.execute_command(
            "EVAL", _RELEASE_LUA, 1, _busy_key(user_id, institution), f"|{token}")


async def _restate(user_id: UUID, institution: str, token: str, state: str) -> None:
    """내 잠금의 상태 표시를 바꾸고 TTL을 새로 건다. 잠금이 이미 남의 것이면 건드리지 않는다."""
    async with acquire_redis() as r:
        await r.execute_command(
            "EVAL", _RESTATE_LUA, 1, _busy_key(user_id, institution),
            f"|{token}", _busy_value(state, token), _BUSY_TTL,
        )


def spawn(coro: Any) -> None:
    """백그라운드 작업 시작. 끝날 때까지 참조를 쥐고 있는다(가비지 컬렉션 방지)."""
    task = asyncio.create_task(coro)
    _tasks.add(task)
    task.add_done_callback(_tasks.discard)


async def wait_idle() -> None:
    """진행 중인 작업이 모두 끝날 때까지 기다린다(테스트용)."""
    while _tasks:
        await asyncio.gather(*list(_tasks), return_exceptions=True)


async def shutdown(grace: float = _SHUTDOWN_GRACE) -> None:
    """서버가 내려갈 때: 진행 중인 작업을 grace초 기다리고, 남은 것은 취소한다.

    DB·Redis 풀을 닫기 **전에** 부른다 — 취소된 작업이 잠금을 풀려면 Redis가 살아 있어야 한다.
    카드사 조회는 수십 초가 걸려 다 기다릴 수는 없다. 취소된 가져오기는 아무것도 저장하지 않은
    채 끝나고(저장은 한 트랜잭션), 사용자가 다시 누르면 같은 구간을 다시 받는다.
    """
    tasks = list(_tasks)
    if not tasks:
        return
    _, pending = await asyncio.wait(tasks, timeout=grace)
    if pending:
        logger.warning("shutdown: cancelling %d connection job(s)", len(pending))
        for task in pending:
            task.cancel()
        await asyncio.gather(*pending, return_exceptions=True)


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
            SELECT institution, last_synced_at, last_error, last_inserted, last_skipped,
                   expires_at
            FROM connections WHERE user_id = $1 AND provider = $2 AND expires_at > now()
            """,
            user_id, provider.NAME,
        )
    }
    keys = [i.key for i in provider.INSTITUTIONS]
    async with acquire_redis() as r:
        busy = await r.mget([_busy_key(user_id, k) for k in keys])
        errors = await r.mget([_error_key(user_id, k) for k in keys])
        bad_logins = await r.mget([_bad_login_key(user_id, k) for k in keys])
    out = []
    for inst, busy_state, connect_error, bad_login in zip(
        provider.INSTITUTIONS, busy, errors, bad_logins, strict=True
    ):
        row = rows.get(inst.key)
        error = (row["last_error"] if row else None) or connect_error
        out.append({
            "institution": inst.key,
            "name": inst.name,
            "state": _busy_state(busy_state) or ("connected" if row else "none"),
            "last_synced_at": row["last_synced_at"] if row else None,
            "last_inserted": row["last_inserted"] if row else None,
            "last_skipped": row["last_skipped"] if row else None,
            "expires_at": row["expires_at"] if row else None,
            "login_failures": int(bad_login or 0),
            "error": json.loads(error) if error else None,
        })
    return out


async def connected_institutions(
    conn: asyncpg.Connection, user_id: UUID, provider: Provider
) -> list[str]:
    rows = await conn.fetch(
        "SELECT institution FROM connections "
        "WHERE user_id = $1 AND provider = $2 AND expires_at > now() ORDER BY institution",
        user_id, provider.NAME,
    )
    return [r["institution"] for r in rows]


async def _connected_id(
    conn: asyncpg.Connection, user_id: UUID, provider: Provider
) -> str | None:
    """이 사용자가 이 업체에서 쓰는 connected_id — 카드사가 여러 곳이어도 하나다.

    만료됐지만 아직 지워지지 않은 행의 것도 쓴다(업체 쪽에는 그대로 살아 있다).
    """
    return await conn.fetchval(
        "SELECT connected_id FROM connections WHERE user_id = $1 AND provider = $2 LIMIT 1",
        user_id, provider.NAME,
    )


async def run_connect(
    provider: Provider, user_id: UUID, institution: str, login_id: str, password: str,
    token: str,
) -> None:
    """카드사를 연결하고 이어서 첫 가져오기까지 한다. claim()을 얻은 뒤 spawn으로 부른다."""
    handed_over = False  # 잠금을 run_sync에 넘겼는지 — 넘겼으면 푸는 것도 run_sync가 한다
    try:
        try:
            async with acquire_redis() as r:
                await r.delete(_error_key(user_id, institution))
            async with acquire() as conn:
                existing = await _connected_id(conn, user_id, provider)
                had_row = await conn.fetchval(
                    "SELECT true FROM connections WHERE user_id = $1 AND institution = $2",
                    user_id, institution,
                )
            connected_id = await provider.register(existing, institution, login_id, password)
            try:
                await _save_connection(user_id, institution, provider.NAME, connected_id)
            except Exception:
                # 업체에는 로그인이 등록됐는데 우리 쪽에 기록을 못 남겼다. 그대로 두면 지울
                # 방법(connected_id)을 잃은 채 로그인만 업체에 남으므로 되돌린다. 원래 연결돼
                # 있던 기관을 다시 연결하던 중이었다면 기존 연결이 살아 있으니 건드리지 않는다.
                if not had_row:
                    await _unregister_quietly(provider, connected_id, institution)
                raise
        except Exception as exc:  # noqa: BLE001 — 어떤 실패든 사유를 남긴다
            if not isinstance(exc, ProviderError):
                logger.exception("connect failed institution=%s", institution)
            async with acquire_redis() as r:
                await r.set(_error_key(user_id, institution), _error_json(exc), ex=_ERROR_TTL)
                if isinstance(exc, ProviderError) and provider.is_login_rejected(exc):
                    async with r.pipeline(transaction=True) as pipe:
                        pipe.incr(_bad_login_key(user_id, institution))
                        pipe.expire(_bad_login_key(user_id, institution), _BAD_LOGIN_TTL)
                        await pipe.execute()
            return
        async with acquire_redis() as r:
            await r.delete(_bad_login_key(user_id, institution))
        await _restate(user_id, institution, token, "syncing")
        handed_over = True
    finally:
        # 취소(서버 종료)로 빠져나갈 때도 잠금은 푼다.
        if not handed_over:
            await release(user_id, institution, token)
    await run_sync(provider, user_id, institution, token)


async def _save_connection(
    user_id: UUID, institution: str, provider_name: str, connected_id: str
) -> None:
    async with acquire() as conn:
        await conn.execute(
            """
            INSERT INTO connections (user_id, institution, provider, connected_id, expires_at)
            VALUES ($1, $2, $3, $4, now() + make_interval(hours => $5))
            ON CONFLICT (user_id, institution) DO UPDATE
              SET provider = EXCLUDED.provider, connected_id = EXCLUDED.connected_id,
                  expires_at = EXCLUDED.expires_at, last_error = NULL
            """,
            user_id, institution, provider_name, connected_id, CONNECTION_HOURS,
        )


async def _unregister_quietly(provider: Provider, connected_id: str, institution: str) -> None:
    try:
        await provider.unregister(connected_id, institution)
    except Exception:  # noqa: BLE001 — 되돌리기는 최선만 다한다. 원래 오류를 가리지 않는다
        logger.exception("could not roll back provider registration institution=%s", institution)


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


async def run_sync(provider: Provider, user_id: UUID, institution: str, token: str) -> None:
    """한 카드사의 승인내역을 가져와 저장한다. claim()을 얻은 뒤 spawn으로 부른다."""
    try:
        async with acquire() as conn:
            row = await conn.fetchrow(
                "SELECT connected_id, synced_through FROM connections "
                "WHERE user_id = $1 AND institution = $2 AND provider = $3 "
                "AND expires_at > now()",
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
        await release(user_id, institution, token)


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


async def expire_due(provider: Provider) -> int:
    """유지 시간이 지난 연결을 끝낸다 — 업체에 등록된 로그인을 지우고 행을 지운다. 끝낸 수.

    업체가 삭제를 거절하면 행을 남겨 다음 주기에 다시 시도한다(행이 있어야 지울 수 있다).
    그동안에도 만료된 행으로는 가져올 수 없다.
    """
    async with acquire() as conn:
        due = await conn.fetch(
            "SELECT user_id, institution FROM connections "
            "WHERE provider = $1 AND expires_at <= now() ORDER BY expires_at",
            provider.NAME,
        )
    ended = 0
    for row in due:
        user_id, institution = row["user_id"], row["institution"]
        # 사용자가 마침 다시 연결하는 중이면 건드리지 않는다 — 다음 주기에 다시 본다.
        token = await claim(user_id, institution, "expiring")
        if token is None:
            continue
        try:
            async with acquire() as conn:
                # 잠금을 얻은 뒤 다시 확인 — 그 사이 다시 연결해 시간이 늘었을 수 있다.
                connected_id = await conn.fetchval(
                    "SELECT connected_id FROM connections WHERE user_id = $1 "
                    "AND institution = $2 AND provider = $3 AND expires_at <= now()",
                    user_id, institution, provider.NAME,
                )
                if connected_id is None:
                    continue
                await provider.unregister(connected_id, institution)
                await conn.execute(
                    "DELETE FROM connections WHERE user_id = $1 AND institution = $2",
                    user_id, institution,
                )
            ended += 1
        except ProviderError as exc:
            logger.warning(
                "could not end expired connection institution=%s code=%s (will retry)",
                institution, exc.code,
            )
        finally:
            await release(user_id, institution, token)
    return ended


async def run_expiry_loop(interval: float = _EXPIRY_SWEEP_SECONDS) -> None:
    """만료된 연결을 주기적으로 끝낸다. 서버가 떠 있는 동안 돈다(main.lifespan이 시작·취소)."""
    from app.providers import get_provider

    while True:
        try:
            provider = get_provider()
            if provider is not None:
                ended = await expire_due(provider)
                if ended:
                    logger.info("ended %d expired card connection(s)", ended)
        except Exception:  # noqa: BLE001 — 한 번 실패해도 다음 주기는 돈다
            logger.exception("expiry sweep failed")
        await asyncio.sleep(interval)
