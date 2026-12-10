"""카드사 연결·가져오기 — 조회 업체는 가짜로 바꾼다(실제 CODEF 호출 없음)."""
import asyncio
import datetime
from decimal import Decimal
from uuid import uuid4

import httpx
import pytest
from httpx import ASGITransport

from app.connections import routes, service
from app.main import app
from app.providers import Institution, ProviderError
from app.redis_client import acquire_redis
from app.transactions.schemas import TransactionIn
from app.transactions.service import today_kst


class FakeProvider:
    NAME = "codef"
    INSTITUTIONS = (Institution("samsung_card", "삼성카드"), Institution("woori_card", "우리카드"))

    def __init__(self):
        self.registered: list[tuple[str | None, str, str, str]] = []
        self.unregistered: list[tuple[str, str]] = []
        self.fetched: list[tuple[str, str, datetime.date, datetime.date]] = []
        self.approvals: dict[str, list[TransactionIn]] = {}
        self.fail_register: ProviderError | None = None
        self.fail_fetch: Exception | None = None
        self.fail_unregister: ProviderError | None = None

    async def register(self, connected_id, institution, login_id, password):
        self.registered.append((connected_id, institution, login_id, password))
        if self.fail_register:
            raise self.fail_register
        return connected_id or "cid-1"

    async def unregister(self, connected_id, institution):
        if self.fail_unregister:
            raise self.fail_unregister
        self.unregistered.append((connected_id, institution))

    def is_login_rejected(self, error):
        return "비밀번호" in error.message

    async def fetch_card_approvals(self, connected_id, institution, start, end):
        self.fetched.append((connected_id, institution, start, end))
        if self.fail_fetch:
            raise self.fail_fetch
        return [t.model_copy() for t in self.approvals.get(institution, [])]


@pytest.fixture
def provider(monkeypatch):
    fake = FakeProvider()
    monkeypatch.setattr(routes, "get_provider", lambda: fake)
    return fake


def _txn(amount, approval_no, *, day=None, merchant="동네마트", canceled=False):
    return TransactionIn(
        txn_date=day or today_kst(), amount=Decimal(amount), merchant_raw=merchant,
        approval_no=approval_no, card_last4="5678", is_canceled=canceled, raw_row={},
    )


async def _client():
    return httpx.AsyncClient(
        transport=ASGITransport(app=app, raise_app_exceptions=False), base_url="http://test")


async def _signup(ac):
    r = await ac.post("/auth/signup",
                      json={"email": f"_conn-{uuid4()}@example.com", "password": "abcd1234"})
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


async def _signup_with_id(ac, pool):
    email = f"_conn-{uuid4()}@example.com"
    r = await ac.post("/auth/signup", json={"email": email, "password": "abcd1234"})
    async with pool.acquire() as conn:
        user_id = await conn.fetchval("SELECT id FROM users WHERE email = $1", email)
    return {"Authorization": f"Bearer {r.json()['access_token']}"}, user_id


async def _connect(ac, h, institution="samsung_card"):
    r = await ac.post("/connections", headers=h, json={
        "institution": institution, "login_id": "myid", "password": "s3cret!"})
    await service.wait_idle()
    return r


async def _state(ac, h):
    body = (await ac.get("/connections", headers=h)).json()
    return {c["institution"]: c for c in body["connections"]}


async def test_list_reports_disabled_without_provider_keys():
    async with await _client() as ac:
        h = await _signup(ac)
        r = await ac.get("/connections", headers=h)
        assert r.json() == {"enabled": False, "connections": []}
        assert (await ac.post("/connections/sync", headers=h)).status_code == 404
        r = await ac.post("/connections", headers=h, json={
            "institution": "samsung_card", "login_id": "a", "password": "b"})
        assert (r.status_code, r.json()["detail"]) == (404, "SYNC_DISABLED")


async def test_list_requires_login():
    async with await _client() as ac:
        assert (await ac.get("/connections")).status_code == 401


async def test_list_shows_every_supported_institution_as_not_connected(provider):
    async with await _client() as ac:
        h = await _signup(ac)
        body = (await ac.get("/connections", headers=h)).json()
    assert body["enabled"] is True
    assert [(c["institution"], c["name"], c["state"]) for c in body["connections"]] == [
        ("samsung_card", "삼성카드", "none"), ("woori_card", "우리카드", "none")]


