"""add payment method (card / cash / transfer) to transactions

결제수단은 카테고리("무엇에 썼나")와 별개의 축("어떻게 냈나")이다.

- 자동값은 출처에서 정해진다: 카드 명세서 → 'card:<카드사>:<끝4자리>', 은행 내역 → 'transfer',
  그 외(직접 입력 등) → 'unknown'.
- 사용자가 고치면 payment_method_override에 저장하고, 읽는 쪽은 생성 컬럼
  effective_payment_method만 본다(0011의 effective_category와 같은 방식).
- 카드 이름("생활비 카드")은 payment_method_names에 결제수단 키별로 둔다.

Revision ID: 0012
Revises: 0011
Create Date: 2026-12-03
"""
from alembic import op

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE transactions ADD COLUMN payment_method_override TEXT NULL;")
    op.execute(
        """
        ALTER TABLE transactions
          ADD COLUMN effective_payment_method TEXT
          GENERATED ALWAYS AS (
            COALESCE(
              payment_method_override,
              CASE
                WHEN source_type LIKE '%card%'
                  THEN 'card:' || split_part(source_type, '_', 1) || ':' || COALESCE(card_last4, '')
                WHEN source_type LIKE '%bank%' THEN 'transfer'
                ELSE 'unknown'
              END
            )
          ) STORED;
        """
    )
    op.execute(
        """
        CREATE TABLE payment_method_names (
          user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          method  TEXT NOT NULL,
          name    TEXT NOT NULL,
          PRIMARY KEY (user_id, method)
        );
        """
    )


def downgrade() -> None:
    op.execute("DROP TABLE payment_method_names;")
    op.execute("ALTER TABLE transactions DROP COLUMN effective_payment_method;")
    op.execute("ALTER TABLE transactions DROP COLUMN payment_method_override;")
