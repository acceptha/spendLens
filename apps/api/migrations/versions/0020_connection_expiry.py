"""connections.expires_at — 카드사 연결을 정해진 시간만 유지한다

연결은 만든 뒤 6시간만 유지한다(app.connections.service.CONNECTION_HOURS). 그 시간이 지나면
서버가 조회 업체에 등록된 카드사 로그인을 지우고 이 행도 지운다 — 사용자의 카드사 로그인이
업체에 계속 남아 있지 않게.

이미 있던 연결은 이 마이그레이션이 적용된 때부터 6시간 뒤에 끝난다.

Revision ID: 0020
Revises: 0019
Create Date: 2026-12-10
"""
from alembic import op

revision = "0020"
down_revision = "0019"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # 한 번에 한 문장 — asyncpg는 한 호출에 여러 문장을 받지 않는다.
    op.execute(
        """
        ALTER TABLE connections
          ADD COLUMN expires_at TIMESTAMPTZ NOT NULL DEFAULT now() + interval '6 hours';
        """
    )
    op.execute("ALTER TABLE connections ALTER COLUMN expires_at DROP DEFAULT;")


def downgrade() -> None:
    op.execute("ALTER TABLE connections DROP COLUMN expires_at;")
