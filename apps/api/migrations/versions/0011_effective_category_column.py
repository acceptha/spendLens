"""add generated column transactions.effective_category

COALESCE(user_category_override, category)가 집계·목록 쿼리 15곳 이상에 복붙돼 있었다.
규칙을 DB 한 곳(생성 컬럼)에 두고 쿼리는 effective_category만 읽는다.

Revision ID: 0011
Revises: 0010
Create Date: 2026-12-01
"""
from alembic import op

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE transactions
          ADD COLUMN effective_category TEXT
          GENERATED ALWAYS AS (COALESCE(user_category_override, category)) STORED;
        """
    )


def downgrade() -> None:
    op.execute("ALTER TABLE transactions DROP COLUMN effective_category;")
