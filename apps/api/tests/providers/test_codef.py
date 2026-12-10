"""CODEF 업체 모듈 — 실제 CODEF는 부르지 않는다(_call을 가짜로 바꾼다)."""
import base64
import datetime
from decimal import Decimal

import httpx
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa

from app.providers import ProviderError, codef
from app.settings import settings

OK = {"code": "CF-00000", "message": "성공"}


def _row(**over):
    base = {
        "resUsedDate": "20261206", "resUsedTime": "144310", "resCardNo": "1234********5678",
        "resMemberStoreName": " 동네마트 ", "resUsedAmount": "12500", "resApprovalNo": "11112222",
        "resCancelYN": "0", "resCancelAmount": "", "resInstallmentMonth": "",
        "resAccountCurrency": "KRW", "resKRWAmt": "", "resMemberStoreType": "슈퍼마켓",
    }
    base.update(over)
    return base


def _summary(txns):
    return [(t.amount, t.is_canceled, t.approval_no) for t in txns]


def test_approvals_maps_a_plain_row():
    [t] = codef.approvals_to_transactions([_row()])
    assert (t.txn_date, t.txn_time) == (datetime.date(2026, 12, 6), datetime.time(14, 43, 10))
    assert (t.amount, t.merchant_raw, t.approval_no, t.card_last4) == (
        Decimal("12500"), "동네마트", "11112222", "5678")
    assert (t.is_canceled, t.installment_months) == (False, None)
    assert t.raw_row["resMemberStoreType"] == "슈퍼마켓"  # 원본은 그대로 남긴다


def test_approvals_keeps_installment_months_only_when_split():
    lump, split = codef.approvals_to_transactions(
        [_row(resInstallmentMonth="00"), _row(resInstallmentMonth="03", resApprovalNo="2")])
    assert (lump.installment_months, split.installment_months) == (None, 3)


def test_approvals_negative_row_is_a_cancel_row():
    """삼성카드: 취소가 같은 승인번호의 음수 행으로 따로 온다 — 원거래 행은 그대로."""
    txns = codef.approvals_to_transactions(
        [_row(), _row(resUsedAmount="-12500", resCancelYN="1")])
    assert _summary(txns) == [
        (Decimal("12500"), False, "11112222"), (Decimal("-12500"), True, "11112222")]


def test_approvals_flagged_row_becomes_original_plus_cancel():
    """NH농협·우리카드: 원거래 행에 취소 표시만 붙는다."""
    txns = codef.approvals_to_transactions([_row(resCancelYN="1", resCancelAmount="12500")])
    assert _summary(txns) == [
        (Decimal("12500"), False, "11112222"), (Decimal("-12500"), True, "11112222")]


def test_approvals_full_cancel_ignores_unusable_cancel_amount():
    """우리카드는 취소금액 칸에 금액이 아닌 값이 온다 — 전체 취소는 사용금액으로 상계한다."""
    txns = codef.approvals_to_transactions(
        [_row(resCancelYN="1", resCancelAmount="202612061443")])
    assert [t.amount for t in txns] == [Decimal("12500"), Decimal("-12500")]


def test_approvals_partial_cancel_uses_cancel_amount_only_when_plausible():
    ok = codef.approvals_to_transactions([_row(resCancelYN="2", resCancelAmount="2,500")])
    bad = codef.approvals_to_transactions([_row(resCancelYN="2", resCancelAmount="202612061443")])
    assert [t.amount for t in ok] == [Decimal("12500"), Decimal("-2500")]
    assert [t.amount for t in bad] == [Decimal("12500")]  # 금액을 모르면 지어내지 않는다


def test_approvals_skips_declined_unreadable_and_empty_rows():
    rows = [
        _row(resCancelYN="3"),             # 승인 거절
        _row(resUsedDate="잘못된날짜"),
        _row(resUsedAmount=""),
        {},                                 # 내역이 없으면 빈 객체가 온다
    ]
    assert codef.approvals_to_transactions(rows) == []


