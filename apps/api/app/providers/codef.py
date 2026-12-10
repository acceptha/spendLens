"""CODEF(codef.io) — 카드사에 대신 로그인해 승인내역을 가져다주는 조회 업체.

- 요청 본문은 URL 인코딩한 JSON, 응답도 URL 인코딩돼 온다.
- 카드사 비밀번호는 CODEF 공개키(RSA)로 암호화해 보낸다. 우리 쪽에는 저장하지 않는다 —
  등록이 끝나면 CODEF가 준 connected_id만 있으면 된다.
- 로그에 요청 본문·connected_id를 남기지 않는다.
"""
import base64
import json
import logging
import time
import urllib.parse
from datetime import date, datetime
from datetime import time as dtime
from decimal import Decimal, InvalidOperation
from typing import Any

import httpx
from cryptography.hazmat.primitives.asymmetric import padding
from cryptography.hazmat.primitives.asymmetric.rsa import RSAPublicKey
from cryptography.hazmat.primitives.serialization import load_der_public_key

from app.providers import Institution, ProviderError
from app.settings import settings
from app.transactions.schemas import TransactionIn

logger = logging.getLogger(__name__)

NAME = "codef"

INSTITUTIONS: tuple[Institution, ...] = (
    Institution("samsung_card", "삼성카드"),
    Institution("woori_card", "우리카드"),
    Institution("nh_card", "NH농협카드"),
)

# CODEF 기관 코드
_ORGANIZATION = {"samsung_card": "0303", "woori_card": "0309", "nh_card": "0304"}

_TOKEN_URL = "https://oauth.codef.io/oauth/token"  # noqa: S105 — 주소이지 비밀값이 아니다
_OK = "CF-00000"
_ALREADY_REGISTERED = "CF-04004"
# 카드사 로그인·조회는 CODEF가 카드사 사이트를 거치느라 수십 초가 걸릴 수 있다.
_TIMEOUT = httpx.Timeout(180.0, connect=15.0)
_MERCHANT_FALLBACK = "(가맹점명 없음)"

_token: tuple[str, float] | None = None  # (토큰, 만료 시각 monotonic)


def reset_token_cache() -> None:
    global _token
    _token = None


def _organization(institution: str) -> str:
    try:
        return _ORGANIZATION[institution]
    except KeyError:
        raise ProviderError("UNSUPPORTED_INSTITUTION", institution) from None


async def _access_token(client: httpx.AsyncClient) -> str:
    global _token
    if _token and _token[1] > time.monotonic():
        return _token[0]
    try:
        r = await client.post(
            _TOKEN_URL,
            data={"grant_type": "client_credentials", "scope": "read"},
            auth=(settings.codef_client_id, settings.codef_client_secret),
        )
    except httpx.HTTPError as exc:
        raise ProviderError("PROVIDER_UNREACHABLE", type(exc).__name__) from exc
    if r.status_code != 200:
        raise ProviderError("PROVIDER_AUTH_FAILED", f"HTTP {r.status_code}")
    body = r.json()
    # 만료 10분 전에 새로 받는다.
    _token = (body["access_token"], time.monotonic() + max(int(body.get("expires_in", 0)) - 600, 0))
    return _token[0]


async def _call(path: str, body: dict[str, Any]) -> tuple[dict[str, Any], Any]:
    """CODEF 호출. (result, data)를 돌려준다 — result.code 판정은 호출자가 한다."""
    async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
        # 캐시해 둔 토큰이 그 사이 무효가 됐으면(401) 새로 받아 한 번만 다시 부른다.
        for attempt in (1, 2):
            token = await _access_token(client)
            try:
                r = await client.post(
                    settings.codef_api_base + path,
                    content=urllib.parse.quote(json.dumps(body)),
                    headers={
                        "Authorization": f"Bearer {token}", "Content-Type": "application/json",
                    },
                )
            except httpx.HTTPError as exc:
                raise ProviderError("PROVIDER_UNREACHABLE", type(exc).__name__) from exc
            if r.status_code != 401:
                break
            reset_token_cache()
            if attempt == 2:
                raise ProviderError("PROVIDER_AUTH_FAILED", "HTTP 401")
    try:
        parsed = json.loads(urllib.parse.unquote_plus(r.text))
        return parsed["result"], parsed.get("data")
    except (ValueError, KeyError, TypeError):
        raise ProviderError("PROVIDER_BAD_RESPONSE", f"HTTP {r.status_code}") from None


