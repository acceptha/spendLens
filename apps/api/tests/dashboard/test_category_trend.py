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
    email = f"_trend-{uuid4()}@example.com"
    r = await ac.post("/auth/signup", json={"email": email, "password": "abcd1234"})
    return {"Authorization": f"Bearer {r.json()['access_token']}"}, email


async def _ins(pool, email, d, amount, category="shopping", *, canceled=False, override=None):
    async with pool.acquire() as conn:
        u = await conn.fetchrow("SELECT id FROM users WHERE email=$1", email)
        await conn.execute(
            "INSERT INTO transactions (user_id, source_type, txn_date, amount, merchant_raw, "
            "category, user_category_override, is_canceled, dedup_hash, raw_row) "
            "VALUES ($1,'test',$2,$3,'M',$4,$5,$6,$7,'{}'::jsonb)",
            u["id"], datetime.date.fromisoformat(d), amount, category, override, canceled,
            str(uuid4()))


def _series(body):
    return {c["category"]: [float(a) for a in c["amounts"]] for c in body["categories"]}


async def test_category_trend_returns_monthly_amounts_per_category(test_db_pool):
    async with await _client() as ac:
        h, email = await _signup(ac)
        await _ins(test_db_pool, email, "2024-01-10", 10000, "snack")
        await _ins(test_db_pool, email, "2024-01-20", 5000, "snack")
        await _ins(test_db_pool, email, "2024-03-10", 30000, "snack")
        await _ins(test_db_pool, email, "2024-03-11", 70000, "groceries")
        r = await ac.get("/dashboard/category-trend", headers=h)
    assert r.status_code == 200, r.text
    body = r.json()
    # 빈 달(2월)도 축에 남고 0으로 채운다.
    assert body["months"] == ["2024-01", "2024-02", "2024-03"]
    assert _series(body) == {"groceries": [0, 0, 70000], "snack": [15000, 0, 30000]}
    # 합이 큰 카테고리가 먼저.
    assert [(c["category"], float(c["total"])) for c in body["categories"]] == [
        ("groceries", 70000), ("snack", 45000),
    ]


async def test_category_trend_nets_cancels_and_excludes_non_spending(test_db_pool):
    async with await _client() as ac:
        h, email = await _signup(ac)
        await _ins(test_db_pool, email, "2024-05-01", 30000, "shopping")
        await _ins(test_db_pool, email, "2024-05-02", -12000, "shopping", canceled=True)
        await _ins(test_db_pool, email, "2024-05-03", 8000, "food")
        await _ins(test_db_pool, email, "2024-05-03", -8000, "food", canceled=True)  # 전액 취소
        await _ins(test_db_pool, email, "2024-05-04", 500000, "own_transfer")
        await _ins(test_db_pool, email, "2024-05-04", 200000, "card_payment")
        await _ins(test_db_pool, email, "2024-05-05", -3000000, "salary")
        body = (await ac.get("/dashboard/category-trend", headers=h)).json()
    assert _series(body) == {"shopping": [18000]}


async def test_category_trend_monthly_sum_matches_cashflow_expense(test_db_pool):
    async with await _client() as ac:
        h, email = await _signup(ac)
        await _ins(test_db_pool, email, "2024-05-01", 30000, "shopping")
        await _ins(test_db_pool, email, "2024-05-02", 4500, "snack")
        await _ins(test_db_pool, email, "2024-06-02", 9000, "snack")
        await _ins(test_db_pool, email, "2024-06-03", 100000, "own_transfer")
        trend = (await ac.get("/dashboard/category-trend", headers=h)).json()
        flow = (await ac.get("/dashboard/cashflow-by-month", headers=h)).json()
    sums = [sum(float(c["amounts"][i]) for c in trend["categories"])
            for i in range(len(trend["months"]))]
    assert trend["months"] == [f["month"] for f in flow]
    assert sums == [float(f["expense"]) for f in flow]


async def test_category_trend_uses_user_override(test_db_pool):
    async with await _client() as ac:
        h, email = await _signup(ac)
        await _ins(test_db_pool, email, "2024-05-01", 7000, "shopping", override="food")
        body = (await ac.get("/dashboard/category-trend", headers=h)).json()
    assert _series(body) == {"food": [7000]}


async def test_category_trend_window_is_last_n_months(test_db_pool):
    async with await _client() as ac:
        h, email = await _signup(ac)
        for m in range(1, 11):
            await _ins(test_db_pool, email, f"2024-{m:02d}-15", 1000 * m, "snack")
        body = (await ac.get("/dashboard/category-trend?last_n=3", headers=h)).json()
    assert body["months"] == ["2024-08", "2024-09", "2024-10"]
    assert _series(body) == {"snack": [8000, 9000, 10000]}


async def test_category_trend_only_own_transactions(test_db_pool):
    async with await _client() as ac:
        h, email = await _signup(ac)
        _, other = await _signup(ac)
        await _ins(test_db_pool, other, "2024-05-01", 99000, "shopping")
        await _ins(test_db_pool, email, "2024-05-01", 1000, "snack")
        body = (await ac.get("/dashboard/category-trend", headers=h)).json()
    assert _series(body) == {"snack": [1000]}


async def test_category_trend_empty_without_transactions(test_db_pool):
    async with await _client() as ac:
        h, _ = await _signup(ac)
        r = await ac.get("/dashboard/category-trend", headers=h)
    assert r.json() == {"months": [], "categories": []}


async def test_category_trend_invalid_last_n_400(test_db_pool):
    async with await _client() as ac:
        h, _ = await _signup(ac)
        r = await ac.get("/dashboard/category-trend?last_n=99", headers=h)
    assert r.status_code == 400
    assert r.json()["detail"] == "INVALID_LAST_N"
