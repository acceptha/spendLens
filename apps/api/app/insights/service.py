"""월간 인사이트 오케스트레이터.

흐름: 캐시 조회 → (force or miss) 예산 체크 → 집계 수집 → LLM → 캐시 UPSERT.
캐시는 monthly_insights(user_id, month) PK. payload는 jsonb.
"""
import json
from uuid import UUID

import asyncpg

from app.categories.service import category_names
from app.categorization import budget
from app.dashboard import service as dash
from app.insights import llm, rules
from app.settings import settings


class BudgetExceededError(Exception):
    """월간 LLM 예산 초과 — 라우터에서 503."""


async def get_cached(conn: asyncpg.Connection, user_id: UUID, month: str) -> dict | None:
    row = await conn.fetchrow(
        "SELECT payload, generated_at FROM monthly_insights WHERE user_id = $1 AND month = $2",
        user_id, month,
    )
    if row is None:
        return None
    payload = row["payload"]
    if isinstance(payload, str):
        payload = json.loads(payload)
    return {
        "month": month,
        "summary": payload["summary"],
        "highlights": payload["highlights"],
        "generated_at": row["generated_at"],
    }


async def _collect_aggregates(conn: asyncpg.Connection, user_id: UUID, month: str) -> dict:
    summary = await dash.summary(conn, user_id, month)
    by_category = await dash.by_category(conn, user_id, month)
    top_merchants = await dash.top_merchants(conn, user_id, month, limit=5)
    by_cost_type = await dash.by_cost_type(conn, user_id, month)
    return {
        "month": month,
        "summary": summary,
        "by_category": by_category,
        # 추가 카테고리 키('custom:…') → 사용자가 붙인 이름
        "category_names": await category_names(conn, user_id),
        "top_merchants": top_merchants,
        "by_cost_type": by_cost_type,
    }


async def generate(
    conn: asyncpg.Connection, user_id: UUID, month: str, *, force: bool
) -> dict:
    dash.validate_month(month)  # raises ValueError → 라우터 400
    if not force:
        cached = await get_cached(conn, user_id, month)
        if cached is not None:
            return cached

    aggregates = await _collect_aggregates(conn, user_id, month)

    if settings.llm_enabled:
        # 키가 설정된 경우에만 LLM 사용. 예산 가드 유지.
        if not await budget.has_room():
            raise BudgetExceededError()
        try:
            result, usage = await llm.generate_insight(aggregates)
        except llm.InsightError:
            # 키가 설정돼 있으나 실제 호출 실패(무효 키·네트워크·파싱 등) →
            # 502로 끝내지 않고 룰 기반으로 폴백. 인사이트는 항상 생성된다.
            result = rules.build_insight(aggregates)
        else:
            await budget.record_usage(
                input_tokens=usage.input_tokens,
                output_tokens=usage.output_tokens,
                merchant=f"insight:{month}",
                purpose="insight",
            )
    else:
        # 키 없음(placeholder) → 룰 기반 폴백 (예산/토큰 소모 없음).
        result = rules.build_insight(aggregates)

    payload = {"summary": result["summary"], "highlights": result["highlights"]}
    row = await conn.fetchrow(
        """
        INSERT INTO monthly_insights (user_id, month, payload)
        VALUES ($1, $2, $3::jsonb)
        ON CONFLICT (user_id, month)
        DO UPDATE SET payload = EXCLUDED.payload, generated_at = now()
        RETURNING generated_at
        """,
        user_id, month, json.dumps(payload, ensure_ascii=False),
    )
    return {
        "month": month,
        "summary": payload["summary"],
        "highlights": payload["highlights"],
        "generated_at": row["generated_at"],
    }