async def test_connect_registers_then_imports_the_first_90_days(provider, test_db_pool):
    provider.approvals["samsung_card"] = [_txn("12500", "A1"), _txn("3000", "A2")]
    async with await _client() as ac:
        h = await _signup(ac)
        r = await _connect(ac, h)
        assert r.status_code == 202, r.text
        state = (await _state(ac, h))["samsung_card"]
        txns = (await ac.get("/transactions", headers=h)).json()

    assert provider.registered == [(None, "samsung_card", "myid", "s3cret!")]
    [(cid, inst, start, end)] = provider.fetched
    assert (cid, inst, end - start) == ("cid-1", "samsung_card", datetime.timedelta(days=90))
    assert (state["state"], state["last_inserted"], state["last_skipped"], state["error"]) == (
        "connected", 2, 0, None)
    assert state["last_synced_at"] is not None
    assert sorted((t["approval_no"], t["source_type"], t["payment_method"]) for t in txns) == [
        ("A1", "samsung_card_codef", "card:samsung:5678"),
        ("A2", "samsung_card_codef", "card:samsung:5678")]
    # 비밀번호·아이디는 어디에도 저장하지 않는다.
    async with test_db_pool.acquire() as conn:
        row = await conn.fetchrow("SELECT * FROM connections")
    assert "s3cret!" not in str(dict(row)) and "myid" not in str(dict(row))


async def test_connect_failure_is_reported_and_nothing_is_saved(provider, test_db_pool):
    provider.fail_register = ProviderError("CF-12801", "비밀번호 오류입니다.")
    async with await _client() as ac:
        h = await _signup(ac)
        assert (await _connect(ac, h)).status_code == 202
        state = (await _state(ac, h))["samsung_card"]

    assert state["state"] == "none"
    assert state["error"] == {"code": "CF-12801", "message": "비밀번호 오류입니다."}
    async with test_db_pool.acquire() as conn:
        assert await conn.fetchval("SELECT count(*) FROM connections") == 0


async def test_connect_error_clears_on_the_next_successful_attempt(provider):
    async with await _client() as ac:
        h = await _signup(ac)
        provider.fail_register = ProviderError("CF-12801", "비밀번호 오류입니다.")
        await _connect(ac, h)
        provider.fail_register = None
        await _connect(ac, h)
        state = (await _state(ac, h))["samsung_card"]
    assert (state["state"], state["error"]) == ("connected", None)


async def test_connect_rejects_unknown_institution_and_empty_fields(provider):
    async with await _client() as ac:
        h = await _signup(ac)
        r = await ac.post("/connections", headers=h, json={
            "institution": "moon_card", "login_id": "a", "password": "b"})
        assert (r.status_code, r.json()["detail"]) == (400, "UNSUPPORTED_INSTITUTION")
        r = await ac.post("/connections", headers=h, json={
            "institution": "samsung_card", "login_id": "a", "password": ""})
        assert r.status_code == 422
        assert "moon" not in str(provider.registered)


async def test_connect_while_busy_returns_409(provider, test_db_pool):
    async with await _client() as ac:
        h, me = await _signup_with_id(ac, test_db_pool)
        assert await service.claim(me, "samsung_card", "connecting")
        r = await ac.post("/connections", headers=h, json={
            "institution": "samsung_card", "login_id": "a", "password": "b"})
        state = (await _state(ac, h))["samsung_card"]
    assert (r.status_code, r.json()["detail"]) == (409, "CONNECTION_BUSY")
    assert state["state"] == "connecting"
    assert provider.registered == []


async def test_connect_is_rate_limited_to_protect_the_card_account(provider):
    provider.fail_register = ProviderError("CF-12801", "비밀번호 오류입니다.")
    async with await _client() as ac:
        h = await _signup(ac)
        codes = [(await _connect(ac, h)).status_code for _ in range(6)]
    assert codes == [202] * 5 + [429]
    assert len(provider.registered) == 5


async def test_second_institution_reuses_the_connected_id(provider):
    async with await _client() as ac:
        h = await _signup(ac)
        await _connect(ac, h, "samsung_card")
        await _connect(ac, h, "woori_card")
    assert [(cid, inst) for cid, inst, _, _ in provider.registered] == [
        (None, "samsung_card"), ("cid-1", "woori_card")]


