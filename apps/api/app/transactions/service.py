import asyncio
import hashlib
import json
from collections import Counter
from collections.abc import Awaitable, Callable
from datetime import date, datetime
from decimal import Decimal
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

import asyncpg

from app.categories.service import hidden_categories, without_hidden
from app.categorization.cost_type import by_direction
from app.categorization.merchant import normalize_merchant
from app.categorization.service import classify as _classify_category
from app.categorization.service import learned_categories
from app.db import acquire
from app.transactions.schemas import TransactionIn


def compute_dedup_hash(
    user_id: UUID,
    source_type: str,
    approval_no: str | None,
    *,
    fallback_date: date,
    fallback_amount: Decimal,
    fallback_merchant: str,
    is_canceled: bool = False,
    occurrence: int = 1,
) -> str:
    """업로드 중복 판정 키.

    - 승인번호가 있으면 승인번호가 거래의 고유 ID. 단 취소 행은 원거래와 **같은 승인번호**로
      내려오므로(삼성카드) `cancel` 표식을 붙여 원거래와 충돌하지 않게 한다.
    - 승인번호가 없으면(우리카드·하나은행) 날짜+금액+가맹점. 같은 날 같은 가게에서 같은
      금액을 여러 번 쓴 정상 거래가 하나로 합쳐지지 않도록, 같은 파일 안의 n번째(n≥2)
      동일 행에는 `#n`을 붙인다. 첫 번째 행의 키는 예전과 같아 기존 데이터와 호환된다.
    """
    if approval_no:
        payload = f"{user_id}|{source_type}|approval:{approval_no}"
        if is_canceled:
            # normalize: 25000 / 25000.0 / 25000.00 이 같은 문자열이 되게.
            payload += f"|cancel:{abs(fallback_amount).normalize()}"
    else:
        # 취소 행은 예전에 절댓값으로 저장·해시했다 → 같은 키가 나오도록 절댓값 유지.
        amount = abs(fallback_amount) if is_canceled else fallback_amount
        payload = (
            f"{user_id}|{source_type}|fb:"
            f"{fallback_date.isoformat()}|{amount}|{fallback_merchant}"
        )
        if occurrence > 1:
            payload += f"|#{occurrence}"
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


_CLASSIFY_CONCURRENCY = 8  # 한 번의 업로드·가져오기가 동시에 여는 분류(LLM) 호출 수


async def categorize_transactions(
    user_id: UUID,
    txns: list[TransactionIn],
    *,
    classify: Callable[[str], Awaitable[str]] = _classify_category,
) -> None:
    """저장 전 거래에 카테고리를 채운다(업로드·자동 가져오기 공용). txns를 제자리에서 고친다.

    사용자가 고쳐 둔 분류가 먼저. 자동 분류는 이체의 방향(받은 돈/보낸 돈)을 금액으로 정한다.
    사용자가 삭제한 기본 카테고리로 분류되면 미분류(수입이면 받은 돈)로 둔다.
    """
    async with acquire() as conn:
        learned = await learned_categories(conn, user_id)
        hidden = await hidden_categories(conn, user_id)
    # 분류(Redis·LLM 왕복)는 가맹점당 한 번만, 그리고 동시에 — LLM 호출은 건당 0.5~1초라
    # 순차로 돌리면 처음 보는 가맹점이 많은 명세서에서 수십 초가 걸린다.
    pending = list(dict.fromkeys(
        tx.merchant_raw for tx in txns
        if normalize_merchant(tx.merchant_raw) not in learned
    ))
    limiter = asyncio.Semaphore(_CLASSIFY_CONCURRENCY)

    async def _classify(merchant: str) -> str:
        async with limiter:
            return await classify(merchant)

    classified = dict(zip(
        pending, await asyncio.gather(*(_classify(m) for m in pending)), strict=True
    ))
    for tx in txns:
        tx.category = without_hidden(
            learned.get(normalize_merchant(tx.merchant_raw))
            or by_direction(classified[tx.merchant_raw], tx.amount),
            hidden,
        )