def _encrypt(plain: str) -> str:
    key = load_der_public_key(base64.b64decode(settings.codef_public_key))
    if not isinstance(key, RSAPublicKey):
        raise ProviderError("PROVIDER_BAD_KEY", "CODEF_PUBLIC_KEY is not an RSA key")
    return base64.b64encode(key.encrypt(plain.encode("utf-8"), padding.PKCS1v15())).decode()


def _account(institution: str) -> dict[str, str]:
    return {
        "countryCode": "KR",
        "businessType": "CD",
        "clientType": "P",
        "organization": _organization(institution),
        "loginType": "1",  # 아이디·비밀번호
    }


def _first_error(result: dict[str, Any], data: Any) -> ProviderError:
    """등록 실패 응답에서 카드사가 준 구체적인 오류를 꺼낸다(없으면 전체 결과)."""
    errors = data.get("errorList") if isinstance(data, dict) else None
    if errors:
        return ProviderError(errors[0].get("code", "UNKNOWN"), errors[0].get("message", ""))
    return ProviderError(result.get("code", "UNKNOWN"), result.get("message", ""))


async def register(
    connected_id: str | None, institution: str, login_id: str, password: str
) -> str:
    account = {**_account(institution), "id": login_id, "password": _encrypt(password)}
    if connected_id is None:
        result, data = await _call("/v1/account/create", {"accountList": [account]})
    else:
        body = {"connectedId": connected_id, "accountList": [account]}
        result, data = await _call("/v1/account/add", body)
        error = _first_error(result, data) if result.get("code") != _OK else None
        if error and error.code == _ALREADY_REGISTERED:
            # 예전 연결이 CODEF에 남아 있다(해제가 CODEF 쪽에서 실패한 경우).
            # 로그인 정보를 갈아 끼운다.
            result, data = await _call("/v1/account/update", body)
    if result.get("code") != _OK:
        raise _first_error(result, data)
    new_id = data.get("connectedId") if isinstance(data, dict) else None
    if not new_id:
        raise ProviderError("PROVIDER_BAD_RESPONSE", "no connectedId")
    return new_id


def is_login_rejected(error: ProviderError) -> bool:
    """카드사가 아이디·비밀번호를 거절한 오류인지.

    CODEF의 오류 코드표를 확인하지 못해 코드로 가리지 않는다. 카드사가 준 설명에 비밀번호·
    아이디가 언급됐는지로 본다(예: "비밀번호 오류입니다", "아이디 또는 비밀번호를 확인"). 우리
    쪽 오류(PROVIDER_*)는 카드사에 닿지 못한 것이라 세지 않는다.
    """
    if error.code.startswith("PROVIDER_"):
        return False
    message = error.message.lower()
    return any(word in message for word in ("비밀번호", "아이디", "password"))


async def unregister(connected_id: str, institution: str) -> None:
    result, data = await _call(
        "/v1/account/delete",
        {"connectedId": connected_id, "accountList": [_account(institution)]},
    )
    if result.get("code") != _OK:
        raise _first_error(result, data)


