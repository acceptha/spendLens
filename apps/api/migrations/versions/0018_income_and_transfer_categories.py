"""split income/transfer into clearer categories

수입(income) → 월급(salary) / 받은 돈(received), 이체(transfer) → 받은 돈(received) /
보낸 돈(sent) / 카드대금(card_payment). 새 키 용돈(allowance)·부수입(side_income)·
내 계좌 이체(own_transfer)는 사용자가 직접 고른다(옮길 기존 데이터 없음).

- income: 내용이 월급·급여·상여·수당이면 salary, 아니면 received.
- transfer: 나간 돈(양수) 중 카드대금으로 보이는 것은 card_payment, 나머지는 sent.
  들어온 돈(음수)은 received.
저축(savings)은 키가 그대로다(코드에서 고정비 지출로 바뀐다).
거래가 바뀌면 트리거가 그 달의 인사이트 캐시를 지운다.

Revision ID: 0018
Revises: 0017
Create Date: 2026-12-04
"""
from alembic import op

revision = "0018"
down_revision = "0017"
branch_labels = None
depends_on = None

_SALARY = "월급|급여|상여|수당"
# rulebook의 카드대금 규칙과 같은 패턴.
_CARD = (
    "카드대금|카드결제|카드값|"
    "(삼성|우리|신한|현대|국민|KB|롯데|하나|BC|비씨|농협|NH|씨티)\\s*카드"
)


def upgrade() -> None:
    for col in ("category", "user_category_override"):
        op.execute(
            f"""
            UPDATE transactions SET {col} = CASE
                WHEN {col} = 'income' AND merchant_raw ~* '{_SALARY}' THEN 'salary'
                WHEN {col} = 'income' THEN 'received'
                WHEN amount < 0 THEN 'received'
                WHEN merchant_raw ~* '{_CARD}' THEN 'card_payment'
                ELSE 'sent'
              END
            WHERE {col} IN ('income', 'transfer');
            """  # noqa: S608
        )


def downgrade() -> None:
    # 나눈 것은 옛 키 둘로 다시 합친다.
    for col in ("category", "user_category_override"):
        op.execute(
            f"""
            UPDATE transactions SET {col} = CASE
                WHEN {col} IN ('salary', 'allowance', 'side_income') THEN 'income'
                ELSE 'transfer'
              END
            WHERE {col} IN ('salary', 'allowance', 'side_income', 'received', 'sent',
                            'card_payment', 'own_transfer');
            """  # noqa: S608
        )
    _new = (
        "('salary', 'allowance', 'side_income', 'received', 'sent', "
        "'card_payment', 'own_transfer')"
    )
    # 옛 코드는 저축·이체에 예산을 걸 수 없다.
    op.execute(f"DELETE FROM budgets WHERE category IN {_new} OR category = 'savings';")  # noqa: S608
    op.execute(f"DELETE FROM user_hidden_categories WHERE key IN {_new} OR key = 'savings';")  # noqa: S608
