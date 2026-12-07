"""add user_hidden_categories — 사용자가 삭제한 기본 카테고리

기본 카테고리(rulebook.CATEGORIES)는 코드에 있어서 지울 수 없으므로, 사용자가 삭제한
키를 여기 적어 둔다. 삭제한 카테고리는 고르는 목록에서 빠지고, 자동 분류가 그 카테고리를
내면 미분류(unknown)로 저장한다. 행을 지우면 되살아난다.

Revision ID: 0016
Revises: 0015
Create Date: 2026-12-04
"""
from alembic import op

revision = "0016"
down_revision = "0015"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE user_hidden_categories (
          user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          key        TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (user_id, key)
        );
        """
    )


def downgrade() -> None:
    op.execute("DROP TABLE user_hidden_categories;")