async def test_sync_adds_only_new_rows_and_overlaps_the_last_30_days(provider):
    provider.approvals["samsung_card"] = [_txn("12500", "A1")]
    async with await _client() as ac:
        h = await _signup(ac)
        await _connect(ac, h)
        provider.approvals["samsung_card"].append(_txn("900", "A2"))
        r = await ac.post("/connections/sync", headers=h)
        await service.wait_idle()
        state = (await _state(ac, h))["samsung_card"]
        txns = (await ac.get("/transactions", headers=h)).json()

    assert (r.status_code, r.json()) == (202, {"started": ["samsung_card"]})
    assert (state["last_inserted"], state["last_skipped"]) == (1, 1)
    assert len(txns) == 2
    _, _, start, end = provider.fetched[-1]
    assert end - start == datetime.timedelta(days=30)


async def test_sync_adds_a_cancel_row_when_an_imported_approval_is_canceled_later(provider):
    provider.approvals["samsung_card"] = [_txn("12500", "A1")]
    async with await _client() as ac:
        h = await _signup(ac)
        await _connect(ac, h)
        provider.approvals["samsung_card"].append(_txn("-12500", "A1", canceled=True))
        await ac.post("/connections/sync", headers=h)
        await service.wait_idle()
        txns = (await ac.get("/transactions", headers=h)).json()
    assert sorted((float(t["amount"]), t["is_canceled"]) for t in txns) == [
        (-12500.0, True), (12500.0, False)]


async def test_sync_skips_rows_already_uploaded_from_a_statement(provider, test_db_pool):
    """엑셀로 올린 같은 카드사 거래(날짜·금액 같음)는 다시 넣지 않는다 — 몇 번을 가져와도."""
    today = today_kst()
    provider.approvals["woori_card"] = [
        _txn("5000", "B2"), _txn("5000", "B1"), _txn("7000", "B3")]
    async with await _client() as ac:
        h, me = await _signup_with_id(ac, test_db_pool)
        async with test_db_pool.acquire() as conn:
            await conn.execute(
                """
                INSERT INTO transactions (user_id, source_type, txn_date, amount, merchant_raw,
                                          category, dedup_hash, raw_row)
                VALUES ($1, 'woori_card_xlsx', $2, 5000, '엑셀 표기 가맹점', 'food', 'x1', '{}')
                """,
                me, today,
            )
        await _connect(ac, h, "woori_card")
        first = (await _state(ac, h))["woori_card"]
        provider.approvals["woori_card"].reverse()  # 순서가 바뀌어 와도 같은 것을 건너뛴다
        await ac.post("/connections/sync", headers=h)
        await service.wait_idle()
        txns = (await ac.get("/transactions", headers=h)).json()

    assert (first["last_inserted"], first["last_skipped"]) == (2, 1)
    assert sorted((t["approval_no"] or "", t["source_type"]) for t in txns) == [
        ("", "woori_card_xlsx"), ("B2", "woori_card_codef"), ("B3", "woori_card_codef")]


async def test_sync_does_not_treat_another_card_companys_upload_as_overlap(provider, test_db_pool):
    provider.approvals["samsung_card"] = [_txn("5000", "A1")]
    async with await _client() as ac:
        h, me = await _signup_with_id(ac, test_db_pool)
        async with test_db_pool.acquire() as conn:
            await conn.execute(
                """
                INSERT INTO transactions (user_id, source_type, txn_date, amount, merchant_raw,
                                          category, dedup_hash, raw_row)
                VALUES ($1, 'woori_card_xlsx', $2, 5000, '다른 카드', 'food', 'x1', '{}')
                """,
                me, today_kst(),
            )
        await _connect(ac, h)
        state = (await _state(ac, h))["samsung_card"]
    assert state["last_inserted"] == 1


async def test_sync_failure_keeps_the_connection_and_reports_the_error(provider):
    async with await _client() as ac:
        h = await _signup(ac)
        await _connect(ac, h)
        provider.fail_fetch = ProviderError("CF-12100", "카드사 점검 중입니다.")
        await ac.post("/connections/sync", headers=h)
        await service.wait_idle()
        failed = (await _state(ac, h))["samsung_card"]
        provider.fail_fetch = None
        await ac.post("/connections/sync", headers=h)
        await service.wait_idle()
        recovered = (await _state(ac, h))["samsung_card"]

    assert failed["state"] == "connected"
    assert failed["error"] == {"code": "CF-12100", "message": "카드사 점검 중입니다."}
    assert recovered["error"] is None