async def insert_transactions(
    conn: asyncpg.Connection,
    user_id: UUID,
    source_file_id: UUID,
    source_type: str,
    txns: list[TransactionIn],
) -> tuple[int, int]:
    """Insert with ON CONFLICT DO NOTHING. Returns (inserted, skipped).

    호출자가 트랜잭션으로 감싼다 — 중간 실패 시 반쪽 업로드가 남지 않게.
    """
    inserted = 0
    skipped = 0
    seen: Counter[str] = Counter()  # 승인번호 없는 행의 파일 내 등장 횟수
    for t in txns:
        occurrence = 1
        if not t.approval_no:
            base = compute_dedup_hash(
                user_id, source_type, None,
                fallback_date=t.txn_date, fallback_amount=t.amount,
                fallback_merchant=t.merchant_raw, is_canceled=t.is_canceled,
            )
            seen[base] += 1
            occurrence = seen[base]
        dedup = compute_dedup_hash(
            user_id, source_type, t.approval_no,
            fallback_date=t.txn_date,
            fallback_amount=t.amount,
            fallback_merchant=t.merchant_raw,
            is_canceled=t.is_canceled,
            occurrence=occurrence,
        )
        result = await conn.fetchrow(
            """
            INSERT INTO transactions (
              user_id, source_file_id, source_type,
              txn_date, txn_time, amount, merchant_raw, merchant_normalized,
              approval_no, card_last4, installment_months,
              is_canceled, category, dedup_hash, raw_row
            ) VALUES (
              $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::jsonb
            )
            ON CONFLICT (user_id, dedup_hash) DO NOTHING
            RETURNING id
            """,
            user_id, source_file_id, source_type,
            t.txn_date, t.txn_time, t.amount, t.merchant_raw,
            normalize_merchant(t.merchant_raw),
            t.approval_no, t.card_last4, t.installment_months,
            t.is_canceled, t.category, dedup,
            json.dumps(t.raw_row, default=str, ensure_ascii=False),
        )
        if result is not None:
            inserted += 1
        else:
            skipped += 1
    return inserted, skipped


async def update_category(
    conn: asyncpg.Connection,
    user_id: UUID,
    transaction_id: UUID,
    category: str,
) -> bool:
    """Set user_category_override for one transaction owned by user_id.

    Returns True if updated, False if not found or owned by a different user.
    Caller must validate `category` (categories.service.category_exists).
    """
    row = await conn.fetchrow(
        """
        UPDATE transactions
        SET user_category_override = $3
        WHERE id = $2 AND user_id = $1
        RETURNING id
        """,
        user_id, transaction_id, category,
    )
    return row is not None


async def update_payment_method(
    conn: asyncpg.Connection,
    user_id: UUID,
    transaction_id: UUID,
    payment_method: str | None,
) -> bool:
    """결제수단을 사용자가 지정(null이면 자동값으로 되돌림). 없거나 남의 거래면 False.

    호출자가 값을 검증한다(PaymentMethodPatchRequest).
    """
    row = await conn.fetchrow(
        """
        UPDATE transactions
        SET payment_method_override = $3
        WHERE id = $2 AND user_id = $1
        RETURNING id
        """,
        user_id, transaction_id, payment_method,
    )
    return row is not None


async def list_payment_methods(conn: asyncpg.Connection, user_id: UUID) -> list[dict]:
    """사용자의 거래에 실제로 쓰인 결제수단과 붙여 둔 이름. 많이 쓴 순."""
    rows = await conn.fetch(
        """
        SELECT t.effective_payment_method AS method, n.name, COUNT(*) AS count
        FROM transactions t
        LEFT JOIN payment_method_names n
          ON n.user_id = t.user_id AND n.method = t.effective_payment_method
        WHERE t.user_id = $1
        GROUP BY t.effective_payment_method, n.name
        ORDER BY count DESC, method
        """,
        user_id,
    )
    return [dict(r) for r in rows]


async def set_payment_method_name(
    conn: asyncpg.Connection, user_id: UUID, method: str, name: str | None
) -> None:
    """결제수단에 이름을 붙인다. name이 None이면 지운다."""
    if name is None:
        await conn.execute(
            "DELETE FROM payment_method_names WHERE user_id = $1 AND method = $2",
            user_id, method,
        )
        return
    await conn.execute(
        """
        INSERT INTO payment_method_names (user_id, method, name) VALUES ($1, $2, $3)
        ON CONFLICT (user_id, method) DO UPDATE SET name = EXCLUDED.name
        """,
        user_id, method, name,
    )


