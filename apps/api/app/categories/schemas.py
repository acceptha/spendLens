from pydantic import BaseModel, field_validator

from app.categories.service import NAME_MAX_LENGTH


class CategoryOut(BaseModel):
    key: str
    name: str


class CategoryRequest(BaseModel):
    name: str

    @field_validator("name")
    @classmethod
    def _name_trimmed(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("name must not be empty")
        if len(v) > NAME_MAX_LENGTH:
            raise ValueError(f"name must be at most {NAME_MAX_LENGTH} characters")
        return v
