"""drop built-in category etc(기타) — merge into unknown(미분류)

"기타"와 "미분류"는 역할이 겹쳐 하나로 합친다. 기본 카테고리는 16개에서 15개가 된다.
거래(category, user_category_override)와 예산의 'etc'를 'unknown'으로 옮기고,
같은 시작 월의 예산이 둘 다 있으면 금액을 더한다(0014와 같은 방식).
사용자가 삭제해 둔 기록(user_hidden_categories)의 'etc'는 지운다.

Revision ID: 0017
Revises: 0016
Create Date: 2026-12-04
"""
from alembic import op

revision = "0017"
down_revision = "0016"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for col in ("category", "user_category_override"):
        op.execute(
            f"UPDATE transactions SET {col} = 'unknown' WHERE {col} = 'etc';"  # noqa: S608
        )
    op.execute(
        """
        WITH moved AS (
          DELETE FROM budgets b
          WHERE category = 'etc'
             OR (category = 'unknown' AND EXISTS (
                   SELECT 1 FROM budgets e
                   WHERE e.user_id = b.user_id AND e.category = 'etc'
                     AND e.effective_from = b.effective_from))
          RETURNING user_id, amount, effective_from, updated_at
        )
        INSERT INTO budgets (user_id, category, amount, effective_from, updated_at)
        SELECT user_id, 'unknown', SUM(amount), effective_from, MAX(updated_at)
        FROM moved
        GROUP BY user_id, effective_from;
        """
    )
    op.execute("DELETE FROM user_hidden_categories WHERE key = 'etc';")


def downgrade() -> None:
    # 합친 것은 다시 나눌 수 없다 — 미분류로 둔다. 옛 코드는 'etc'가 없어도 동작한다.
    pass