def test_approvals_foreign_currency_uses_krw_amount_or_skips():
    with_krw, without = (
        codef.approvals_to_transactions(
            [_row(resAccountCurrency="USD", resUsedAmount="10.50", resKRWAmt="14800")]),
        codef.approvals_to_transactions([_row(resAccountCurrency="USD", resUsedAmount="10.50")]),
    )
    assert [t.amount for t in with_krw] == [Decimal("14800")]
    assert without == []


def test_approvals_falls_back_when_merchant_and_card_are_missing():
    [t] = codef.approvals_to_transactions(
        [_row(resMemberStoreName="", resCardNo="", resApprovalNo="")])
    assert (t.merchant_raw, t.card_last4, t.approval_no) == ("(가맹점명 없음)", None, None)


@pytest.fixture
def public_key(monkeypatch):
    private = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    der = private.public_key().public_bytes(
        serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
    monkeypatch.setattr(settings, "codef_public_key", base64.b64encode(der).decode())
    return private


@pytest.fixture
def calls(monkeypatch):
    """codef._call을 가짜로 바꾼다. replies에 넣은 순서대로 응답한다."""
    log: list[tuple[str, dict]] = []
    replies: list[tuple[dict, object]] = []

    async def fake_call(path, body):
        log.append((path, body))
        return replies.pop(0)

    monkeypatch.setattr(codef, "_call", fake_call)
    return log, replies


async def test_register_creates_and_sends_only_an_encrypted_password(public_key, calls):
    log, replies = calls
    replies.append((OK, {"connectedId": "cid-1", "successList": [{}]}))

    assert await codef.register(None, "samsung_card", "myid", "p@ss w0rd") == "cid-1"

    [(path, body)] = log
    [account] = body["accountList"]
    assert path == "/v1/account/create"
    assert (account["organization"], account["businessType"], account["loginType"],
            account["id"]) == ("0303", "CD", "1", "myid")
    assert "p@ss w0rd" not in str(body)
    decrypted = public_key.decrypt(base64.b64decode(account["password"]), padding.PKCS1v15())
    assert decrypted == b"p@ss w0rd"


async def test_register_adds_to_an_existing_connected_id(public_key, calls):
    log, replies = calls
    replies.append((OK, {"connectedId": "cid-1"}))

    assert await codef.register("cid-1", "nh_card", "id", "pw") == "cid-1"
    assert (log[0][0], log[0][1]["connectedId"]) == ("/v1/account/add", "cid-1")


async def test_register_updates_when_the_account_is_still_registered(public_key, calls):
    log, replies = calls
    replies.append((
        {"code": "CF-04000", "message": "실패"},
        {"errorList": [{"code": "CF-04004", "message": "이미 등록된 기관"}]},
    ))
    replies.append((OK, {"connectedId": "cid-1"}))

    assert await codef.register("cid-1", "woori_card", "id", "pw") == "cid-1"
    assert [p for p, _ in log] == ["/v1/account/add", "/v1/account/update"]


async def test_register_raises_the_card_company_error(public_key, calls):
    _, replies = calls
    replies.append((
        {"code": "CF-04000", "message": "사용자 계정정보 등록에 실패했습니다."},
        {"errorList": [{"code": "CF-12801", "message": "비밀번호 오류입니다."}]},
    ))

    with pytest.raises(ProviderError) as exc:
        await codef.register(None, "samsung_card", "id", "wrong")
    assert (exc.value.code, exc.value.message) == ("CF-12801", "비밀번호 오류입니다.")


async def test_register_rejects_an_unknown_institution(public_key, calls):
    with pytest.raises(ProviderError) as exc:
        await codef.register(None, "moon_card", "id", "pw")
    assert exc.value.code == "UNSUPPORTED_INSTITUTION"


async def test_unregister_deletes_without_credentials(calls):
    log, replies = calls
    replies.append((OK, {}))

    await codef.unregister("cid-1", "nh_card")

    [(path, body)] = log
    assert path == "/v1/account/delete"
    assert body == {"connectedId": "cid-1", "accountList": [{
        "countryCode": "KR", "businessType": "CD", "clientType": "P",
        "organization": "0304", "loginType": "1"}]}


async def test_fetch_card_approvals_requests_the_range_and_maps_rows(calls):
    log, replies = calls
    replies.append((OK, [_row(), _row(resApprovalNo="2", resCancelYN="1")]))

    txns = await codef.fetch_card_approvals(
        "cid-1", "woori_card", datetime.date(2026, 11, 1), datetime.date(2026, 12, 8))

    [(path, body)] = log
    assert path == "/v1/kr/card/p/account/approval-list"
    assert (body["organization"], body["startDate"], body["endDate"]) == (
        "0309", "20261101", "20261208")
    assert len(txns) == 3  # 정상 1 + (원거래 + 취소)


async def test_fetch_card_approvals_accepts_a_single_object_and_an_empty_one(calls):
    _, replies = calls
    replies.extend([(OK, _row()), (OK, {})])
    args = ("cid-1", "woori_card", datetime.date(2026, 12, 1), datetime.date(2026, 12, 8))

    assert len(await codef.fetch_card_approvals(*args)) == 1
    assert await codef.fetch_card_approvals(*args) == []


async def test_fetch_card_approvals_raises_on_provider_error(calls):
    _, replies = calls
    replies.append(({"code": "CF-12100", "message": "카드사 점검 중"}, {}))

    with pytest.raises(ProviderError) as exc:
        await codef.fetch_card_approvals(
            "cid-1", "nh_card", datetime.date(2026, 12, 1), datetime.date(2026, 12, 8))
    assert exc.value.code == "CF-12100"


def _fake_codef_http(monkeypatch, api_statuses: list[int]):
    """codef가 쓰는 httpx 클라이언트를 가짜 서버에 붙인다. api_statuses 순서대로 응답한다."""
    seen: list[tuple[str, str | None]] = []
    issued = iter(["token-1", "token-2", "token-3"])

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.host == "oauth.codef.io":
            seen.append(("token", None))
            return httpx.Response(200, json={"access_token": next(issued), "expires_in": 3600})
        seen.append(("api", request.headers["Authorization"]))
        status = api_statuses.pop(0)
        if status == 401:
            return httpx.Response(401, text="")
        return httpx.Response(200, text='{"result": {"code": "CF-00000"}, "data": {"ok": 1}}')

    real_client = httpx.AsyncClient
    monkeypatch.setattr(
        codef.httpx, "AsyncClient",
        lambda **kw: real_client(transport=httpx.MockTransport(handler)),
    )
    codef.reset_token_cache()
    return seen


async def test_call_gets_a_new_token_and_retries_once_when_the_cached_one_is_rejected(monkeypatch):
    seen = _fake_codef_http(monkeypatch, [401, 200])
    try:
        result, data = await codef._call("/v1/x", {})
    finally:
        codef.reset_token_cache()
    assert (result["code"], data) == ("CF-00000", {"ok": 1})
    assert seen == [
        ("token", None), ("api", "Bearer token-1"), ("token", None), ("api", "Bearer token-2")]


async def test_call_gives_up_after_a_second_401(monkeypatch):
    seen = _fake_codef_http(monkeypatch, [401, 401])
    try:
        with pytest.raises(ProviderError) as exc:
            await codef._call("/v1/x", {})
    finally:
        codef.reset_token_cache()
    assert exc.value.code == "PROVIDER_AUTH_FAILED"
    assert [kind for kind, _ in seen] == ["token", "api", "token", "api"]


def test_is_login_rejected_goes_by_what_the_card_company_said():
    assert codef.is_login_rejected(ProviderError("CF-12801", "비밀번호 오류입니다."))
    assert codef.is_login_rejected(ProviderError("CF-12100", "아이디 또는 비밀번호를 확인하세요."))
    assert not codef.is_login_rejected(ProviderError("CF-00401", "토큰 오류"))
    # 카드사에 닿지 못한 오류는 카드사의 오류 횟수를 늘리지 않는다
    assert not codef.is_login_rejected(ProviderError("PROVIDER_UNREACHABLE", "password"))
