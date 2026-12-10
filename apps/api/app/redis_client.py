"""Async Redis pool. Same lifecycle pattern as app.db.

Provides:
- init_redis() / close_redis(): called from FastAPI lifespan
- acquire_redis(): async context manager yielding a redis.asyncio.Redis client
"""
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import redis.asyncio as aioredis

from app.settings import settings

_pool: aioredis.Redis | None = None

_CONNECT_TIMEOUT = 2.0  # 초
_COMMAND_TIMEOUT = 3.0  # 초 — 블로킹 명령(BLPOP 등)은 쓰지 않는다


async def init_redis() -> None:
    global _pool
    if _pool is not None:
        return
    _pool = aioredis.from_url(
        settings.redis_url,
        encoding="utf-8",
        decode_responses=True,
        max_connections=20,
        # 타임아웃이 없으면 Redis가 응답 없이 멈췄을 때 호출이 끝없이 기다린다 — rate limit의
        # fail-open도, /healthz의 503도 오류가 올라와야 동작한다.
        socket_connect_timeout=_CONNECT_TIMEOUT,
        socket_timeout=_COMMAND_TIMEOUT,
    )


async def close_redis() -> None:
    global _pool
    if _pool is not None:
        await _pool.aclose()
        _pool = None


@asynccontextmanager
async def acquire_redis() -> AsyncIterator[aioredis.Redis]:
    if _pool is None:
        raise RuntimeError("redis pool not initialized")
    yield _pool
