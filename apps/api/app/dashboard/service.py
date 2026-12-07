"""Dashboard aggregate queries — raw SQL on transactions.

금액 부호 규칙:
- 지출(출금)은 양수, 수입(입금)은 음수.
- 취소 행(is_canceled)은 음수로 저장되며 **지출을 차감**한다(수입 아님). 카드사 명세서는
  취소를 "원거래 행(+) + 취소 행(−)" 한 쌍으로 내려주므로 둘을 더하면 0이 된다.

effective_category는 transactions의 생성 컬럼(= COALESCE(user_category_override, category)).
"""
import re
from datetime import date
from decimal import Decimal
from uuid import UUID

import asyncpg

from app.categorization.cost_type import (
    FIXED,
    FIXED_CATEGORIES,
    NON_SPENDING_CATEGORIES,
    VARIABLE,
)

_MONTH_RE = re.compile(r"^\d{4}-\d{2}$")

# 집계 조건의 단일 출처 — budgets도 이것을 쓴다. {ns}는 NON_SPENDING_CATEGORIES 파라미터 자리.
# 합계 제외 카테고리(카드대금·내 계좌 이체)는 지출·수입 어디에도 넣지 않는다.
# 취소 행은 음수로 포함돼 지출을 상계한다.
SPEND_SQL = "(amount > 0 OR is_canceled) AND NOT (effective_category = ANY({ns}::text[]))"
# 건수는 실제 결제 행만 센다(취소 행 제외).
PURCHASE_SQL = "amount > 0 AND NOT (effective_category = ANY({ns}::text[]))"
# 상수(NON_SPENDING_CATEGORIES)로만 만든다 — 사용자 입력이 들어가지 않는다.
INCOME_SQL = (
    "amount < 0 AND NOT is_canceled AND effective_category NOT IN ("
    + ", ".join(f"'{c}'" for c in NON_SPENDING_CATEGORIES)
    + ")"
)


def validate_month(s: str) -> None:
    month_start(s)


def month_start(s: str) -> date:
    """'2026-05' → date(2026, 5, 1). 형식·범위가 틀리면 ValueError."""
    if not _MONTH_RE.match(s):
        raise ValueError(f"invalid month format: {s!r}")
    return date(int(s[:4]), int(s[5:7]), 1)


def next_month_start(d: date) -> date:
    return date(d.year + 1, 1, 1) if d.month == 12 else date(d.year, d.month + 1, 1)


def month_range(s: str) -> tuple[date, date]:
    """월 문자열 → [시작일, 다음 달 시작일). txn_date 인덱스를 타는 범위 조건용."""
    start = month_start(s)
    return start, next_month_start(start)


def _prev_month(month: str) -> str:
    """2026-05 → 2026-04, 2026-01 → 2025-12."""
    y, m = int(month[:4]), int(month[5:7])
    if m == 1:
        return f"{y - 1:04d}-12"
    return f"{y:04d}-{m - 1:02d}"


async def summary(conn: asyncpg.Connection, user_id: UUID, month: str) -> dict:
    start, end = month_range(month)
    prev = _prev_month(month)
    prev_start = month_start(prev)

    spend = SPEND_SQL.format(ns="$5")
    purchase = PURCHASE_SQL.format(ns="$5")
    # 고정 상수끼리만 결합(사용자 입력 없음) → S608 오탐.
    row = await conn.fetchrow(
        f"""
        SELECT COALESCE(SUM(amount) FILTER (WHERE txn_date >= $3 AND {spend}), 0)::numeric
                 AS total,
               COUNT(*) FILTER (WHERE txn_date >= $3 AND {purchase}) AS cnt,
               COALESCE(SUM(amount) FILTER (WHERE txn_date < $3 AND {spend}), 0)::numeric
                 AS prev_total,
               COALESCE(SUM(-amount) FILTER (WHERE txn_date >= $3 AND {INCOME_SQL}), 0)::numeric
                 AS income
        FROM transactions
        WHERE user_id = $1 AND txn_date >= $2 AND txn_date < $4
        """,  # noqa: S608
        user_id, prev_start, start, end, list(NON_SPENDING_CATEGORIES),
    )

    cur_total = Decimal(row["total"])
    prev_total = Decimal(row["prev_total"])
    income_total = Decimal(row["income"])
    net_savings = income_total - cur_total

    diff_pct: float | None = None
    if prev_total > 0:
        diff_pct = float((cur_total - prev_total) / prev_total * 100)

    savings_rate: float | None = None
    if income_total > 0:
        savings_rate = float(net_savings / income_total * 100)

    return {
        "month": month,
        "total_amount": cur_total,
        "transaction_count": row["cnt"],
        "prev_month": prev,
        "prev_month_total": prev_total,
        "prev_month_diff_pct": diff_pct,
        "income_total": income_total,
        "net_savings": net_savings,
        "savings_rate": savings_rate,
    }


