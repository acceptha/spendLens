"""카테고리 분류 오케스트레이터.

흐름: rulebook → redis cache → LLM 사용 가능 여부 → 예산 체크 → LLM → 캐시 저장 + 사용량 기록
LLM 호출/파싱 실패 시 silent fallback to "unknown" (업로드 흐름 안 끊김).
"""
import logging
from uuid import UUID

import asyncpg

from app.categorization import budget, cache, llm, rulebook
from app.settings import settings

logger = logging.getLogger(__name__)


async def classify(merchant_raw: str) -> str:
    # 1. 룰북
    cat = rulebook.match(merchant_raw)
    if cat is not None:
        return cat

    # 2. Redis 캐시
    cached = await cache.get(merchant_raw)
    if cached is not None:
        return cached

    # 3. LLM 사용 가능 여부 — 키가 없으면(placeholder) 실패할 호출을 하지 않는다.
    if not settings.llm_enabled:
        return "unknown"

    # 4. 예산 체크
    if not await budget.has_room():
        return "unknown"

    # 5. LLM 호출 — 어떤 실패든 silent fallback ("unknown") 으로 업로드 흐름 보호
    try:
        cat, usage = await llm.classify_one(merchant_raw)
    except Exception as exc:  # noqa: BLE001 — intentional broad catch
        logger.warning("LLM classify failed for merchant=%r: %s", merchant_raw, exc)
        return "unknown"

    # 6. 캐시 저장 → 사용량 기록 순서 (cache.set 실패 시 record_usage 안 함; 반대 순서면
    #    LLM 결과 재호출 위험 — 현재 순서가 best-effort MVP에 더 안전)
    await cache.set(merchant_raw, cat)
    await budget.record_usage(
        input_tokens=usage.input_tokens,
        output_tokens=usage.output_tokens,
        merchant=cache.normalize_merchant(merchant_raw),
    )
    return cat


async def learned_categories(conn: asyncpg.Connection, user_id: UUID) -> dict[str, str]:
    """사용자가 직접 고친 카테고리를 정규화 가맹점별로 모은다 (가장 최근 거래의 수정 우선).

    업로드 시 같은 가맹점(브랜드)은 룰북/LLM보다 이 값을 먼저 써서, 한 번 고친 분류가
    다음 달 명세서에도 이어지게 한다.
    """
    rows = await conn.fetch(
        """
        SELECT DISTINCT ON (merchant_normalized) merchant_normalized, user_category_override
        FROM transactions
        WHERE user_id = $1
          AND user_category_override IS NOT NULL
          AND merchant_normalized IS NOT NULL AND merchant_normalized <> ''
        ORDER BY merchant_normalized, txn_date DESC, created_at DESC
        """,
        user_id,
    )
    return {r["merchant_normalized"]: r["user_category_override"] for r in rows}
