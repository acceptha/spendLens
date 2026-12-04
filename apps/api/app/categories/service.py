"""사용자가 추가한 카테고리.

기본 카테고리(rulebook.CATEGORIES)는 코드에 있고, 추가 카테고리는 user_categories에 둔다.
키는 'custom:<12 hex>' — 거래의 category / user_category_override에 그대로 들어가므로
집계 쿼리(effective_category 기준)는 추가 카테고리를 기본 카테고리와 똑같이 다룬다.

- 자동 분류(룰북·LLM)는 기본 카테고리만 낸다. 추가 카테고리는 사용자가 지정할 때 붙고,
  한 번 지정하면 같은 가맹점의 다음 업로드에 이어진다(categorization.learned_categories).
- 기본 카테고리도 사용자별로 삭제할 수 있다(user_hidden_categories). 삭제하면 고르는 목록에서
  빠지고, 자동 분류가 그 카테고리를 내면 미분류로 저장한다. 되살릴 수 있다.
- 추가 카테고리는 지출 카테고리다: 지출 집계에 포함되고, 고정비/변동비는 사용자가 고른다
  (cost_type, 기본 'variable').
"""
import re
import secrets
from uuid import UUID

import asyncpg

from app.categorization.cost_type import VARIABLE, fallback_for
from app.categorization.labels import CATEGORY_LABELS
from app.categorization.rulebook import CATEGORIES

NAME_MAX_LENGTH = 20
MAX_PER_USER = 30

# 삭제할 수 없는 기본 카테고리: 미분류·받은 돈은 갈 곳 없는 지출·수입이 모이는 곳이고,
# 카드대금·내 계좌 이체는 두 번 집계되는 돈을 합계에서 빼는 데 쓴다.
UNDELETABLE_BUILTINS: tuple[str, ...] = ("unknown", "received", "card_payment", "own_transfer")

_USAGE_COUNT = (
    "(SELECT count(*) FROM transactions t "
    "WHERE t.user_id = uc.user_id AND t.effective_category = uc.key)"
)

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
    """이 사용자가 쓸 수 있는 카테고리인가(삭제하지 않은 기본 또는 본인이 추가한 것)."""
    if key in CATEGORIES:
        return not await conn.fetchval(
            "SELECT EXISTS (SELECT 1 FROM user_hidden_categories "
            "WHERE user_id = $1 AND key = $2)",
            user_id, key,
        )
    if not is_custom_key(key):
        return False
    return bool(await conn.fetchval(
        "SELECT EXISTS (SELECT 1 FROM user_categories WHERE user_id = $1 AND key = $2)",
        user_id, key,
    ))


async def list_categories(conn: asyncpg.Connection, user_id: UUID) -> list[dict]:
    rows = await conn.fetch(
        f"SELECT uc.key, uc.name, uc.cost_type, {_USAGE_COUNT} AS count "  # noqa: S608
        "FROM user_categories uc WHERE uc.user_id = $1 ORDER BY uc.created_at, uc.key",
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
    return {"key": key, "name": name, "cost_type": cost_type, "count": 0}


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
                    "UPDATE user_categories uc "  # noqa: S608
                    "SET name = COALESCE($3, name), cost_type = COALESCE($4, cost_type) "
                    "WHERE uc.user_id = $1 AND uc.key = $2 "
                    f"RETURNING uc.key, uc.name, uc.cost_type, {_USAGE_COUNT} AS count",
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
        await _detach(conn, user_id, key)
    return True


async def _detach(conn: asyncpg.Connection, user_id: UUID, key: str) -> None:
    """이 카테고리를 거래·예산에서 떼어 낸다. 사용자가 지정한 거래는 자동 분류값으로,
    자동 분류값이 이 카테고리인 거래는 미분류(수입 카테고리였으면 받은 돈)로 간다."""
    await conn.execute(
        "UPDATE transactions SET user_category_override = NULL "
        "WHERE user_id = $1 AND user_category_override = $2",
        user_id, key,
    )
    # 자동 분류값(또는 직접 입력하면서 고른 값)은 category 컬럼에 키가 들어 있다.
    await conn.execute(
        "UPDATE transactions SET category = $3 WHERE user_id = $1 AND category = $2",
        user_id, key, fallback_for(key),
    )
    await conn.execute(
        "DELETE FROM budgets WHERE user_id = $1 AND category = $2", user_id, key,
    )
    await conn.execute("DELETE FROM monthly_insights WHERE user_id = $1", user_id)


# --- 기본 카테고리 삭제·되살리기 ---

async def hidden_categories(conn: asyncpg.Connection, user_id: UUID) -> set[str]:
    """이 사용자가 삭제한 기본 카테고리 키."""
    rows = await conn.fetch(
        "SELECT key FROM user_hidden_categories WHERE user_id = $1", user_id,
    )
    return {r["key"] for r in rows}


def without_hidden(category: str, hidden: set[str]) -> str:
    """자동 분류 결과가 삭제한 카테고리면 미분류(수입 카테고리였으면 받은 돈)로."""
    return fallback_for(category) if category in hidden else category


async def list_builtin(conn: asyncpg.Connection, user_id: UUID) -> list[dict]:
    """기본 카테고리 전체(rulebook 순서) — 삭제 여부, 삭제 가능 여부, 쓰는 거래 수."""
    hidden = await hidden_categories(conn, user_id)
    rows = await conn.fetch(
        "SELECT effective_category AS key, count(*) AS count FROM transactions "
        "WHERE user_id = $1 AND effective_category = ANY($2::text[]) GROUP BY 1",
        user_id, list(CATEGORIES),
    )
    counts = {r["key"]: r["count"] for r in rows}
    return [
        {
            "key": key,
            "hidden": key in hidden,
            "deletable": key not in UNDELETABLE_BUILTINS,
            "count": counts.get(key, 0),
        }
        for key in CATEGORIES
    ]


async def hide_builtin(conn: asyncpg.Connection, user_id: UUID, key: str) -> None:
    """기본 카테고리 삭제. Caller가 key를 확인한다(CATEGORIES 안, UNDELETABLE_BUILTINS 밖).
    이미 삭제한 카테고리면 아무 일도 없다."""
    async with conn.transaction():
        await conn.execute(
            "INSERT INTO user_hidden_categories (user_id, key) VALUES ($1, $2) "
            "ON CONFLICT DO NOTHING",
            user_id, key,
        )
        await _detach(conn, user_id, key)


async def restore_builtin(conn: asyncpg.Connection, user_id: UUID, key: str) -> bool:
    """삭제한 기본 카테고리 되살리기. 미분류로 바뀐 거래는 그대로 둔다(원래 값을 모른다).
    삭제한 적 없는 키면 False."""
    restored = await conn.fetchval(
        "DELETE FROM user_hidden_categories WHERE user_id = $1 AND key = $2 RETURNING key",
        user_id, key,
    )
    return restored is not None
