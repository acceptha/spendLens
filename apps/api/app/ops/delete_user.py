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

거래·예산·인사이트·업로드 기록·refresh 토큰·카드사 연결은 FK ON DELETE CASCADE로 함께
삭제된다.

카드사를 연결한 사용자는 조회 업체(CODEF)에 카드사 로그인이 등록돼 있다. 행만 지우면 그
로그인을 지울 열쇠(connected_id)를 잃은 채 업체에 남으므로, 삭제 전에 업체에서 먼저 지운다.
업체 쪽 삭제가 실패하면 사용자도 지우지 않는다(다시 실행하면 된다). 업체 키가 없는 서버이거나
업체가 계속 거절해 어쩔 수 없을 때만 --keep-provider-logins 로 건너뛴다.
"""
import argparse
import asyncio
import sys

import asyncpg

from app.providers import Provider, ProviderError, get_provider
from app.settings import settings

_OWNED_TABLES = (
    "transactions", "source_files", "budgets", "monthly_insights", "refresh_tokens", "connections",
)


class ProviderLoginsRemainError(Exception):
    """업체에 등록된 카드사 로그인을 지우지 못했다 — 사용자는 삭제하지 않았다."""


async def _unregister_connections(
    conn: asyncpg.Connection, user_id: object, provider: Provider | None
) -> None:
    rows = await conn.fetch(
        "SELECT institution, provider, connected_id FROM connections "
        "WHERE user_id = $1 ORDER BY institution",
        user_id,
    )
    for row in rows:
        if provider is None or provider.NAME != row["provider"]:
            raise ProviderLoginsRemainError(
                f"{row['institution']}: 조회 업체({row['provider']}) 키가 설정되지 않았습니다"
            )
        try:
            await provider.unregister(row["connected_id"], row["institution"])
        except ProviderError as exc:
            raise ProviderLoginsRemainError(f"{row['institution']}: {exc}") from exc
        # 지운 만큼은 바로 반영한다 — 다음 기관에서 실패해 다시 실행해도 이미 지운 로그인을
        # 또 지우려다 실패하지 않게.
        await conn.execute(
            "DELETE FROM connections WHERE user_id = $1 AND institution = $2",
            user_id, row["institution"],
        )


async def delete_user(
    conn: asyncpg.Connection,
    email: str,
    *,
    confirm: bool,
    provider: Provider | None = None,
    keep_provider_logins: bool = False,
) -> dict[str, int] | None:
    """삭제 대상 행 수를 반환. 사용자가 없으면 None. confirm=False면 세기만 한다.

    카드사 연결이 있으면 업체에 등록된 로그인부터 지운다. 못 지우면 ProviderLoginsRemainError를
    내고 사용자는 그대로 둔다(keep_provider_logins=True면 건너뛰고 삭제).
    """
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
        if not keep_provider_logins:
            await _unregister_connections(conn, user_id, provider)
        await conn.execute("DELETE FROM users WHERE id = $1", user_id)
    return counts


async def _main() -> int:
    parser = argparse.ArgumentParser(description="사용자와 그 데이터를 삭제한다.")
    parser.add_argument("email")
    parser.add_argument("--yes", action="store_true", help="실제로 삭제 (없으면 확인만)")
    parser.add_argument(
        "--keep-provider-logins", action="store_true",
        help="조회 업체에 등록된 카드사 로그인을 지우지 않고 삭제 (업체에 로그인이 남는다)",
    )
    args = parser.parse_args()

    if args.email.lower() == settings.admin_email.lower():
        print("관리자 계정은 기동 시 다시 생성됩니다 — 삭제하지 않습니다.", file=sys.stderr)
        return 2

    conn = await asyncpg.connect(settings.database_url)
    try:
        counts = await delete_user(
            conn, args.email, confirm=args.yes,
            provider=get_provider(), keep_provider_logins=args.keep_provider_logins,
        )
    except ProviderLoginsRemainError as exc:
        print(
            f"삭제하지 않음 — 조회 업체에 등록된 카드사 로그인을 지우지 못했습니다: {exc}\n"
            "다시 실행하거나, 로그인이 업체에 남는 것을 감수한다면 "
            "--keep-provider-logins 를 붙이세요.",
            file=sys.stderr,
        )
        return 3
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
