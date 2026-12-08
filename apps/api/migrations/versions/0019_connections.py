"""add connections — 카드사 연결(내역 자동 가져오기)

사용자가 연결한 카드사 한 곳이 한 행. 조회 업체(provider, 지금은 codef)가 돌려준
connected_id만 저장한다 — 카드사 아이디·비밀번호는 업체 쪽에 등록되고 여기에는 두지 않는다.
한 사용자의 여러 카드사는 같은 connected_id를 쓴다.

synced_through는 마지막으로 성공한 가져오기가 덮은 마지막 날짜 — 다음 가져오기의 시작점을
정한다. last_error는 마지막 가져오기가 실패했을 때의 오류(JSON, 성공하면 비운다),
last_inserted·last_skipped는 마지막으로 성공한 가져오기의 새 거래·건너뛴 거래 수.

Revision ID: 0019
Revises: 0018
Create Date: 2026-12-08
"""
from alembic import op

revision = "0019"
down_revision = "0018"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE connections (
          user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          institution    TEXT NOT NULL,
          provider       TEXT NOT NULL,
          connected_id   TEXT NOT NULL,
          created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
          last_synced_at TIMESTAMPTZ NULL,
          synced_through DATE NULL,
          last_error     TEXT NULL,
          last_inserted  INT NULL,
          last_skipped   INT NULL,
          PRIMARY KEY (user_id, institution)
        );
        """
    )


def downgrade() -> None:
    op.execute("DROP TABLE connections;")