async def by_category(conn: asyncpg.Connection, user_id: UUID, month: str) -> list[dict]:
    start, end = month_range(month)
    # 취소가 원거래와 다른 달에 떨어지면 합계가 0 이하가 될 수 있다 → 차트에서는 숨긴다
    # (월 총지출 summary에는 차감이 그대로 반영된다).
    rows = await conn.fetch(
        f"""
        SELECT effective_category AS category,
               SUM(amount)::numeric AS amount,
               COUNT(*) FILTER (WHERE amount > 0) AS count
        FROM transactions
        WHERE user_id = $1 AND txn_date >= $2 AND txn_date < $3
          AND {SPEND_SQL.format(ns="$4")}
        GROUP BY effective_category
        HAVING SUM(amount) > 0
        ORDER BY amount DESC
        """,  # noqa: S608
        user_id, start, end, list(NON_SPENDING_CATEGORIES),
    )
    return [{"category": r["category"], "amount": r["amount"], "count": r["count"]} for r in rows]


async def by_day(conn: asyncpg.Connection, user_id: UUID, month: str) -> list[dict]:
    """달력용 일별 집계. 거래가 있는 날만 돌려준다(없는 날은 호출부가 0으로 본다).

    지출·수입 기준은 summary와 같다 → 일별 지출을 모두 더하면 월 지출 총액과 일치한다.
    전액 취소된 날은 지출 0, 원거래가 다른 달인 취소만 있는 날은 음수가 될 수 있다.
    """
    start, end = month_range(month)
    spend = SPEND_SQL.format(ns="$4")
    rows = await conn.fetch(
        f"""
        SELECT txn_date,
               COALESCE(SUM(amount) FILTER (WHERE {spend}), 0)::numeric AS expense,
               COALESCE(SUM(-amount) FILTER (WHERE {INCOME_SQL}), 0)::numeric AS income,
               COUNT(*) AS count
        FROM transactions
        WHERE user_id = $1 AND txn_date >= $2 AND txn_date < $3
        GROUP BY txn_date
        ORDER BY txn_date
        """,  # noqa: S608
        user_id, start, end, list(NON_SPENDING_CATEGORIES),
    )
    return [
        {"date": r["txn_date"], "expense": r["expense"], "income": r["income"],
         "count": r["count"]}
        for r in rows
    ]


async def by_payment_method(conn: asyncpg.Connection, user_id: UUID, month: str) -> list[dict]:
    """결제수단별(카드별·현금·계좌이체) 지출. 기준은 summary와 같다
    (취소 상계, 카드대금·내 계좌 이체 제외).

    취소가 원거래와 다른 달에 떨어져 합계가 0 이하인 결제수단은 숨긴다(by_category와 같음).
    """
    start, end = month_range(month)
    rows = await conn.fetch(
        f"""
        SELECT t.effective_payment_method AS method,
               n.name,
               SUM(t.amount)::numeric AS amount,
               COUNT(*) FILTER (WHERE t.amount > 0) AS count
        FROM transactions t
        LEFT JOIN payment_method_names n
          ON n.user_id = t.user_id AND n.method = t.effective_payment_method
        WHERE t.user_id = $1 AND t.txn_date >= $2 AND t.txn_date < $3
          AND {SPEND_SQL.format(ns="$4")}
        GROUP BY t.effective_payment_method, n.name
        HAVING SUM(t.amount) > 0
        ORDER BY amount DESC
        """,  # noqa: S608
        user_id, start, end, list(NON_SPENDING_CATEGORIES),
    )
    return [dict(r) for r in rows]


