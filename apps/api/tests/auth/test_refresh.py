import pytest
from httpx import ASGITransport, AsyncClient

from app.auth.password import hash_password
from app.auth.seed import ensure_admin_user
from app.settings import settings


@pytest.fixture
async def seeded_user(test_db_pool, monkeypatch):
    pwd_hash = hash_password("hunter2")
    monkeypatch.setattr(settings, "admin_password_hash", pwd_hash)
    async with test_db_pool.acquire() as conn:
        await conn.execute("DELETE FROM users")
        await ensure_admin_user(conn)
    return settings.admin_email, "hunter2"


@pytest.mark.asyncio
async def test_refresh_rotates_jti(test_db_pool, seeded_user):
    from app.main import app
    email, pwd = seeded_user
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="https://test") as client:
        login_resp = await client.post("/auth/login", json={"email": email, "password": pwd})
        assert login_resp.status_code == 200
        cookies1 = login_resp.cookies

        refresh_resp = await client.post("/auth/refresh", cookies=cookies1)
        assert refresh_resp.status_code == 200
        assert "access_token" in refresh_resp.json()
        assert "refresh_token" in refresh_resp.cookies

    async with test_db_pool.acquire() as conn:
        rows = await conn.fetch("SELECT jti, revoked_at FROM refresh_tokens ORDER BY expires_at")
    assert len(rows) == 2
    assert rows[0]["revoked_at"] is not None
    assert rows[1]["revoked_at"] is None


@pytest.mark.asyncio
async def test_refresh_without_cookie_returns_401(seeded_user):
    from app.main import app
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="https://test") as client:
        resp = await client.post("/auth/refresh")
    assert resp.status_code == 401


async def _login(client, seeded_user):
    email, pwd = seeded_user
    resp = await client.post("/auth/login", json={"email": email, "password": pwd})
    return resp.cookies["refresh_token"]


@pytest.mark.asyncio
async def test_refresh_same_token_twice_second_is_rejected(seeded_user):
    """회전은 원자적 — 같은 토큰으로는 한 번만 새 세션이 발급된다."""
    import asyncio

    from app.main import app
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="https://test") as client:
        token = await _login(client, seeded_user)
        client.cookies.clear()
        a, b = await asyncio.gather(
            client.post("/auth/refresh", headers={"Cookie": f"refresh_token={token}"}),
            client.post("/auth/refresh", headers={"Cookie": f"refresh_token={token}"}),
        )
    assert sorted([a.status_code, b.status_code]) == [200, 401]


@pytest.mark.asyncio
async def test_refresh_reuse_of_old_token_revokes_all_sessions(test_db_pool, seeded_user):
    """오래전에 회전된 토큰이 다시 오면 탈취로 보고 그 사용자의 전 세션을 끊는다."""
    from app.main import app
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="https://test") as client:
        old = await _login(client, seeded_user)
        client.cookies.clear()
        ok = await client.post("/auth/refresh", headers={"Cookie": f"refresh_token={old}"})
        assert ok.status_code == 200
        new = ok.cookies["refresh_token"]
        client.cookies.clear()

        # 회전 시각을 유예 시간(30초) 밖으로 옮긴다
        async with test_db_pool.acquire() as conn:
            await conn.execute(
                "UPDATE refresh_tokens SET revoked_at = now() - interval '5 minutes' "
                "WHERE revoked_at IS NOT NULL"
            )
        reuse = await client.post("/auth/refresh", headers={"Cookie": f"refresh_token={old}"})
        assert reuse.status_code == 401
        client.cookies.clear()

        # 정상 사용자의 최신 토큰도 함께 끊겼다 → 다시 로그인해야 한다
        after = await client.post("/auth/refresh", headers={"Cookie": f"refresh_token={new}"})
        assert after.status_code == 401


@pytest.mark.asyncio
async def test_login_purges_expired_refresh_tokens(test_db_pool, seeded_user):
    from app.main import app
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="https://test") as client:
        await _login(client, seeded_user)
        async with test_db_pool.acquire() as conn:
            await conn.execute("UPDATE refresh_tokens SET expires_at = now() - interval '1 day'")
        await _login(client, seeded_user)
    async with test_db_pool.acquire() as conn:
        assert await conn.fetchval("SELECT COUNT(*) FROM refresh_tokens") == 1
