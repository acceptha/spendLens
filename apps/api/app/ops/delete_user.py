"""운영 계정 삭제 — 데이터 정리는 마이그레이션이 아니라 이 스크립트로 한다.

마이그레이션은 스키마 이력이다. 특정 계정을 지우는 일회성 작업을 거기 넣으면
(0008, 0009처럼) 모든 환경의 이력에 영구히 남는다.

사용법 (운영 서버):
    cd /opt/spendlens
    # 1) 무엇이 지워질지 확인만 (기본값, 아무것도 지우지 않음)
    docker compose -f docker-compose.prod.yml exec api python -m app.ops.delete_user a@b.com
    # 2) 실제 삭제
    docker compose -f docker-compose.prod.yml exec api \
        python -m app.ops.delete_user a@b.com --yes

거래·예산·인사이트·업로드 기록·refresh 토큰은 FK ON DELETE CASCADE로 함께 삭제된다.
"""
import argparse
import asyncio
import sys

import asyncpg

from app.settings import settings

_OWNED_TABLES = ("transactions", "source_files", "budgets", "monthly_insights", "refresh_tokens")


async def delete_user(
    conn: asyncpg.Connection, email: str, *, confirm: bool
) -> dict[str, int] | None:
    """삭제 대상 행 수를 반환. 사용자가 없으면 None. confirm=False면 세기만 한다."""
    user_id = await conn.fetchval("SELECT id FROM users WHERE email = $1", email)
    if user_id is None:
        return None
    counts = {
        # 테이블명은 위 고정 상수 — 사용자 입력 아님.
        table: await conn.fetchval(
            f"SELECT COUNT(*) FROM {table} WHERE user_id = $1", user_id  # noqa: S608
        )
        for table in _OWNED_TABLES
    }
    if confirm:
        await conn.execute("DELETE FROM users WHERE id = $1", user_id)
    return counts


async def _main() -> int:
    parser = argparse.ArgumentParser(description="사용자와 그 데이터를 삭제한다.")
    parser.add_argument("email")
    parser.add_argument("--yes", action="store_true", help="실제로 삭제 (없으면 확인만)")
    args = parser.parse_args()

    if args.email.lower() == settings.admin_email.lower():
        print("관리자 계정은 기동 시 다시 생성됩니다 — 삭제하지 않습니다.", file=sys.stderr)
        return 2

    conn = await asyncpg.connect(settings.database_url)
    try:
        counts = await delete_user(conn, args.email, confirm=args.yes)
    finally:
        await conn.close()

    if counts is None:
        print(f"사용자 없음: {args.email}", file=sys.stderr)
        return 1
    summary = ", ".join(f"{t}={n}" for t, n in counts.items())
    print(f"{'삭제함' if args.yes else '삭제 예정(--yes 로 실행)'}: {args.email} ({summary})")
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(_main()))