async def by_cost_type(conn: asyncpg.Connection, user_id: UUID, month: str) -> list[dict]:
    """고정비·변동비 합계와 그 안의 카테고리별 지출. 항상 [고정비, 변동비] 순서로 둘 다 돌려준다.

    기준은 summary와 같다(취소 상계, 카드대금·내 계좌 이체 제외) → 두 합계를 더하면 월 지출 총액.
    합계가 0 이하인 카테고리(다른 달 거래의 취소만 있는 경우)는 합계에는 넣고 목록에서는 숨긴다.
    고정비 여부는 카테고리가 정한다: 기본 카테고리는 FIXED_CATEGORIES, 추가 카테고리는
    user_categories.cost_type.
    """
    start, end = month_range(month)
    rows = await conn.fetch(
        f"""
        SELECT t.effective_category AS category,
               (t.effective_category = ANY($5::text[])
                OR COALESCE(uc.cost_type = 'fixed', false)) AS is_fixed,
               SUM(t.amount)::numeric AS amount,
               COUNT(*) FILTER (WHERE t.amount > 0) AS count
        FROM transactions t
        LEFT JOIN user_categories uc
          ON uc.user_id = t.user_id AND uc.key = t.effective_category
        WHERE t.user_id = $1 AND t.txn_date >= $2 AND t.txn_date < $3
          AND {SPEND_SQL.format(ns="$4")}
        GROUP BY t.effective_category, uc.cost_type
        ORDER BY amount DESC
        """,  # noqa: S608
        user_id, start, end, list(NON_SPENDING_CATEGORIES), list(FIXED_CATEGORIES),
    )
    buckets: dict[str, dict] = {
        t: {"cost_type": t, "amount": Decimal(0), "count": 0, "categories": []}
        for t in (FIXED, VARIABLE)
    }
    for r in rows:
        bucket = buckets[FIXED if r["is_fixed"] else VARIABLE]
        bucket["amount"] += r["amount"]
        bucket["count"] += r["count"]
        if r["amount"] > 0:
            bucket["categories"].append(
                {"category": r["category"], "amount": r["amount"], "count": r["count"]}
            )
    return list(buckets.values())


async def cashflow_by_month(conn: asyncpg.Connection, user_id: UUID, last_n: int) -> list[dict]:
    if not (1 <= last_n <= 24):
        raise ValueError(f"last_n out of range: {last_n}")
    # 창은 "오늘"이 아니라 사용자의 마지막 거래 월 기준 —
    # 명세서를 몇 달 늦게 올려도 추세가 비지 않는다.
    # 첫 거래 월 이전은 자르고, 사이의 빈 달은 0으로 채워 차트 축이 연속되게 한다.
    rows = await conn.fetch(
        f"""
        WITH bounds AS (
            SELECT date_trunc('month', MIN(txn_date))::date AS lo,
                   date_trunc('month', MAX(txn_date))::date AS hi
            FROM transactions WHERE user_id = $1
        ), months AS (
            SELECT generate_series(
                       GREATEST(lo, (hi - ($2 - 1) * INTERVAL '1 month')::date),
                       hi, INTERVAL '1 month')::date AS m
            FROM bounds WHERE hi IS NOT NULL
        )
        SELECT to_char(months.m, 'YYYY-MM') AS month,
               COALESCE(SUM(amount) FILTER (WHERE {SPEND_SQL.format(ns="$3")}), 0)::numeric
                 AS expense,
               COALESCE(SUM(-amount) FILTER (WHERE {INCOME_SQL}), 0)::numeric AS income
        FROM months
        LEFT JOIN transactions t
          ON t.user_id = $1
         AND t.txn_date >= months.m
         AND t.txn_date < months.m + INTERVAL '1 month'
        GROUP BY months.m
        ORDER BY months.m ASC
        """,  # noqa: S608
        user_id, last_n, list(NON_SPENDING_CATEGORIES),
    )
    return [{"month": r["month"], "expense": r["expense"], "income": r["income"]} for r in rows]


