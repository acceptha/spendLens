from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException

from app.auth.deps import current_user_id
from app.categories import service
from app.categories.schemas import CategoryOut, CategoryPatchRequest, CategoryRequest
from app.db import acquire

router = APIRouter(prefix="/categories", tags=["categories"])


@router.get("", response_model=list[CategoryOut], summary="내가 추가한 카테고리 목록")
async def list_categories(
    user_id: UUID = Depends(current_user_id),  # noqa: B008
) -> list[CategoryOut]:
    async with acquire() as conn:
        rows = await service.list_categories(conn, user_id)
    return [CategoryOut(**r) for r in rows]


@router.post("", response_model=CategoryOut, status_code=201, summary="카테고리 추가")
async def create_category(
    req: CategoryRequest,
    user_id: UUID = Depends(current_user_id),  # noqa: B008
) -> CategoryOut:
    try:
        async with acquire() as conn:
            row = await service.create_category(conn, user_id, req.name, req.cost_type)
    except service.DuplicateNameError as exc:
        raise HTTPException(status_code=409, detail="DUPLICATE_CATEGORY_NAME") from exc
    except service.LimitReachedError as exc:
        raise HTTPException(
            status_code=400,
            detail={"error": "CATEGORY_LIMIT_REACHED", "limit": service.MAX_PER_USER},
        ) from exc
    return CategoryOut(**row)


@router.patch("/{key}", response_model=CategoryOut,
              summary="카테고리 이름·고정비/변동비 변경")
async def update_category(
    key: str,
    req: CategoryPatchRequest,
    user_id: UUID = Depends(current_user_id),  # noqa: B008
) -> CategoryOut:
    try:
        async with acquire() as conn:
            row = await service.update_category(conn, user_id, key, req.name, req.cost_type)
    except service.DuplicateNameError as exc:
        raise HTTPException(status_code=409, detail="DUPLICATE_CATEGORY_NAME") from exc
    if row is None:
        raise HTTPException(status_code=404, detail="NOT_FOUND")
    return CategoryOut(**row)


@router.delete("/{key}", status_code=204,
               summary="카테고리 삭제 (쓰던 거래는 자동 분류값으로 되돌림)")
async def delete_category(
    key: str,
    user_id: UUID = Depends(current_user_id),  # noqa: B008
) -> None:
    async with acquire() as conn:
        deleted = await service.delete_category(conn, user_id, key)
    if not deleted:
        raise HTTPException(status_code=404, detail="NOT_FOUND")
