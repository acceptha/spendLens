"""취소 거래 상계 — 원거래(+)와 취소 행(−, is_canceled)은 지출에서 서로 지워진다.

카드사 명세서는 취소를 별도의 음수 행으로 내려준다. 취소 행은 수입이 아니다.
"""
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
    email = f"_cancel-{uuid4()}@example.com"
    r = await ac.post("/auth/signup", json={"email": email, "password": "abcd1234"})
    token = r.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}, email


async def _txn(pool, email, d, amount, *, canceled=False, category="shopping", merchant="M"):
    async with pool.acquire() as conn:
        uid = await conn.fetchval("SELECT id FROM users WHERE email=$1", email)
        await conn.execute(
            "INSERT INTO transactions (user_id, source_type, txn_date, amount, merchant_raw, "
            "merchant_normalized, category, is_canceled, dedup_hash, raw_row) "
            "VALUES ($1,'test',$2,$3,$4,$4,$5,$6,$7,'{}'::jsonb)",
            uid, datetime.date.fromisoformat(d), amount, merchant, category, canceled,
            str(uuid4()))


async def _seed_pair_and_purchase(pool, email):
    """25,000원 결제 후 전체취소 + 정상 결제 10,000원."""
    await _txn(pool, email, "2026-03-27", 25000, category="shopping", merchant="취소가게")
    await _txn(pool, email, "2026-03-27", -25000, canceled=True, category="shopping",
               merchant="취소가게")
    await _txn(pool, email, "2026-03-10", 10000, category="snack", merchant="카페")


async def test_summary_nets_out_canceled_pair(test_db_pool):
    async with await _client() as ac:
        h, email = await _signup(ac)
        await _seed_pair_and_purchase(test_db_pool, email)
        body = (await ac.get("/dashboard/summary?month=2026-03", headers=h)).json()
    assert float(body["total_amount"]) == 10000
    # 취소 행(음수)은 수입이 아니다
    assert float(body["income_total"]) == 0
    # 건수는 실제 결제 행만(취소 행 제외)
    assert body["transaction_count"] == 2


async def test_by_category_and_top_merchants_hide_fully_canceled(test_db_pool):
    async with await _client() as ac:
        h, email = await _signup(ac)
        await _seed_pair_and_purchase(test_db_pool, email)
        cats = (await ac.get("/dashboard/by-category?month=2026-03", headers=h)).json()
        merchants = (await ac.get("/dashboard/top-merchants?month=2026-03", headers=h)).json()
    assert [(c["category"], float(c["amount"])) for c in cats] == [("snack", 10000)]
    assert [m["merchant_raw"] for m in merchants] == ["카페"]


async def test_by_cost_type_and_cashflow_net_out_canceled(test_db_pool):
    async with await _client() as ac:
        h, email = await _signup(ac)
        await _seed_pair_and_purchase(test_db_pool, email)
        cost = (await ac.get("/dashboard/by-cost-type?month=2026-03", headers=h)).json()
        flow = (await ac.get("/dashboard/cashflow-by-month", headers=h)).json()
    assert sum(float(b["amount"]) for b in cost) == 10000
    assert [(f["month"], float(f["expense"]), float(f["income"])) for f in flow] == [
        ("2026-03", 10000, 0)
    ]


async def test_partial_cancel_reduces_spending(test_db_pool):
    async with await _client() as ac:
        h, email = await _signup(ac)
        await _txn(test_db_pool, email, "2026-03-05", 30000, category="shopping")
        await _txn(test_db_pool, email, "2026-03-06", -12000, canceled=True, category="shopping")
        body = (await ac.get("/dashboard/summary?month=2026-03", headers=h)).json()
        cats = (await ac.get("/dashboard/by-category?month=2026-03", headers=h)).json()
    assert float(body["total_amount"]) == 18000
    assert [(c["category"], float(c["amount"]), c["count"]) for c in cats] == [
        ("shopping", 18000, 1)
    ]


async def test_budget_spent_nets_out_canceled(test_db_pool, monkeypatch):
    from app.budgets import service as budgets
    monkeypatch.setattr(budgets, "today_kst", lambda: datetime.date(2026, 3, 31))
    async with await _client() as ac:
        h, email = await _signup(ac)
        await _seed_pair_and_purchase(test_db_pool, email)
        for cat in ("_total", "shopping"):
            r = await ac.put("/budgets", headers=h, json={"category": cat, "amount": 100000})
            assert r.status_code < 300, r.text
        items = (await ac.get("/budgets/status?month=2026-03", headers=h)).json()["items"]
    spent = {i["category"]: float(i["spent"]) for i in items}
    assert spent == {"_total": 10000, "shopping": 0}
