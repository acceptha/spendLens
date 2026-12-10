from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException

from app.auth.deps import current_user_id
from app.common import rate_limit
from app.connections import service
from app.connections.schemas import (
    ConnectionOut,
    ConnectionsResponse,
    ConnectRequest,
    SyncStartResponse,
)
from app.db import acquire
from app.providers import Provider, ProviderError, get_provider

router = APIRouter(prefix="/connections", tags=["connections"])

# 비밀번호를 틀린 채 반복하면 카드사 계정이 잠긴다 — 연결 시도 자체를 제한한다.
_CONNECT_MAX_PER_HOUR = 5
# 조회 업체 호출 한도(데모 키는 하루 100회)를 한 사용자가 다 쓰지 않게.
_SYNC_MAX_PER_HOUR = 10


def _provider_or_404() -> Provider:
    provider = get_provider()
    if provider is None:
        raise HTTPException(status_code=404, detail="SYNC_DISABLED")
    return provider


def _require_institution(provider: Provider, institution: str) -> None:
    if institution not in {i.key for i in provider.INSTITUTIONS}:
        raise HTTPException(status_code=400, detail="UNSUPPORTED_INSTITUTION")


@router.get("", response_model=ConnectionsResponse, summary="카드사 연결 상태")
async def list_connections(
    user_id: UUID = Depends(current_user_id),  # noqa: B008
) -> ConnectionsResponse:
    provider = get_provider()
    if provider is None:
        return ConnectionsResponse(enabled=False)
    async with acquire() as conn:
        rows = await service.list_connections(conn, user_id, provider)
    return ConnectionsResponse(enabled=True, connections=[ConnectionOut(**r) for r in rows])


@router.post("", status_code=202, summary="카드사 연결 (백그라운드로 연결 후 첫 가져오기)")
async def connect(
    body: ConnectRequest,
    user_id: UUID = Depends(current_user_id),  # noqa: B008
) -> None:
    provider = _provider_or_404()
    _require_institution(provider, body.institution)
    await rate_limit.check(
        "connect", str(user_id), max_attempts=_CONNECT_MAX_PER_HOUR, window_seconds=3600)
    token = await service.claim(user_id, body.institution, "connecting")
    if token is None:
        raise HTTPException(status_code=409, detail="CONNECTION_BUSY")
    service.spawn(service.run_connect(
        provider, user_id, body.institution, body.login_id, body.password.get_secret_value(),
        token))


@router.post("/sync", status_code=202, response_model=SyncStartResponse,
             summary="연결된 카드사 내역 지금 가져오기 (백그라운드)")
async def sync(
    user_id: UUID = Depends(current_user_id),  # noqa: B008
) -> SyncStartResponse:
    provider = _provider_or_404()
    await rate_limit.check(
        "sync", str(user_id), max_attempts=_SYNC_MAX_PER_HOUR, window_seconds=3600)
    async with acquire() as conn:
        institutions = await service.connected_institutions(conn, user_id, provider)
    started = []
    for institution in institutions:
        # 이미 진행 중인 카드사는 건너뛴다.
        token = await service.claim(user_id, institution, "syncing")
        if token is not None:
            service.spawn(service.run_sync(provider, user_id, institution, token))
            started.append(institution)
    return SyncStartResponse(started=started)


@router.delete("/{institution}", status_code=204, summary="카드사 연결 해제 (거래는 남는다)")
async def disconnect(
    institution: str,
    user_id: UUID = Depends(current_user_id),  # noqa: B008
) -> None:
    provider = _provider_or_404()
    _require_institution(provider, institution)
    token = await service.claim(user_id, institution, "syncing")
    if token is None:
        raise HTTPException(status_code=409, detail="CONNECTION_BUSY")
    try:
        async with acquire() as conn:
            found = await service.disconnect(conn, provider, user_id, institution)
    except ProviderError as exc:
        raise HTTPException(
            status_code=502,
            detail={"error": "DISCONNECT_FAILED", "code": exc.code, "message": exc.message},
        ) from exc
    finally:
        await service.release(user_id, institution, token)
    if not found:
        raise HTTPException(status_code=404, detail="NOT_CONNECTED")
