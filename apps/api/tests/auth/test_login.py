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
async def test_login_success(seeded_user):
    from app.main import app
    email, pwd = seeded_user
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="https://test") as client:
        resp = await client.post("/auth/login", json={"email": email, "password": pwd})
    assert resp.status_code == 200
    body = resp.json()
    assert "access_token" in body
    assert body["token_type"] == "Bearer"  # noqa: S105
    assert "refresh_token" in resp.cookies


@pytest.mark.asyncio
async def test_login_wrong_password(seeded_user):
    from app.main import app
    email, _ = seeded_user
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="https://test") as client:
        resp = await client.post("/auth/login", json={"email": email, "password": "wrong"})
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_login_rate_limit_after_5_attempts():
    from app.main import app
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="https://test") as client:
        for _ in range(5):
            resp = await client.post(
                "/auth/login",
                json={"email": "nobody@example.com", "password": "wrong1234"},
            )
            assert resp.status_code == 401  # 5회까지는 인증 실패, rate limit 미발동
        resp = await client.post(
            "/auth/login",
            json={"email": "nobody@example.com", "password": "wrong1234"},
        )
    assert resp.status_code == 429


@pytest.mark.asyncio
async def test_successful_logins_do_not_consume_rate_limit(seeded_user):
    """실패만 센다 — 정상 사용자가 여러 번 로그인해도 잠기지 않는다."""
    from app.main import app
    email, pwd = seeded_user
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="https://test") as client:
        for _ in range(8):
            resp = await client.post("/auth/login", json={"email": email, "password": pwd})
            assert resp.status_code == 200


@pytest.mark.asyncio
async def test_login_rate_limit_per_account_survives_ip_change(seeded_user):
    """IP(X-Forwarded-For)를 매번 바꿔도 한 계정에 대한 대입은 계정 키로 막힌다."""
    from app.main import app
    email, pwd = seeded_user
    for i in range(10):
        transport = ASGITransport(app=app, raise_app_exceptions=False,
                                  client=(f"10.0.0.{i}", 1234))
        async with AsyncClient(transport=transport, base_url="https://test") as client:
            resp = await client.post("/auth/login", json={"email": email, "password": "nope1234"})
            assert resp.status_code == 401
    transport = ASGITransport(app=app, raise_app_exceptions=False, client=("10.0.9.9", 1234))
    async with AsyncClient(transport=transport, base_url="https://test") as client:
        # 올바른 비밀번호여도 잠긴 동안은 429
        resp = await client.post("/auth/login", json={"email": email, "password": pwd})
    assert resp.status_code == 429


@pytest.mark.asyncio
async def test_login_works_when_redis_is_down(seeded_user, monkeypatch):
    """rate limit은 fail-open — Redis 장애가 로그인 장애로 번지지 않는다."""
    from contextlib import asynccontextmanager

    from redis.exceptions import ConnectionError as RedisConnectionError

    from app.common import rate_limit
    from app.main import app

    @asynccontextmanager
    async def broken():
        raise RedisConnectionError("redis down")
        yield  # pragma: no cover

    monkeypatch.setattr(rate_limit, "acquire_redis", broken)
    email, pwd = seeded_user
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="https://test") as client:
        resp = await client.post("/auth/login", json={"email": email, "password": pwd})
    assert resp.status_code == 200


async def test_login_with_unknown_email_still_verifies_a_hash(monkeypatch):
    """없는 이메일도 해시 검증을 거친다 — 응답 시간으로 가입 여부가 드러나지 않게."""
    from app.auth import routes
    from app.main import app

    checked: list[str] = []
    real = routes.verify_password

    def spy(hashed, plain):
        checked.append(hashed)
        return real(hashed, plain)

    monkeypatch.setattr(routes, "verify_password", spy)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        r = await ac.post(
            "/auth/login", json={"email": "nobody@example.com", "password": "hunter2"})
    assert (r.status_code, r.json()["detail"]) == (401, "INVALID_CREDENTIALS")
    assert checked == [routes._DUMMY_HASH]
