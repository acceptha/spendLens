import pytest
from httpx import ASGITransport, AsyncClient


@pytest.mark.asyncio
async def test_healthz_returns_ok(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql://test")
    monkeypatch.setenv("ADMIN_EMAIL", "test@example.com")
    monkeypatch.setenv("ADMIN_PASSWORD_HASH", "$argon2id$xxx")
    monkeypatch.setenv("JWT_SECRET", "secret123")
    from app.main import app

    transport = ASGITransport(app=app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.get("/healthz")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok"}


@pytest.mark.asyncio
async def test_healthz_returns_503_when_db_is_down(monkeypatch):
    from contextlib import asynccontextmanager

    import app.main as main

    @asynccontextmanager
    async def broken():
        raise ConnectionError("db down")
        yield  # pragma: no cover

    monkeypatch.setattr(main, "acquire", broken)
    transport = ASGITransport(app=main.app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.get("/healthz")
    assert resp.status_code == 503
