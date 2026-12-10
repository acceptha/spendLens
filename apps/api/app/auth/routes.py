import asyncio
import logging
from datetime import UTC, datetime, timedelta
from uuid import UUID

import asyncpg
import jwt as pyjwt
from asyncpg.exceptions import UniqueViolationError
from fastapi import APIRouter, Cookie, HTTPException, Request, Response, status

from app.auth.jwt import create_access_token, create_refresh_token, decode_token
from app.auth.password import (
    PasswordPolicyError,
    hash_password,
    validate_password_policy,
    verify_password,
)
from app.auth.schemas import (
    LoginRequest,
    LoginResponse,
    RefreshResponse,
    SignupRequest,
    SignupResponse,
)
from app.common import rate_limit
from app.db import acquire
from app.settings import settings

router = APIRouter(prefix="/auth", tags=["auth"])
logger = logging.getLogger(__name__)

_HOUR = 3600
# 로그인은 **실패만** 센다. IP 키는 X-Forwarded-For 위조로 우회될 수 있으므로
# 계정(이메일) 키를 함께 건다 — 한 계정에 대한 대입은 IP를 바꿔도 시간당 이 횟수로 묶인다.
_LOGIN_MAX_FAILURES_PER_IP = 5
_LOGIN_MAX_FAILURES_PER_EMAIL = 10
_SIGNUP_MAX_PER_IP = 5
_SIGNUP_MAX_GLOBAL = 100  # IP 위조로 IP별 한도를 피해도 전체 가입 수는 묶인다

# 방금(이 시간 안에) 회전된 refresh 토큰이 다시 오는 것은 탭 두 개가 동시에 refresh한
# 정상 경합으로 본다. 그보다 오래된 폐기 토큰의 재사용은 탈취로 보고 전 세션을 끊는다.
_REUSE_GRACE = timedelta(seconds=30)

# 없는 이메일로 로그인해도 해시 검증을 한 번 한다 — 검증을 건너뛰면 응답이 눈에 띄게 빨라
# 응답 시간만으로 가입된 이메일을 가려낼 수 있다.
_DUMMY_HASH = hash_password("spendlens-no-such-user")


def _client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def _set_refresh_cookie(response: Response, refresh: str) -> None:
    response.set_cookie(
        key="refresh_token",
        value=refresh,
        max_age=settings.jwt_refresh_ttl_days * 86400,
        httponly=True,
        secure=True,
        samesite="lax",
        path="/auth",
    )


async def _start_session(conn: asyncpg.Connection, user_id: UUID, response: Response) -> str:
    """access 토큰 발급 + refresh 토큰 저장·쿠키 설정. access 토큰을 반환."""
    access = create_access_token(user_id)
    refresh, jti = create_refresh_token(user_id)
    expires_at = datetime.now(UTC) + timedelta(days=settings.jwt_refresh_ttl_days)
    await conn.execute(
        "INSERT INTO refresh_tokens (jti, user_id, expires_at) VALUES ($1, $2, $3)",
        jti, user_id, expires_at,
    )
    _set_refresh_cookie(response, refresh)
    return access


@router.post("/login", response_model=LoginResponse)
async def login(req: LoginRequest, request: Request, response: Response) -> LoginResponse:
    ip = _client_ip(request)
    email_key = req.email.lower()
    await rate_limit.ensure_not_blocked(
        "login", ip, max_failures=_LOGIN_MAX_FAILURES_PER_IP
    )
    await rate_limit.ensure_not_blocked(
        "login-email", email_key, max_failures=_LOGIN_MAX_FAILURES_PER_EMAIL
    )

    async with acquire() as conn:
        row = await conn.fetchrow(
            "SELECT id, password_hash FROM users WHERE email = $1", req.email
        )
        # argon2 검증은 수십 ms짜리 CPU 작업 — 이벤트 루프를 막지 않게 스레드에서 돌린다.
        matches = await asyncio.to_thread(
            verify_password, row["password_hash"] if row else _DUMMY_HASH, req.password
        )
        if row is None or not matches:
            await rate_limit.record_failure("login", ip, window_seconds=_HOUR)
            await rate_limit.record_failure("login-email", email_key, window_seconds=_HOUR)
            raise HTTPException(status_code=401, detail="INVALID_CREDENTIALS")

        user_id = row["id"]
        # 만료된 refresh 토큰 행은 쓸모가 없다 — 로그인할 때 치워 테이블이 무한히 크지 않게.
        await conn.execute(
            "DELETE FROM refresh_tokens WHERE user_id = $1 AND expires_at < now()", user_id
        )
        access = await _start_session(conn, user_id, response)

    return LoginResponse(access_token=access)


