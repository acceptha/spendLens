from typing import Literal

from pydantic import BaseModel, field_validator, model_validator

from app.categories.service import NAME_MAX_LENGTH

CostType = Literal["fixed", "variable"]  # app.categorization.cost_type


def _clean_name(v: str) -> str:
    v = v.strip()
    if not v:
        raise ValueError("name must not be empty")
    if len(v) > NAME_MAX_LENGTH:
        raise ValueError(f"name must be at most {NAME_MAX_LENGTH} characters")
    return v


class CategoryOut(BaseModel):
    key: str
    name: str
    cost_type: CostType
    count: int = 0  # 이 카테고리인 거래 수


class BuiltinCategoryOut(BaseModel):
    key: str
    hidden: bool      # 사용자가 삭제했다
    deletable: bool   # 미분류·받은 돈·카드대금·내 계좌 이체는 삭제할 수 없다
    count: int        # 이 카테고리인 거래 수


class CategoryRequest(BaseModel):
    name: str
    cost_type: CostType = "variable"

    @field_validator("name")
    @classmethod
    def _name_trimmed(cls, v: str) -> str:
        return _clean_name(v)


class CategoryPatchRequest(BaseModel):
    """이름·고정비/변동비 중 보낸 것만 바꾼다. 둘 다 없으면 422."""

    name: str | None = None
    cost_type: CostType | None = None

    @field_validator("name")
    @classmethod
    def _name_trimmed(cls, v: str | None) -> str | None:
        return None if v is None else _clean_name(v)

    @model_validator(mode="after")
    def _something_to_change(self) -> "CategoryPatchRequest":
        if self.name is None and self.cost_type is None:
            raise ValueError("name or cost_type is required")
        return self
