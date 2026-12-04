"""달력용 일별 집계 — 일별 지출의 합은 월 지출 총액(summary)과 같아야 한다."""
import datetime
from uuid import uuid4

import httpx
from httpx import ASGITransport

from app.main import app


async def _client():
    return httpx.AsyncClient(
        transport=ASGITransport(app=app, raise_app_exceptions=False),
        base_url="http://test",
    )


async def _signup(ac):
    email = f"_by-day-{uuid4()}@example.com"
    r = await ac.post("/auth/signup", json={"email": email, "password": "abcd1234"})
    token = r.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}, email


async def _txn(pool, email, d, amount, *, canceled=False, category="shopping"):
    async with pool.acquire() as conn:
        uid = await conn.fetchval("SELECT id FROM users WHERE email=$1", email)
        await conn.execute(
            "INSERT INTO transactions (user_id, source_type, txn_date, amount, merchant_raw, "
            "merchant_normalized, category, is_canceled, dedup_hash, raw_row) "
            "VALUES ($1,'test',$2,$3,'M','M',$4,$5,$6,'{}'::jsonb)",
            uid, datetime.date.fromisoformat(d), amount, category, canceled, str(uuid4()))


async def test_by_day_groups_expense_and_income_per_date(test_db_pool):
    async with await _client() as ac:
        h, email = await _signup(ac)
        await _txn(test_db_pool, email, "2026-03-10", 10000, category="snack")
        await _txn(test_db_pool, email, "2026-03-10", 5000, category="food")
        await _txn(test_db_pool, email, "2026-03-25", -3000000, category="salary")
        await _txn(test_db_pool, email, "2026-03-25", 20000, category="shopping")
        await _txn(test_db_pool, email, "2026-04-01", 999, category="snack")  # 다른 달
        r = await ac.get("/dashboard/by-day?month=2026-03", headers=h)
    assert r.status_code == 200, r.text
    days = {d["date"]: d for d in r.json()}
    assert list(days) == ["2026-03-10", "2026-03-25"]  # 거래 있는 날만, 날짜순
    assert float(days["2026-03-10"]["expense"]) == 15000
    assert float(days["2026-03-10"]["income"]) == 0
    assert days["2026-03-10"]["count"] == 2
    assert float(days["2026-03-25"]["expense"]) == 20000
    assert float(days["2026-03-25"]["income"]) == 3000000


async def test_by_day_nets_cancel_and_excludes_transfers(test_db_pool):
    async with await _client() as ac:
        h, email = await _signup(ac)
        await _txn(test_db_pool, email, "2026-03-27", 25000, category="shopping")
        await _txn(test_db_pool, email, "2026-03-27", -25000, canceled=True, category="shopping")
        await _txn(test_db_pool, email, "2026-03-27", 7000, category="snack")
        await _txn(test_db_pool, email, "2026-03-28", 500000, category="own_transfer")
        days = (await ac.get("/dashboard/by-day?month=2026-03", headers=h)).json()
        summary = (await ac.get("/dashboard/summary?month=2026-03", headers=h)).json()
    by_date = {d["date"]: d for d in days}
    assert float(by_date["2026-03-27"]["expense"]) == 7000
    assert float(by_date["2026-03-27"]["income"]) == 0  # 취소 행은 수입이 아니다
    assert float(by_date["2026-03-28"]["expense"]) == 0  # 이체는 지출이 아니다
    # 달력의 일별 합 = 대시보드 월 지출
    assert sum(float(d["expense"]) for d in days) == float(summary["total_amount"]) == 7000


async def test_by_day_empty_month_returns_empty_list(test_db_pool):
    async with await _client() as ac:
        h, _ = await _signup(ac)
        r = await ac.get("/dashboard/by-day?month=2026-03", headers=h)
    assert r.json() == []


async def test_by_day_rejects_bad_month(test_db_pool):
    async with await _client() as ac:
        h, _ = await _signup(ac)
        r = await ac.get("/dashboard/by-day?month=2026-3", headers=h)
    assert r.status_code == 400
    assert r.json()["detail"] == "INVALID_MONTH_FORMAT"


async def test_by_day_only_own_transactions(test_db_pool):
    async with await _client() as ac:
        h_a, _ = await _signup(ac)
        _, email_b = await _signup(ac)
        await _txn(test_db_pool, email_b, "2026-03-10", 10000)
        r = await ac.get("/dashboard/by-day?month=2026-03", headers=h_a)
    assert r.json() == []
