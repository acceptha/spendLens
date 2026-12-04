"""merge built-in categories: lunch/dinner → food, coffee/snack_late → snack, utilities → housing

기본 카테고리를 19개에서 15개로 줄인다. 키는 거래(category, user_category_override)와
예산(budgets.category)에 문자열로 들어 있어 데이터를 옮겨야 한다.
effective_category는 생성 컬럼이라 따라서 바뀌고, 거래가 바뀌면 트리거(0006)가 그 달의
인사이트 캐시를 지운다(옛 라벨이 든 문장이 남지 않는다).

예산은 (user_id, category, effective_from)이 키라, 합쳐지는 두 카테고리에 같은 시작 월
예산이 있으면 금액을 더한다(둘 다 해제(NULL)면 NULL).

Revision ID: 0014
Revises: 0013
Create Date: 2026-12-04
"""
from alembic import op

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None

_OLD = "('lunch', 'dinner', 'coffee', 'snack_late', 'utilities')"
_MAP = """CASE {col}
            WHEN 'lunch' THEN 'food'
            WHEN 'dinner' THEN 'food'
            WHEN 'coffee' THEN 'snack'
            WHEN 'snack_late' THEN 'snack'
            WHEN 'utilities' THEN 'housing'
            ELSE {col}
          END"""


def upgrade() -> None:
    for col in ("category", "user_category_override"):
        op.execute(
            f"UPDATE transactions SET {col} = {_MAP.format(col=col)} WHERE {col} IN {_OLD};"  # noqa: S608
        )
    # 옮긴 뒤 키가 겹치는 예산(기존 housing 포함)을 한 행으로 합친다.
    op.execute(
        f"""
        WITH moved AS (
          DELETE FROM budgets b
          WHERE category IN {_OLD}
             OR (category = 'housing' AND EXISTS (
                   SELECT 1 FROM budgets u
                   WHERE u.user_id = b.user_id AND u.category = 'utilities'
                     AND u.effective_from = b.effective_from))
          RETURNING user_id, {_MAP.format(col="category")} AS category,
                    amount, effective_from, updated_at
        )
        INSERT INTO budgets (user_id, category, amount, effective_from, updated_at)
        SELECT user_id, category, SUM(amount), effective_from, MAX(updated_at)
        FROM moved
        GROUP BY user_id, category, effective_from;
        """  # noqa: S608
    )


def downgrade() -> None:
    # 합친 것은 다시 나눌 수 없다 — 옛 코드가 아는 키 하나로만 되돌린다
    # (food → lunch, snack → coffee). utilities → housing은 그대로 둔다.
    for col in ("category", "user_category_override"):
        op.execute(
            f"UPDATE transactions SET {col} = CASE {col} WHEN 'food' THEN 'lunch' "  # noqa: S608
            f"ELSE 'coffee' END WHERE {col} IN ('food', 'snack');"
        )
    op.execute(
        "UPDATE budgets SET category = CASE category WHEN 'food' THEN 'lunch' "
        "ELSE 'coffee' END WHERE category IN ('food', 'snack');"
    )
