"""사용자가 추가한 카테고리.

기본 카테고리(rulebook.CATEGORIES)는 코드에 있고, 추가 카테고리는 user_categories에 둔다.
키는 'custom:<12 hex>' — 거래의 category / user_category_override에 그대로 들어가므로
집계 쿼리(effective_category 기준)는 추가 카테고리를 기본 카테고리와 똑같이 다룬다.

- 자동 분류(룰북·LLM)는 기본 카테고리만 낸다. 추가 카테고리는 사용자가 지정할 때 붙고,
  한 번 지정하면 같은 가맹점의 다음 업로드에 이어진다(categorization.learned_categories).
- 추가 카테고리는 지출 카테고리다: 지출 집계에 포함되고, 고정비/변동비는 사용자가 고른다
  (cost_type, 기본 'variable').
"""
import re
import secrets
from uuid import UUID

import asyncpg

from app.categorization.cost_type import VARIABLE
from app.categorization.labels import CATEGORY_LABELS
from app.categorization.rulebook import CATEGORIES

NAME_MAX_LENGTH = 20
MAX_PER_USER = 30

_KEY_RE = re.compile(r"^custom:[0-9a-f]{12}$")
_BUILTIN_NAMES = {label.lower() for label in CATEGORY_LABELS.values()}


class DuplicateNameError(Exception):
    """같은 이름의 카테고리(기본 또는 추가)가 이미 있다."""


class LimitReachedError(Exception):
    """추가 카테고리 수가 한도에 닿았다."""


def is_custom_key(key: str) -> bool:
    return bool(_KEY_RE.match(key))


def validate_category_format(key: str) -> str:
    """기본 카테고리이거나 추가 카테고리 키 모양인지 확인. 아니면 ValueError.

    추가 카테고리가 그 사용자 것인지는 DB를 봐야 하므로 라우터에서 category_exists로 확인한다.
    """
    if key not in CATEGORIES and not is_custom_key(key):
        raise ValueError(f"invalid category: {key!r}")
    return key


async def category_exists(conn: asyncpg.Connection, user_id: UUID, key: str) -> bool:
    """이 사용자가 쓸 수 있는 카테고리인가(기본 또는 본인이 추가한 것)."""
    if key in CATEGORIES:
        return True
    if not is_custom_key(key):
        return False
    return bool(await conn.fetchval(
        "SELECT EXISTS (SELECT 1 FROM user_categories WHERE user_id = $1 AND key = $2)",
        user_id, key,
    ))


async def list_categories(conn: asyncpg.Connection, user_id: UUID) -> list[dict]:
    rows = await conn.fetch(
        "SELECT key, name, cost_type FROM user_categories "
        "WHERE user_id = $1 ORDER BY created_at, key",
        user_id,
    )
    return [dict(r) for r in rows]


async def category_names(conn: asyncpg.Connection, user_id: UUID) -> dict[str, str]:
    """추가 카테고리 키 → 이름."""
    return {c["key"]: c["name"] for c in await list_categories(conn, user_id)}


def _check_builtin_name(name: str) -> None:
    if name.lower() in _BUILTIN_NAMES:
        raise DuplicateNameError(name)


async def create_category(
    conn: asyncpg.Connection, user_id: UUID, name: str, cost_type: str = VARIABLE,
) -> dict:
    _check_builtin_name(name)
    async with conn.transaction():
        # 같은 사용자의 동시 추가를 줄 세워 한도 검사가 어긋나지 않게 한다.
        await conn.execute("SELECT 1 FROM users WHERE id = $1 FOR UPDATE", user_id)
        count = await conn.fetchval(
            "SELECT count(*) FROM user_categories WHERE user_id = $1", user_id,
        )
        if count >= MAX_PER_USER:
            raise LimitReachedError()
        key = f"custom:{secrets.token_hex(6)}"
        try:
            async with conn.transaction():
                await conn.execute(
                    "INSERT INTO user_categories (user_id, key, name, cost_type) "
                    "VALUES ($1, $2, $3, $4)",
                    user_id, key, name, cost_type,
                )
        except asyncpg.UniqueViolationError as exc:
            raise DuplicateNameError(name) from exc
    return {"key": key, "name": name, "cost_type": cost_type}


async def update_category(
    conn: asyncpg.Connection, user_id: UUID, key: str,
    name: str | None = None, cost_type: str | None = None,
) -> dict | None:
    """이름·고정비/변동비 변경(None은 그대로 둠). 없는(또는 남의) 카테고리면 None."""
    if name is not None:
        _check_builtin_name(name)
    async with conn.transaction():
        try:
            async with conn.transaction():
                row = await conn.fetchrow(
                    "UPDATE user_categories "
                    "SET name = COALESCE($3, name), cost_type = COALESCE($4, cost_type) "
                    "WHERE user_id = $1 AND key = $2 "
                    "RETURNING key, name, cost_type",
                    user_id, key, name, cost_type,
                )
        except asyncpg.UniqueViolationError as exc:
            raise DuplicateNameError(name) from exc
        if row is None:
            return None
        # 저장된 월간 인사이트에 예전 이름이나 예전 고정비/변동비 기준이 들어 있을 수 있다.
        await conn.execute("DELETE FROM monthly_insights WHERE user_id = $1", user_id)
    return dict(row)


async def delete_category(conn: asyncpg.Connection, user_id: UUID, key: str) -> bool:
    """삭제. 이 카테고리를 쓰던 거래는 자동 분류값(없으면 미분류)으로 돌아가고,
    이 카테고리의 예산은 지운다. 없는(또는 남의) 카테고리면 False."""
    async with conn.transaction():
        deleted = await conn.fetchval(
            "DELETE FROM user_categories WHERE user_id = $1 AND key = $2 RETURNING key",
            user_id, key,
        )
        if deleted is None:
            return False
        await conn.execute(
            "UPDATE transactions SET user_category_override = NULL "
            "WHERE user_id = $1 AND user_category_override = $2",
            user_id, key,
        )
        # 직접 입력하면서 이 카테고리를 고른 거래는 category 컬럼에 키가 들어 있다.
        await conn.execute(
            "UPDATE transactions SET category = 'unknown' WHERE user_id = $1 AND category = $2",
            user_id, key,
        )
        await conn.execute(
            "DELETE FROM budgets WHERE user_id = $1 AND category = $2", user_id, key,
        )
        await conn.execute("DELETE FROM monthly_insights WHERE user_id = $1", user_id)
    return True