async def test_sync_hides_internal_errors_behind_a_generic_code(provider):
    async with await _client() as ac:
        h = await _signup(ac)
        await _connect(ac, h)
        provider.fail_fetch = RuntimeError("boom: secret detail")
        await ac.post("/connections/sync", headers=h)
        await service.wait_idle()
        state = (await _state(ac, h))["samsung_card"]
    assert state["error"] == {"code": "INTERNAL", "message": ""}


async def test_sync_with_nothing_connected_starts_nothing(provider):
    async with await _client() as ac:
        h = await _signup(ac)
        r = await ac.post("/connections/sync", headers=h)
    assert r.json() == {"started": []}
    assert provider.fetched == []


async def test_sync_only_touches_the_callers_connections(provider):
    provider.approvals["samsung_card"] = [_txn("100", "A1")]
    async with await _client() as ac:
        h1, h2 = await _signup(ac), await _signup(ac)
        await _connect(ac, h1)
        r = await ac.post("/connections/sync", headers=h2)
        other = (await ac.get("/transactions", headers=h2)).json()
        state = (await _state(ac, h2))["samsung_card"]
    assert (r.json(), other, state["state"]) == ({"started": []}, [], "none")


async def test_disconnect_removes_the_login_at_the_provider_but_keeps_transactions(provider):
    provider.approvals["samsung_card"] = [_txn("12500", "A1")]
    async with await _client() as ac:
        h = await _signup(ac)
        await _connect(ac, h)
        r = await ac.delete("/connections/samsung_card", headers=h)
        state = (await _state(ac, h))["samsung_card"]
        txns = (await ac.get("/transactions", headers=h)).json()
        again = await ac.delete("/connections/samsung_card", headers=h)

    assert r.status_code == 204
    assert provider.unregistered == [("cid-1", "samsung_card")]
    assert (state["state"], len(txns)) == ("none", 1)
    assert (again.status_code, again.json()["detail"]) == (404, "NOT_CONNECTED")


async def test_disconnect_keeps_the_connection_when_the_provider_refuses(provider):
    async with await _client() as ac:
        h = await _signup(ac)
        await _connect(ac, h)
        provider.fail_unregister = ProviderError("CF-00401", "토큰 오류")
        r = await ac.delete("/connections/samsung_card", headers=h)
        state = (await _state(ac, h))["samsung_card"]
    assert r.status_code == 502
    assert r.json()["detail"] == {
        "error": "DISCONNECT_FAILED", "code": "CF-00401", "message": "토큰 오류"}
    assert state["state"] == "connected"


async def test_connect_rolls_back_the_provider_login_when_it_cannot_be_recorded(
    provider, monkeypatch, test_db_pool
):
    """업체 등록은 됐는데 우리 쪽 저장이 실패하면, 지울 방법을 잃기 전에 업체 등록을 되돌린다."""
    async def broken_save(*args):
        raise RuntimeError("db down")

    monkeypatch.setattr(service, "_save_connection", broken_save)
    async with await _client() as ac:
        h = await _signup(ac)
        await _connect(ac, h)
        state = (await _state(ac, h))["samsung_card"]

    assert provider.unregistered == [("cid-1", "samsung_card")]
    assert (state["state"], state["error"]) == ("none", {"code": "INTERNAL", "message": ""})
    async with test_db_pool.acquire() as conn:
        assert await conn.fetchval("SELECT count(*) FROM connections") == 0


async def test_reconnect_failure_to_record_leaves_the_existing_login_alone(provider, monkeypatch):
    """이미 연결된 기관을 다시 연결하다 저장이 실패하면 기존 연결의 로그인은 지우지 않는다."""
    async with await _client() as ac:
        h = await _signup(ac)
        await _connect(ac, h)

        async def broken_save(*args):
            raise RuntimeError("db down")

        monkeypatch.setattr(service, "_save_connection", broken_save)
        await _connect(ac, h)
        state = (await _state(ac, h))["samsung_card"]

    assert provider.unregistered == []
    assert state["state"] == "connected"


async def test_release_leaves_a_lock_that_another_job_took_over(provider, test_db_pool):
    """TTL이 지나 다른 작업이 새로 잡은 잠금을, 늦게 끝난 앞 작업이 풀지 못한다."""
    async with await _client() as ac:
        h, me = await _signup_with_id(ac, test_db_pool)
        stale = await service.claim(me, "samsung_card", "syncing")
        async with acquire_redis() as r:  # 앞 작업의 잠금이 만료됐다
            await r.delete(service._busy_key(me, "samsung_card"))
        current = await service.claim(me, "samsung_card", "syncing")
        assert stale and current and stale != current

        await service.release(me, "samsung_card", stale)
        assert (await _state(ac, h))["samsung_card"]["state"] == "syncing"

        await service.release(me, "samsung_card", current)
        assert (await _state(ac, h))["samsung_card"]["state"] == "none"


