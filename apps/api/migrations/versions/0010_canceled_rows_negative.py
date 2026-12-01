"""store cancellation rows as negative amounts so they net against spending

카드사 명세서의 취소는 "원거래 행(+) + 취소 행(−)" 한 쌍으로 내려온다. 우리카드 파서가
취소 행을 절댓값(+)으로 저장해 원거래와 함께 지출로 두 번 잡혔다. 취소 행은 음수로
저장하고 집계에서 지출을 차감한다(app.dashboard.service.SPEND_SQL).

이미 양수로 저장된 취소 행의 부호만 뒤집는다. 금액이 바뀌므로 인사이트 캐시는
0006 트리거가 무효화한다. (삼성카드 취소 행은 그동안 dedup 충돌로 저장되지 않아
여기서 복구할 수 없다 — 명세서를 다시 올리면 취소 행만 새로 들어간다.)

Revision ID: 0010
Revises: 0009
Create Date: 2026-12-01
"""
from alembic import op

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("UPDATE transactions SET amount = -amount WHERE is_canceled AND amount > 0;")


def downgrade() -> None:
    # 0010 이전에 음수 취소 행은 존재하지 않았으므로(삼성 취소 행은 저장되지 않았다)
    # 우리카드 취소 행만 되돌린다.
    op.execute(
        "UPDATE transactions SET amount = -amount "
        "WHERE is_canceled AND amount < 0 AND source_type = 'woori_card_xlsx';"
    )
