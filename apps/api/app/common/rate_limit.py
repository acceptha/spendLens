"""Fixed-window rate limit via Redis.

Key format: ratelimit:{scope}:{key}:{YYYYMMDDHH}
TTL: window_seconds (e.g. 3600 for hourly).

두 가지 방식:
- check(): 진입 시점에 무조건 증가 (가입처럼 시도 자체를 제한할 때).
- ensure_not_blocked() + record_failure(): 실패만 센다 (로그인 — 정상 사용자가 로그인에
  성공할 때마다 한도가 깎이지 않게).

Redis 장애 시에는 **통과**시킨다(fail-open) — rate limit 때문에 로그인 전체가 500이
되는 것보다 일시적으로 제한이 풀리는 편이 낫다. 경고 로그를 남긴다.

주의: IP 기준 키는 프록시가 넘겨준 X-Forwarded-For를 믿는다. API 호스트로 직접 들어오는
요청은 이 헤더를 위조할 수 있으므로, 무차별 대입 방어는 IP 키만으로 충분하지 않다 —
로그인은 계정(이메일) 키를 함께 건다(app.auth.routes).
"""
import logging
from datetime import UTC, datetime

from fastapi import HTTPException
from redis.exceptions import RedisError

from app.redis_client import acquire_redis

logger = logging.getLogger(__name__)


def _key(scope: str, key: str) -> str:
    bucket = datetime.now(UTC).strftime("%Y%m%d%H")
    return f"ratelimit:{scope}:{key}:{bucket}"


def _too_many(ttl: int) -> HTTPException:
    return HTTPException(
        status_code=429,
        detail="TOO_MANY_REQUESTS",
        headers={"Retry-After": str(max(ttl, 1))},
    )


async def _incr(redis_key: str, window_seconds: int) -> int:
    async with acquire_redis() as r:
        # INCR + EXPIRE를 한 번에 — 사이에 끊겨 TTL 없는 키가 남지 않게.
        async with r.pipeline(transaction=True) as pipe:
            pipe.incr(redis_key)
            pipe.expire(redis_key, window_seconds, nx=True)
            count, _ = await pipe.execute()
    return count


async def check(
    endpoint: str,
    ip: str,
    *,
    max_attempts: int,
    window_seconds: int,
) -> None:
    """Increment counter; raise 429 if over limit.

    카운터는 진입 시점에 증가 (성공/실패 무관) — 시도 자체를 제한.
    """
    redis_key = _key(endpoint, ip)
    try:
        count = await _incr(redis_key, window_seconds)
        if count <= max_attempts:
            return
        async with acquire_redis() as r:
            ttl = await r.ttl(redis_key)
    except RedisError as exc:
        logger.warning("rate limit unavailable (fail-open) scope=%s: %s", endpoint, exc)
        return
    raise _too_many(ttl)


async def ensure_not_blocked(scope: str, key: str, *, max_failures: int) -> None:
    """이번 창에서 실패가 max_failures회 쌓였으면 429. 카운터는 건드리지 않는다."""
    redis_key = _key(scope, key)
    try:
        async with acquire_redis() as r:
            raw = await r.get(redis_key)
            if raw is None or int(raw) < max_failures:
                return
            ttl = await r.ttl(redis_key)
    except RedisError as exc:
        logger.warning("rate limit unavailable (fail-open) scope=%s: %s", scope, exc)
        return
    raise _too_many(ttl)


async def record_failure(scope: str, key: str, *, window_seconds: int) -> None:
    try:
        await _incr(_key(scope, key), window_seconds)
    except RedisError as exc:
        logger.warning("rate limit unavailable (fail-open) scope=%s: %s", scope, exc)