async def test_shutdown_cancels_a_running_job_and_frees_its_lock(provider, monkeypatch):
    """배포·재시작으로 서버가 내려가도 화면이 "가져오는 중"에 묶이지 않는다."""
    started = asyncio.Event()

    async def never_returns(*args):
        started.set()
        await asyncio.sleep(3600)

    async with await _client() as ac:
        h = await _signup(ac)
        await _connect(ac, h)
        monkeypatch.setattr(provider, "fetch_card_approvals", never_returns)
        await ac.post("/connections/sync", headers=h)
        await started.wait()
        assert (await _state(ac, h))["samsung_card"]["state"] == "syncing"

        await service.shutdown(grace=0.05)
        state = (await _state(ac, h))["samsung_card"]

    assert not service._tasks
    assert state["state"] == "connected"


async def test_shutdown_lets_a_job_that_finishes_in_time_complete(provider):
    provider.approvals["samsung_card"] = [_txn("12500", "A1")]
    async with await _client() as ac:
        h = await _signup(ac)
        await ac.post("/connections", headers=h, json={
            "institution": "samsung_card", "login_id": "myid", "password": "s3cret!"})
        await service.shutdown(grace=30)
        state = (await _state(ac, h))["samsung_card"]
    assert (state["state"], state["last_inserted"]) == ("connected", 1)


async def _expire(pool, institution="samsung_card"):
    """연결 유지 시간이 지난 것으로 만든다."""
    async with pool.acquire() as conn:
        await conn.execute(
            "UPDATE connections SET expires_at = now() - interval '1 minute' "
            "WHERE institution = $1", institution)


async def test_connection_lasts_six_hours(provider):
    async with await _client() as ac:
        h = await _signup(ac)
        await _connect(ac, h)
        state = (await _state(ac, h))["samsung_card"]
    expires = datetime.datetime.fromisoformat(state["expires_at"])
    left = expires - datetime.datetime.now(datetime.UTC)
    assert datetime.timedelta(hours=5, minutes=59) < left <= datetime.timedelta(hours=6)


async def test_sync_within_the_six_hours_needs_no_login_again(provider):
    provider.approvals["samsung_card"] = [_txn("12500", "A1")]
    async with await _client() as ac:
        h = await _signup(ac)
        await _connect(ac, h)
        provider.approvals["samsung_card"].append(_txn("900", "A2"))
        r = await ac.post("/connections/sync", headers=h)
        await service.wait_idle()
    assert r.json() == {"started": ["samsung_card"]}
    assert len(provider.registered) == 1  # 로그인 정보는 처음 한 번만 받았다


async def test_expired_connection_shows_as_not_connected_and_cannot_sync(provider, test_db_pool):
    async with await _client() as ac:
        h = await _signup(ac)
        await _connect(ac, h)
        await _expire(test_db_pool)
        state = (await _state(ac, h))["samsung_card"]
        r = await ac.post("/connections/sync", headers=h)
        await service.wait_idle()
    assert (state["state"], state["expires_at"]) == ("none", None)
    assert r.json() == {"started": []}
    assert len(provider.fetched) == 1  # 처음 연결할 때 한 번뿐


async def test_reconnecting_after_expiry_starts_another_six_hours(provider, test_db_pool):
    provider.approvals["samsung_card"] = [_txn("12500", "A1")]
    async with await _client() as ac:
        h = await _signup(ac)
        await _connect(ac, h)
        await _expire(test_db_pool)
        await _connect(ac, h)
        state = (await _state(ac, h))["samsung_card"]
        txns = (await ac.get("/transactions", headers=h)).json()
    assert state["state"] == "connected"
    assert [cid for cid, *_ in provider.registered] == [None, "cid-1"]  # 같은 connected_id
    assert len(txns) == 1  # 다시 연결해도 거래가 두 번 들어가지 않는다


