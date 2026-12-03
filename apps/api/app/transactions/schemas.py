from datetime import date, time
from decimal import Decimal
from typing import Any

from pydantic import BaseModel, Field, field_validator

from app.transactions.payment import NAME_MAX_LENGTH, validate_payment_method


class TransactionIn(BaseModel):
    """One parsed row, before DB insert."""
    txn_date: date
    txn_time: time | None = None
    amount: Decimal
    merchant_raw: str
    approval_no: str | None = None
    card_last4: str | None = None
    installment_months: int | None = None
    is_canceled: bool = False
    category: str = "unknown"
    raw_row: dict[str, Any]


class TransactionOut(BaseModel):
    id: str
    txn_date: date
    txn_time: time | None
    amount: Decimal
    merchant_raw: str
    merchant_normalized: str | None
    approval_no: str | None
    card_last4: str | None
    installment_months: int | None
    is_canceled: bool
    category: str
    source_type: str  # 카드사/은행 파서 키 또는 "manual"(직접 입력)
    # W3 추가
    auto_category: str
    user_category_override: str | None
    effective_category: str
    # W4 — 필수/비필수 (파생)
    essential_override: bool | None
    effective_essential: bool
    # 결제수단 키(app.transactions.payment) — 사용자가 고친 값이 있으면 그 값, 없으면 자동값
    payment_method: str
    payment_method_override: str | None


class UploadResponse(BaseModel):
    uploaded: int
    skipped: int
    parse_errors: list[dict[str, Any]] = Field(default_factory=list)


from typing import Literal  # noqa: E402

from app.categories.service import validate_category_format  # noqa: E402


class TransactionPatchRequest(BaseModel):
    # 기본 카테고리 또는 추가 카테고리 키('custom:…'). 모양만 여기서 보고,
    # 추가 카테고리가 본인 것인지는 라우터가 확인한다(INVALID_CATEGORY).
    category: str

    @field_validator("category")
    @classmethod
    def _category_format(cls, v: str) -> str:
        return validate_category_format(v)


class TransactionPatchResponse(BaseModel):
    # 같은 가맹점에서 이 카테고리로 일괄 변경할 수 있는 거래 수 (웹이 "모두 변경" 제안에 사용)
    same_merchant_pending: int
    merchant: str | None


class ApplyToMerchantResponse(BaseModel):
    updated: int


class EssentialPatchRequest(BaseModel):
    essential_override: bool | None


class PaymentMethodPatchRequest(BaseModel):
    # null = 사용자 지정을 지우고 자동값으로 되돌린다
    payment_method: str | None

    @field_validator("payment_method")
    @classmethod
    def _known_method(cls, v: str | None) -> str | None:
        return None if v is None else validate_payment_method(v)


class PaymentMethodOut(BaseModel):
    method: str
    name: str | None  # 사용자가 붙인 이름("생활비 카드")
    count: int


class PaymentMethodNameRequest(BaseModel):
    method: str
    name: str | None  # null·빈 문자열 = 이름 지우기

    @field_validator("method")
    @classmethod
    def _known_method(cls, v: str) -> str:
        return validate_payment_method(v)

    @field_validator("name")
    @classmethod
    def _name_trimmed(cls, v: str | None) -> str | None:
        v = (v or "").strip()
        if len(v) > NAME_MAX_LENGTH:
            raise ValueError(f"name must be at most {NAME_MAX_LENGTH} characters")
        return v or None


class ManualTransactionRequest(BaseModel):
    """현금 지출·수입 등 명세서에 없는 거래 직접 입력."""
    kind: Literal["expense", "income"]
    txn_date: date
    amount: int = Field(..., ge=1, lt=100_000_000)
    merchant: str
    # 생략 시: 지출은 업로드와 같은 자동 분류(수정 학습 → 룰북 → LLM), 수입은 income
    category: str | None = None

    @field_validator("category")
    @classmethod
    def _category_format(cls, v: str | None) -> str | None:
        return None if v is None else validate_category_format(v)
    # 생략 시 미지정('unknown')
    payment_method: str | None = None

    @field_validator("payment_method")
    @classmethod
    def _known_method(cls, v: str | None) -> str | None:
        return None if v is None else validate_payment_method(v)

    @field_validator("merchant")
    @classmethod
    def _merchant_trimmed(cls, v: str) -> str:
        v = v.strip()
        if not 1 <= len(v) <= 100:
            raise ValueError("merchant must be 1-100 characters")
        return v
