from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException

from app.auth.deps import current_user_id
from app.budgets import service
from app.budgets.schemas import BudgetSetRequest, BudgetStatusResponse
from app.categories.service import category_exists, is_custom_key
from app.db import acquire

router = APIRouter(prefix="/budgets", tags=["budgets"])


@router.get("/status", response_model=BudgetStatusResponse)
async def budget_status(
    month: str,
    user_id: UUID = Depends(current_user_id),  # noqa: B008
) -> BudgetStatusResponse:
    try:
        async with acquire() as conn:
            data = await service.status(conn, user_id, month, service.today_kst())
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="INVALID_MONTH_FORMAT") from exc
    return BudgetStatusResponse(**data)


@router.put("", status_code=204)
async def set_budget(
    req: BudgetSetRequest,
    user_id: UUID = Depends(current_user_id),  # noqa: B008
) -> None:
    async with acquire() as conn:
        # 총 지출, 삭제하지 않은 기본 카테고리(수입·이체·저축 제외), 본인이 추가한 카테고리.
        allowed = req.category == service.TOTAL or (
            (req.category in service.ALLOWED_CATEGORIES or is_custom_key(req.category))
            and await category_exists(conn, user_id, req.category)
        )
        if not allowed:
            raise HTTPException(status_code=400, detail="INVALID_CATEGORY")
        await service.set_budget(
            conn, user_id, req.category, req.amount, service.current_month()
        )
