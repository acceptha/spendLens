from datetime import date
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
    email = f"_cost-type-{uuid4()}@example.com"
    r = await ac.post("/auth/signup", json={"email": email, "password": "abcd1234"})
    return {"Authorization": f"Bearer {r.json()['access_token']}"}, email


async def _ins(conn, email, *, amount, category, override=None, canceled=False,
               txn_date=date(2026, 5, 10)):
    u = await conn.fetchrow("SELECT id FROM users WHERE email=$1", email)
    await conn.execute(
        "INSERT INTO transactions (user_id, source_type, txn_date, amount, merchant_raw, "
        "category, user_category_override, is_canceled, dedup_hash, raw_row) "
        "VALUES ($1,'test',$2,$3,'M',$4,$5,$6,$7,'{}'::jsonb)",
        u["id"], txn_date, amount, category, override, canceled, str(uuid4()))


async def test_by_cost_type_groups_categories_into_fixed_and_variable(test_db_pool):
    async with await _client() as ac:
        h, email = await _signup(ac)
        async with test_db_pool.acquire() as conn:
            await _ins(conn, email, amount=500000, category="housing")
            await _ins(conn, email, amount=55000, category="telecom")
            await _ins(conn, email, amount=9000, category="food")
            await _ins(conn, email, amount=8000, category="food")
            await _ins(conn, email, amount=4500, category="snack")
            await _ins(conn, email, amount=30000, category="custom:aaaaaaaaaaaa")

        r = await ac.get("/dashboard/by-cost-type?month=2026-05", headers=h)
        assert r.status_code == 200, r.text
        fixed, variable = r.json()
        assert fixed["cost_type"] == "fixed"
        assert float(fixed["amount"]) == 555000
        assert fixed["count"] == 2
        assert [c["category"] for c in fixed["categories"]] == ["housing", "telecom"]
        assert variable["cost_type"] == "variable"
        assert float(variable["amount"]) == 51500
        # 금액 큰 순, 추가 카테고리는 변동비
        rows = [(c["category"], float(c["amount"]), c["count"]) for c in variable["categories"]]
        assert rows == [("custom:aaaaaaaaaaaa", 30000, 1), ("food", 17000, 2), ("snack", 4500, 1)]


async def test_by_cost_type_matches_summary_total(test_db_pool):
    """이체·저축 제외, 취소 상계, 재분류 반영 — 두 합계의 합 = 월 지출 총액."""
    async with await _client() as ac:
        h, email = await _signup(ac)
        async with test_db_pool.acquire() as conn:
            await _ins(conn, email, amount=20000, category="subscription")
            await _ins(conn, email, amount=50000, category="own_transfer")            # 제외
            await _ins(conn, email, amount=70000, category="own_transfer", override="housing")
            await _ins(conn, email, amount=12000, category="shopping")
            await _ins(conn, email, amount=-12000, category="shopping", canceled=True)
            await _ins(conn, email, amount=-5000, category="food", canceled=True)  # 원거래: 전월

        r = await ac.get("/dashboard/by-cost-type?month=2026-05", headers=h)
        fixed, variable = r.json()
        assert float(fixed["amount"]) == 90000
        assert float(variable["amount"]) == -5000
        assert variable["categories"] == []  # 0 이하인 카테고리는 목록에서 숨긴다
        s = await ac.get("/dashboard/summary?month=2026-05", headers=h)
        assert float(s.json()["total_amount"]) == 85000


async def test_by_cost_type_empty_month_returns_both_buckets(test_db_pool):
    async with await _client() as ac:
        h, _ = await _signup(ac)
        r = await ac.get("/dashboard/by-cost-type?month=2026-05", headers=h)
        assert [(b["cost_type"], float(b["amount"]), b["categories"]) for b in r.json()] == [
            ("fixed", 0, []), ("variable", 0, [])]
        bad = await ac.get("/dashboard/by-cost-type?month=2026-5", headers=h)
        assert bad.status_code == 400
        assert bad.json()["detail"] == "INVALID_MONTH_FORMAT"
