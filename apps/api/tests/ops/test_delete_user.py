import pytest

from app.ops.delete_user import ProviderLoginsRemainError, delete_user
from app.providers import ProviderError


class FakeProvider:
    NAME = "codef"

    def __init__(self, fail_on: str | None = None):
        self.unregistered: list[tuple[str, str]] = []
        self.fail_on = fail_on

    async def unregister(self, connected_id, institution):
        if institution == self.fail_on:
            raise ProviderError("CF-00401", "토큰 오류")
        self.unregistered.append((connected_id, institution))


async def _seed_connections(conn) -> None:
    await conn.execute(
        "INSERT INTO connections (user_id, institution, provider, connected_id, expires_at) "
        "SELECT id, i, 'codef', 'cid-1', now() + interval '6 hours' "
        "FROM users, unnest(ARRAY['samsung_card','woori_card']) i"
    )


async def _seed(conn) -> None:
    uid = await conn.fetchval(
        "INSERT INTO users (email, password_hash) VALUES ('_ops@example.com', 'x') RETURNING id"
    )
    await conn.execute(
        "INSERT INTO transactions (user_id, source_type, txn_date, amount, merchant_raw, "
        "category, dedup_hash, raw_row) "
        "VALUES ($1,'test','2026-04-01',1000,'M','shopping','h1','{}'::jsonb)",
        uid,
    )


async def test_delete_user_dry_run_deletes_nothing(test_db_pool):
    async with test_db_pool.acquire() as conn:
        await _seed(conn)
        counts = await delete_user(conn, "_ops@example.com", confirm=False)
        assert counts is not None and counts["transactions"] == 1
        assert await conn.fetchval("SELECT COUNT(*) FROM users") == 1


async def test_delete_user_confirm_cascades(test_db_pool):
    async with test_db_pool.acquire() as conn:
        await _seed(conn)
        counts = await delete_user(conn, "_OPS@example.com", confirm=True)  # 이메일은 CITEXT
        assert counts is not None and counts["transactions"] == 1
        assert await conn.fetchval("SELECT COUNT(*) FROM users") == 0
        assert await conn.fetchval("SELECT COUNT(*) FROM transactions") == 0


async def test_delete_user_unknown_email_returns_none(test_db_pool):
    async with test_db_pool.acquire() as conn:
        assert await delete_user(conn, "nobody@example.com", confirm=True) is None


async def test_delete_user_removes_card_logins_at_the_provider_first(test_db_pool):
    """행만 지우면 카드사 로그인이 조회 업체에 남는다 — 지울 열쇠를 잃기 전에 먼저 지운다."""
    provider = FakeProvider()
    async with test_db_pool.acquire() as conn:
        await _seed(conn)
        await _seed_connections(conn)
        counts = await delete_user(conn, "_ops@example.com", confirm=True, provider=provider)
        assert counts is not None and counts["connections"] == 2
        assert await conn.fetchval("SELECT COUNT(*) FROM users") == 0
    assert provider.unregistered == [("cid-1", "samsung_card"), ("cid-1", "woori_card")]


async def test_delete_user_dry_run_does_not_touch_the_provider(test_db_pool):
    provider = FakeProvider()
    async with test_db_pool.acquire() as conn:
        await _seed(conn)
        await _seed_connections(conn)
        await delete_user(conn, "_ops@example.com", confirm=False, provider=provider)
        assert await conn.fetchval("SELECT COUNT(*) FROM connections") == 2
    assert provider.unregistered == []


async def test_delete_user_stops_when_the_provider_refuses(test_db_pool):
    """업체가 거절하면 사용자를 지우지 않는다. 이미 지운 기관은 반영돼 다시 실행할 수 있다."""
    provider = FakeProvider(fail_on="woori_card")
    async with test_db_pool.acquire() as conn:
        await _seed(conn)
        await _seed_connections(conn)
        with pytest.raises(ProviderLoginsRemainError, match="woori_card"):
            await delete_user(conn, "_ops@example.com", confirm=True, provider=provider)
        assert await conn.fetchval("SELECT COUNT(*) FROM users") == 1
        assert await conn.fetch("SELECT institution FROM connections") == [("woori_card",)]

        provider.fail_on = None
        await delete_user(conn, "_ops@example.com", confirm=True, provider=provider)
        assert await conn.fetchval("SELECT COUNT(*) FROM users") == 0
    assert provider.unregistered == [("cid-1", "samsung_card"), ("cid-1", "woori_card")]


async def test_delete_user_stops_when_provider_keys_are_missing(test_db_pool):
    async with test_db_pool.acquire() as conn:
        await _seed(conn)
        await _seed_connections(conn)
        with pytest.raises(ProviderLoginsRemainError):
            await delete_user(conn, "_ops@example.com", confirm=True, provider=None)
        assert await conn.fetchval("SELECT COUNT(*) FROM users") == 1


async def test_delete_user_can_skip_the_provider_when_told_to(test_db_pool):
    async with test_db_pool.acquire() as conn:
        await _seed(conn)
        await _seed_connections(conn)
        await delete_user(
            conn, "_ops@example.com", confirm=True, provider=None, keep_provider_logins=True)
        assert await conn.fetchval("SELECT COUNT(*) FROM users") == 0
        assert await conn.fetchval("SELECT COUNT(*) FROM connections") == 0