async def fetch_card_approvals(
    connected_id: str, institution: str, start: date, end: date
) -> list[TransactionIn]:
    result, data = await _call(
        "/v1/kr/card/p/account/approval-list",
        {
            "organization": _organization(institution),
            "connectedId": connected_id,
            "startDate": start.strftime("%Y%m%d"),
            "endDate": end.strftime("%Y%m%d"),
            "orderBy": "0",
            "inquiryType": "1",  # 보유 카드 전체
            "memberStoreInfoType": "1",  # 가맹점 업종·주소 포함
        },
    )
    if result.get("code") != _OK:
        raise ProviderError(result.get("code", "UNKNOWN"), result.get("message", ""))
    if isinstance(data, dict):
        data = [data] if data else []  # 한 건이면 객체로, 없으면 빈 객체로 온다
    return approvals_to_transactions(data or [])


def _decimal(value: Any) -> Decimal | None:
    try:
        return Decimal(str(value).replace(",", "").strip())
    except (InvalidOperation, ValueError):
        return None


def _amount(row: dict[str, Any]) -> Decimal | None:
    """원화 금액. 해외 결제는 원화 환산액이 있을 때만 쓴다(없으면 None)."""
    krw = _decimal(row.get("resKRWAmt"))
    if krw:
        return krw
    if (row.get("resAccountCurrency") or "KRW") != "KRW":
        return None
    return _decimal(row.get("resUsedAmount"))


def _time(value: Any) -> dtime | None:
    try:
        return datetime.strptime(str(value), "%H%M%S").time()
    except ValueError:
        return None


def approvals_to_transactions(rows: list[dict[str, Any]]) -> list[TransactionIn]:
    """CODEF 승인내역 → TransactionIn. 날짜·금액을 읽을 수 없는 행은 건너뛴다.

    취소를 알리는 방식이 카드사마다 다르다. 어느 쪽이든 '원거래 한 행 + 음수 취소 한 행'으로
    맞춘다 — 엑셀 업로드와 같은 모양이라 합계에서 서로 상계되고, 먼저 가져온 거래가 나중에
    취소돼도 다음 가져오기에서 취소 행만 추가된다.

    - 삼성카드: 취소가 같은 승인번호의 **음수 행**으로 따로 온다.
    - 우리·NH농협카드: 원거래 행에 resCancelYN 표시만 붙는다. '1'은 전체 취소, '2'는 부분
      취소(금액은 resCancelAmount — 우리카드는 이 칸에 금액이 아닌 값이 와서 믿을 수 있을
      때만 쓴다). '3'(승인 거절)은 쓴 돈이 아니므로 버린다.
    """
    out: list[TransactionIn] = []
    for row in rows:
        if not isinstance(row, dict) or not row:
            continue
        amount = _amount(row)
        try:
            txn_date = datetime.strptime(str(row.get("resUsedDate")), "%Y%m%d").date()
        except ValueError:
            continue
        cancel = str(row.get("resCancelYN") or "0")
        if amount is None or amount == 0 or cancel == "3":
            continue

        digits = "".join(c for c in str(row.get("resCardNo") or "") if c.isdigit())
        months = str(row.get("resInstallmentMonth") or "")
        common: dict[str, Any] = {
            "txn_date": txn_date,
            "txn_time": _time(row.get("resUsedTime")),
            "merchant_raw": str(row.get("resMemberStoreName") or "").strip() or _MERCHANT_FALLBACK,
            "approval_no": str(row.get("resApprovalNo") or "").strip() or None,
            "card_last4": digits[-4:] if len(digits) >= 4 else None,
            "installment_months": int(months) if months.isdigit() and int(months) > 1 else None,
            "raw_row": row,
        }
        if amount < 0:
            out.append(TransactionIn(amount=amount, is_canceled=True, **common))
            continue
        out.append(TransactionIn(amount=amount, is_canceled=False, **common))
        canceled: Decimal | None = None
        if cancel == "1":
            canceled = amount
        elif cancel == "2":
            partial = _decimal(row.get("resCancelAmount"))
            canceled = partial if partial and 0 < partial <= amount else None
        if canceled:
            out.append(TransactionIn(amount=-canceled, is_canceled=True, **common))
    return out