async def test_expire_due_removes_the_login_at_the_provider_and_the_row(provider, test_db_pool):
    """유지 시간이 지나면 조회 업체에 등록된 로그인을 지운다. 가져온 거래는 남는다."""
    provider.approvals["samsung_card"] = [_txn("12500", "A1")]
    async with await _client() as ac:
        h = await _signup(ac)
        await _connect(ac, h)
        await _connect(ac, h, "woori_card")
        await _expire(test_db_pool)

        assert await service.expire_due(provider) == 1
        states = await _state(ac, h)
        txns = (await ac.get("/transactions", headers=h)).json()

    assert provider.unregistered == [("cid-1", "samsung_card")]
    assert (states["samsung_card"]["state"], states["woori_card"]["state"]) == (
        "none", "connected")
    assert len(txns) == 1
    async with test_db_pool.acquire() as conn:
        assert await conn.fetch("SELECT institution FROM connections") == [("woori_card",)]


async def test_expire_due_keeps_the_row_to_retry_when_the_provider_refuses(
    provider, test_db_pool
):
    async with await _client() as ac:
        h = await _signup(ac)
        await _connect(ac, h)
        await _expire(test_db_pool)
        provider.fail_unregister = ProviderError("CF-00401", "토큰 오류")
        assert await service.expire_due(provider) == 0
        async with test_db_pool.acquire() as conn:
            assert await conn.fetchval("SELECT count(*) FROM connections") == 1
        # 그동안에도 만료된 연결로는 가져올 수 없고, 잠금은 풀려 있다.
        assert (await _state(ac, h))["samsung_card"]["state"] == "none"

        provider.fail_unregister = None
        assert await service.expire_due(provider) == 1
    assert provider.unregistered == [("cid-1", "samsung_card")]


async def test_expire_due_leaves_a_connection_that_is_being_reconnected(provider, test_db_pool):
    async with await _client() as ac:
        h, me = await _signup_with_id(ac, test_db_pool)
        await _connect(ac, h)
        await _expire(test_db_pool)
        token = await service.claim(me, "samsung_card", "connecting")
        assert await service.expire_due(provider) == 0
        await service.release(me, "samsung_card", token)
    assert provider.unregistered == []


async def test_login_failures_are_counted_until_a_connection_succeeds(provider):
    """카드사가 비밀번호를 거절한 횟수를 보여준다 — 몇 번 더 틀리면 잠기는지 알 수 있게."""
    async with await _client() as ac:
        h = await _signup(ac)
        provider.fail_register = ProviderError("CF-12801", "비밀번호 오류입니다.")
        await _connect(ac, h)
        await _connect(ac, h)
        twice = (await _state(ac, h))["samsung_card"]["login_failures"]
        other = (await _state(ac, h))["woori_card"]["login_failures"]
        provider.fail_register = None
        await _connect(ac, h)
        after = (await _state(ac, h))["samsung_card"]["login_failures"]
    assert (twice, other, after) == (2, 0, 0)


async def test_failures_that_are_not_about_the_login_are_not_counted(provider):
    async with await _client() as ac:
        h = await _signup(ac)
        provider.fail_register = ProviderError("PROVIDER_UNREACHABLE", "ConnectTimeout")
        await _connect(ac, h)
        state = (await _state(ac, h))["samsung_card"]
    assert (state["login_failures"], state["error"]["code"]) == (0, "PROVIDER_UNREACHABLE")


async def test_expiry_loop_keeps_sweeping_even_after_a_failed_round(
    provider, monkeypatch, test_db_pool
):
    """주기 작업은 한 번 실패해도 멈추지 않는다 — 멈추면 로그인이 업체에 계속 남는다."""
    import app.providers

    rounds = 0
    real = service.expire_due

    async def flaky(p):
        nonlocal rounds
        rounds += 1
        if rounds == 1:
            raise RuntimeError("db hiccup")
        return await real(p)

    monkeypatch.setattr(app.providers, "get_provider", lambda: provider)
    monkeypatch.setattr(service, "expire_due", flaky)
    async with await _client() as ac:
        h = await _signup(ac)
        await _connect(ac, h)
        await _expire(test_db_pool)
        loop = asyncio.create_task(service.run_expiry_loop(interval=0.01))
        try:
            for _ in range(200):
                if provider.unregistered:
                    break
                await asyncio.sleep(0.01)
        finally:
            loop.cancel()
            await asyncio.gather(loop, return_exceptions=True)
    assert rounds >= 2
    assert provider.unregistered == [("cid-1", "samsung_card")]