async def remove_transaction(
    conn: asyncpg.Connection,
    user_id: UUID,
    transaction_id: UUID,
) -> bool:
    """Delete one transaction owned by user_id. False if not found / not owned.

    하드 삭제 — 같은 명세서를 다시 올리면 dedup_hash가 비어 있으므로 다시 들어온다.
    """
    row = await conn.fetchrow(
        "DELETE FROM transactions WHERE id = $2 AND user_id = $1 RETURNING id",
        user_id, transaction_id,
    )
    return row is not None


async def same_merchant_pending(
    conn: asyncpg.Connection, user_id: UUID, transaction_id: UUID
) -> tuple[int, str | None]:
    """이 거래와 같은 정규화 가맹점의 다른 거래 중, 이 거래의 카테고리로 바꿀 수 있는 건수.

    대상: 같은 사용자, 사용자가 직접 고치지 않은 거래(override NULL), 카테고리가 다른 것.
    Returns (건수, 정규화 가맹점명). 가맹점명이 비어 있으면 (0, None).
    """
    row = await conn.fetchrow(
        """
        SELECT t.merchant_normalized AS merchant,
               (SELECT COUNT(*) FROM transactions o
                WHERE o.user_id = $1 AND o.id <> t.id
                  AND o.merchant_normalized = t.merchant_normalized
                  AND o.user_category_override IS NULL
                  AND o.category <> t.effective_category) AS pending
        FROM transactions t
        WHERE t.id = $2 AND t.user_id = $1
        """,
        user_id, transaction_id,
    )
    if row is None or not row["merchant"]:
        return 0, None
    return row["pending"], row["merchant"]


async def apply_category_to_merchant(
    conn: asyncpg.Connection, user_id: UUID, transaction_id: UUID
) -> int | None:
    """이 거래의 카테고리를 같은 가맹점의 대상 거래(same_merchant_pending 기준)에 일괄 적용.

    사용자 수정(override)으로 기록되어 이후 업로드 학습에도 반영된다.
    Returns 갱신 건수, 거래가 없거나 다른 사용자 것이면 None.
    """
    exists = await conn.fetchval(
        "SELECT 1 FROM transactions WHERE id = $2 AND user_id = $1", user_id, transaction_id
    )
    if exists is None:
        return None
    rows = await conn.fetch(
        """
        WITH t AS (
            SELECT merchant_normalized AS m, effective_category AS c
            FROM transactions WHERE id = $2 AND user_id = $1
        )
        UPDATE transactions o SET user_category_override = t.c
        FROM t
        WHERE o.user_id = $1 AND o.id <> $2
          AND t.m IS NOT NULL AND t.m <> ''
          AND o.merchant_normalized = t.m
          AND o.user_category_override IS NULL
          AND o.category <> t.c
        RETURNING o.id
        """,
        user_id, transaction_id,
    )
    return len(rows)


def today_kst() -> date:
    return datetime.now(ZoneInfo("Asia/Seoul")).date()


async def insert_manual(
    conn: asyncpg.Connection,
    user_id: UUID,
    *,
    txn_date: date,
    amount: Decimal,
    merchant: str,
    category: str,
    payment_method: str | None = None,
) -> UUID:
    """직접 입력 거래 1건 저장. source_type='manual'.

    업로드 dedup 대상이 아니다 — 같은 날 같은 금액을 두 번 써도 둘 다 기록돼야 하므로
    dedup_hash는 매번 고유값. 직접 입력은 출처로 결제수단을 알 수 없으므로 사용자가 고른
    값을 지정값(override)으로 저장한다.
    """
    return await conn.fetchval(
        """
        INSERT INTO transactions (
          user_id, source_type, txn_date, amount, merchant_raw, merchant_normalized,
          category, dedup_hash, raw_row, payment_method_override
        ) VALUES ($1, 'manual', $2, $3, $4, $5, $6, $7, '{}'::jsonb, $8)
        RETURNING id
        """,
        user_id, txn_date, amount, merchant, normalize_merchant(merchant), category,
        f"manual:{uuid4()}", payment_method,
    )