async def category_trend(conn: asyncpg.Connection, user_id: UUID, last_n: int) -> dict:
    """최근 last_n개월의 카테고리별 월 지출. 창과 집계 기준은 cashflow_by_month와 같다
    (마지막 거래 월 기준, 취소 상계, 카드대금·내 계좌 이체 제외)
    — 달마다 카테고리 합 = 그 달 지출."""
    if not (1 <= last_n <= 24):
        raise ValueError(f"last_n out of range: {last_n}")
    rows = await conn.fetch(
        f"""
        WITH bounds AS (
            SELECT date_trunc('month', MIN(txn_date))::date AS lo,
                   date_trunc('month', MAX(txn_date))::date AS hi
            FROM transactions WHERE user_id = $1
        ), months AS (
            SELECT generate_series(
                       GREATEST(lo, (hi - ($2 - 1) * INTERVAL '1 month')::date),
                       hi, INTERVAL '1 month')::date AS m
            FROM bounds WHERE hi IS NOT NULL
        )
        SELECT to_char(months.m, 'YYYY-MM') AS month,
               t.effective_category AS category,
               SUM(t.amount)::numeric AS amount
        FROM months
        LEFT JOIN transactions t
          ON t.user_id = $1
         AND t.txn_date >= months.m
         AND t.txn_date < months.m + INTERVAL '1 month'
         AND {SPEND_SQL.format(ns="$3")}
        GROUP BY months.m, t.effective_category
        ORDER BY months.m ASC
        """,  # noqa: S608
        user_id, last_n, list(NON_SPENDING_CATEGORIES),
    )
    months = list(dict.fromkeys(r["month"] for r in rows))
    index = {m: i for i, m in enumerate(months)}
    by_cat: dict[str, list[Decimal]] = {}
    for r in rows:
        if r["category"] is None:  # 거래가 없는 달 (LEFT JOIN의 빈 행)
            continue
        amounts = by_cat.setdefault(r["category"], [Decimal(0)] * len(months))
        amounts[index[r["month"]]] = r["amount"]
    # 창 전체에서 상계 후 0인 카테고리는 뺀다. 합이 큰 순.
    totals = {c: sum(a, Decimal(0)) for c, a in by_cat.items() if any(a)}
    order = sorted(totals, key=lambda c: (-totals[c], c))
    return {
        "months": months,
        "categories": [
            {"category": c, "amounts": by_cat[c], "total": totals[c]} for c in order
        ],
    }


async def top_merchants(
    conn: asyncpg.Connection, user_id: UUID, month: str, limit: int,
) -> list[dict]:
    start, end = month_range(month)
    if not (1 <= limit <= 20):
        raise ValueError(f"limit out of range: {limit}")
    rows = await conn.fetch(
        f"""
        SELECT COALESCE(merchant_normalized, merchant_raw) AS merchant,
               SUM(amount)::numeric AS amount,
               COUNT(*) FILTER (WHERE amount > 0) AS count
        FROM transactions
        WHERE user_id = $1 AND txn_date >= $2 AND txn_date < $3
          AND {SPEND_SQL.format(ns="$5")}
        GROUP BY COALESCE(merchant_normalized, merchant_raw)
        HAVING SUM(amount) > 0
        ORDER BY amount DESC
        LIMIT $4
        """,  # noqa: S608
        user_id, start, end, limit, list(NON_SPENDING_CATEGORIES),
    )
    # 응답 필드명은 merchant_raw 유지(프론트 무변경) — 값은 대표(정규화) 가맹점명.
    return [
        {"merchant_raw": r["merchant"], "amount": r["amount"], "count": r["count"]}
        for r in rows
    ]
