import pytest

from app.redis_client import acquire_redis, close_redis, init_redis


async def test_redis_set_get_roundtrip():
    """Pool lifecycle: init → use → close. Standalone, doesn't rely on conftest auto-init."""
    await init_redis()
    try:
        async with acquire_redis() as r:
            await r.set("test:roundtrip", "hello")
            value = await r.get("test:roundtrip")
        assert value == "hello"
    finally:
        await close_redis()


async def test_acquire_redis_raises_when_pool_not_initialized():
    # conftest auto-initializes pool — close it for this test
    await close_redis()
    try:
        with pytest.raises(RuntimeError, match="redis pool not initialized"):
            async with acquire_redis() as _:
                pass
    finally:
        # restore for subsequent tests
        await init_redis()


async def test_redis_calls_time_out_instead_of_waiting_forever():
    """타임아웃이 없으면 응답 없는 Redis에 로그인·/healthz가 함께 묶인다(fail-open도 못 한다)."""
    await init_redis()
    async with acquire_redis() as r:
        kwargs = r.connection_pool.connection_kwargs
    assert 0 < kwargs["socket_connect_timeout"] <= 5
    assert 0 < kwargs["socket_timeout"] <= 5
