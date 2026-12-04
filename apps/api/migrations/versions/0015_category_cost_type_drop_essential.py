"""user_categories.cost_type 추가, transactions.essential_override 삭제

고정비/변동비는 카테고리가 정한다. 기본 카테고리는 코드(categorization/cost_type.py)에,
사용자가 추가한 카테고리는 이 컬럼에 둔다(기본 'variable').

필수/비필수 구분은 고정비/변동비로 대체돼 없앤다. 뜻이 달라 값을 옮기지 않는다 —
사용자가 거래에 직접 지정한 필수/비필수 값은 사라지고, downgrade해도 돌아오지 않는다.
인사이트 캐시 무효화 트리거(0006)는 essential_override를 감시하므로 다시 만든다.

Revision ID: 0015
Revises: 0014
Create Date: 2026-12-04
"""
from alembic import op

revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None

_TRIGGER = """
    CREATE TRIGGER transactions_invalidate_insight
    AFTER INSERT OR DELETE OR UPDATE OF
      {columns}
    ON transactions
    FOR EACH ROW EXECUTE FUNCTION invalidate_monthly_insight();
"""


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE user_categories
          ADD COLUMN cost_type TEXT NOT NULL DEFAULT 'variable'
          CHECK (cost_type IN ('fixed', 'variable'));
        """
    )
    op.execute("DROP TRIGGER transactions_invalidate_insight ON transactions;")
    op.execute("ALTER TABLE transactions DROP COLUMN essential_override;")
    op.execute(_TRIGGER.format(
        columns="txn_date, amount, category, user_category_override, user_id"))


def downgrade() -> None:
    op.execute("DROP TRIGGER transactions_invalidate_insight ON transactions;")
    op.execute("ALTER TABLE transactions ADD COLUMN essential_override BOOLEAN NULL;")
    op.execute(_TRIGGER.format(
        columns="txn_date, amount, category, user_category_override, essential_override, user_id"))
    op.execute("ALTER TABLE user_categories DROP COLUMN cost_type;")
