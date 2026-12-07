from datetime import date
from decimal import Decimal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app.auth.deps import current_user_id
from app.dashboard import service
from app.db import acquire

router = APIRouter(prefix="/dashboard", tags=["dashboard"])


class SummaryResponse(BaseModel):
    month: str
    total_amount: Decimal
    transaction_count: int
    prev_month: str
    prev_month_total: Decimal
    prev_month_diff_pct: float | None
    income_total: Decimal
    net_savings: Decimal
    savings_rate: float | None


class CategoryBucket(BaseModel):
    category: str
    amount: Decimal
    count: int


class CashflowBucket(BaseModel):
    month: str
    expense: Decimal
    income: Decimal


class CategoryTrendSeries(BaseModel):
    category: str
    amounts: list[Decimal]  # months와 같은 순서·길이
    total: Decimal


class CategoryTrendResponse(BaseModel):
    months: list[str]
    categories: list[CategoryTrendSeries]


class DayBucket(BaseModel):
    date: date
    expense: Decimal
    income: Decimal
    count: int


class MerchantBucket(BaseModel):
    merchant_raw: str
    amount: Decimal
    count: int


class PaymentMethodBucket(BaseModel):
    method: str  # 결제수단 키 (app.transactions.payment)
    name: str | None
    amount: Decimal
    count: int


class CostTypeBucket(BaseModel):
    cost_type: str  # "fixed" | "variable" (app.categorization.cost_type)
    amount: Decimal
    count: int
    categories: list[CategoryBucket]  # 금액 큰 순


@router.get("/summary", response_model=SummaryResponse)
async def get_summary(
    month: str,
    user_id: UUID = Depends(current_user_id),  # noqa: B008
) -> SummaryResponse:
    try:
        async with acquire() as conn:
            data = await service.summary(conn, user_id, month)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="INVALID_MONTH_FORMAT") from exc
    return SummaryResponse(**data)


@router.get("/by-category", response_model=list[CategoryBucket])
async def get_by_category(
    month: str,
    user_id: UUID = Depends(current_user_id),  # noqa: B008
) -> list[CategoryBucket]:
    try:
        async with acquire() as conn:
            rows = await service.by_category(conn, user_id, month)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="INVALID_MONTH_FORMAT") from exc
    return [CategoryBucket(**r) for r in rows]


@router.get("/by-day", response_model=list[DayBucket], summary="달력용 일별 지출·수입")
async def get_by_day(
    month: str,
    user_id: UUID = Depends(current_user_id),  # noqa: B008
) -> list[DayBucket]:
    try:
        async with acquire() as conn:
            rows = await service.by_day(conn, user_id, month)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="INVALID_MONTH_FORMAT") from exc
    return [DayBucket(**r) for r in rows]


@router.get("/cashflow-by-month", response_model=list[CashflowBucket])
async def get_cashflow_by_month(
    last_n: int = 6,
    user_id: UUID = Depends(current_user_id),  # noqa: B008
) -> list[CashflowBucket]:
    try:
        async with acquire() as conn:
            rows = await service.cashflow_by_month(conn, user_id, last_n)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="INVALID_LAST_N") from exc
    return [CashflowBucket(**r) for r in rows]


@router.get("/category-trend", response_model=CategoryTrendResponse,
            summary="카테고리별 월 지출 추이")
async def get_category_trend(
    last_n: int = 6,
    user_id: UUID = Depends(current_user_id),  # noqa: B008
) -> CategoryTrendResponse:
    try:
        async with acquire() as conn:
            data = await service.category_trend(conn, user_id, last_n)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="INVALID_LAST_N") from exc
    return CategoryTrendResponse(**data)


@router.get("/by-payment-method", response_model=list[PaymentMethodBucket],
            summary="결제수단별(카드별·현금·계좌이체) 지출")
async def get_by_payment_method(
    month: str,
    user_id: UUID = Depends(current_user_id),  # noqa: B008
) -> list[PaymentMethodBucket]:
    try:
        async with acquire() as conn:
            rows = await service.by_payment_method(conn, user_id, month)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="INVALID_MONTH_FORMAT") from exc
    return [PaymentMethodBucket(**r) for r in rows]


@router.get("/by-cost-type", response_model=list[CostTypeBucket],
            summary="고정비·변동비 합계와 카테고리별 지출")
async def get_by_cost_type(
    month: str,
    user_id: UUID = Depends(current_user_id),  # noqa: B008
) -> list[CostTypeBucket]:
    try:
        async with acquire() as conn:
            rows = await service.by_cost_type(conn, user_id, month)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="INVALID_MONTH_FORMAT") from exc
    return [CostTypeBucket(**r) for r in rows]


@router.get("/top-merchants", response_model=list[MerchantBucket])
async def get_top_merchants(
    month: str,
    limit: int = 5,
    user_id: UUID = Depends(current_user_id),  # noqa: B008
) -> list[MerchantBucket]:
    try:
        async with acquire() as conn:
            rows = await service.top_merchants(conn, user_id, month, limit)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="INVALID_PARAMETER") from exc
    return [MerchantBucket(**r) for r in rows]