@router.post("/refresh", response_model=RefreshResponse)
async def refresh(
    response: Response, refresh_token: str | None = Cookie(default=None)
) -> RefreshResponse:
    if not refresh_token:
        raise HTTPException(status_code=401, detail="MISSING_REFRESH")

    try:
        payload = decode_token(refresh_token)
    except pyjwt.ExpiredSignatureError as exc:
        raise HTTPException(status_code=401, detail="TOKEN_EXPIRED") from exc
    except pyjwt.InvalidTokenError as exc:
        raise HTTPException(status_code=401, detail="INVALID_TOKEN") from exc

    if payload.get("type") != "refresh":
        raise HTTPException(status_code=401, detail="WRONG_TOKEN_TYPE")

    try:
        user_id = UUID(payload["sub"])
        jti = UUID(payload["jti"])
    except (KeyError, ValueError) as exc:
        raise HTTPException(status_code=401, detail="INVALID_TOKEN") from exc

    async with acquire() as conn:
        access: str | None = None
        async with conn.transaction():
            # 회전은 한 문장으로 — 동시에 온 두 요청 중 하나만 이 UPDATE에 성공한다.
            rotated = await conn.fetchval(
                """
                UPDATE refresh_tokens SET revoked_at = now()
                WHERE jti = $1 AND user_id = $2
                  AND revoked_at IS NULL AND expires_at > now()
                RETURNING true
                """,
                jti, user_id,
            )
            if rotated:
                access = await _start_session(conn, user_id, response)

        if access is None:
            revoked_at = await conn.fetchval(
                "SELECT revoked_at FROM refresh_tokens WHERE jti = $1 AND user_id = $2",
                jti, user_id,
            )
            if revoked_at is not None and datetime.now(UTC) - revoked_at > _REUSE_GRACE:
                # 이미 회전된 토큰이 뒤늦게 다시 왔다 = 누군가 예전 토큰을 들고 있다.
                await conn.execute(
                    "UPDATE refresh_tokens SET revoked_at = now() "
                    "WHERE user_id = $1 AND revoked_at IS NULL",
                    user_id,
                )
                logger.warning("refresh token reuse detected; revoked all sessions user=%s",
                               user_id)
            raise HTTPException(status_code=401, detail="TOKEN_REVOKED")

    return RefreshResponse(access_token=access)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(response: Response, refresh_token: str | None = Cookie(default=None)) -> None:
    if refresh_token:
        try:
            payload = decode_token(refresh_token)
            jti = UUID(payload["jti"])
            async with acquire() as conn:
                await conn.execute(
                    "UPDATE refresh_tokens"
                    " SET revoked_at = now() WHERE jti = $1 AND revoked_at IS NULL",
                    jti,
                )
        except (pyjwt.InvalidTokenError, KeyError, ValueError):
            pass
    response.delete_cookie("refresh_token", path="/auth")


@router.post("/signup", response_model=SignupResponse)
async def signup(
    req: SignupRequest, request: Request, response: Response
) -> SignupResponse:
    if not settings.signup_enabled:
        raise HTTPException(status_code=403, detail="SIGNUP_DISABLED")

    await rate_limit.check(
        "signup", _client_ip(request), max_attempts=_SIGNUP_MAX_PER_IP, window_seconds=_HOUR
    )
    await rate_limit.check(
        "signup-global", "all", max_attempts=_SIGNUP_MAX_GLOBAL, window_seconds=_HOUR
    )

    try:
        validate_password_policy(req.password)
    except PasswordPolicyError as exc:
        raise HTTPException(status_code=400, detail="WEAK_PASSWORD") from exc

    pwd_hash = await asyncio.to_thread(hash_password, req.password)

    async with acquire() as conn, conn.transaction():
        try:
            # savepoint — 중복 이메일로 INSERT가 실패해도 바깥 트랜잭션은 깨끗하게 끝난다.
            async with conn.transaction():
                row = await conn.fetchrow(
                    "INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id",
                    req.email,
                    pwd_hash,
                )
        except UniqueViolationError as exc:
            raise HTTPException(status_code=409, detail="EMAIL_ALREADY_EXISTS") from exc

        access = await _start_session(conn, row["id"], response)

    return SignupResponse(access_token=access)
