"""add user-defined categories

기본 카테고리(rulebook.CATEGORIES)는 코드에 그대로 두고, 사용자가 추가한 카테고리만
이 테이블에 둔다. 거래에는 키('custom:<12 hex>')가 category / user_category_override에
그대로 들어간다(두 컬럼 모두 TEXT, 제약 없음) — 집계 쿼리는 바뀌지 않는다.

Revision ID: 0013
Revises: 0012
Create Date: 2026-12-03
"""
from alembic import op

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE user_categories (
          user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          key        TEXT NOT NULL,
          name       TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (user_id, key)
        );
        """
    )
    # 같은 사용자 안에서 이름 중복 금지(대소문자 무시).
    op.execute(
        "CREATE UNIQUE INDEX user_categories_name_uq ON user_categories (user_id, lower(name));"
    )


def downgrade() -> None:
    # 추가 카테고리를 쓰던 거래는 자동 분류값(없으면 미분류)으로 되돌린다.
    op.execute(
        "UPDATE transactions SET user_category_override = NULL "
        "WHERE user_category_override LIKE 'custom:%';"
    )
    op.execute("UPDATE transactions SET category = 'unknown' WHERE category LIKE 'custom:%';")
    op.execute("DELETE FROM budgets WHERE category LIKE 'custom:%';")
    op.execute("DROP TABLE user_categories;")
