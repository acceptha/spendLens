"""결제수단 — 출처에서 자동으로 정해지고, 사용자가 고치거나 카드에 이름을 붙일 수 있다."""
import datetime
from uuid import uuid4

import httpx
import pytest
from httpx import ASGITransport

from app.main import app
from app.transactions.payment import validate_payment_method


async def _client():
    return httpx.AsyncClient(
        transport=ASGITransport(app=app, raise_app_exceptions=False),
        base_url="http://test",
    )


async def _signup(ac):
    email = f"_pay-{uuid4()}@example.com"
    r = await ac.post("/auth/signup", json={"email": email, "password": "abcd1234"})
    token = r.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}, email


async def _txn(pool, email, *, source="woori_card_xlsx", last4="6247", amount=1000,
               d="2026-03-10", category="snack", canceled=False):
    async with pool.acquire() as conn:
        uid = await conn.fetchval("SELECT id FROM users WHERE email=$1", email)
        return await conn.fetchval(
            "INSERT INTO transactions (user_id, source_type, txn_date, amount, merchant_raw, "
            "merchant_normalized, category, card_last4, is_canceled, dedup_hash, raw_row) "
            "VALUES ($1,$2,$3,$4,'M','M',$5,$6,$7,$8,'{}'::jsonb) RETURNING id",
            uid, source, datetime.date.fromisoformat(d), amount, category, last4, canceled,
            str(uuid4()))


async def _methods_by_id(ac, h):
    rows = (await ac.get("/transactions", headers=h)).json()
    return {r["id"]: (r["payment_method"], r["payment_method_override"]) for r in rows}


@pytest.mark.parametrize("value", ["cash", "transfer", "card", "card:woori:6247", "card:samsung:"])
def test_validate_accepts_settable_methods(value):
    assert validate_payment_method(value) == value


@pytest.mark.parametrize("value", ["unknown", "", "CASH", "card:woori", "card:woori:62470", "x"])
def test_validate_rejects_other_values(value):
    with pytest.raises(ValueError):
        validate_payment_method(value)


async def test_auto_method_comes_from_source_and_card_digits(test_db_pool):
    async with await _client() as ac:
        h, email = await _signup(ac)
        woori = await _txn(test_db_pool, email, source="woori_card_xlsx", last4="6247")
        samsung = await _txn(test_db_pool, email, source="samsung_card_xlsx", last4="3456")
        no_digits = await _txn(test_db_pool, email, source="woori_card_xlsx", last4=None)
        bank = await _txn(test_db_pool, email, source="hana_bank_xlsx", last4=None)
        manual = await _txn(test_db_pool, email, source="manual", last4=None)
        got = await _methods_by_id(ac, h)
    assert got[str(woori)] == ("card:woori:6247", None)
    assert got[str(samsung)] == ("card:samsung:3456", None)
    assert got[str(no_digits)] == ("card:woori:", None)
    assert got[str(bank)] == ("transfer", None)
    assert got[str(manual)] == ("unknown", None)


async def test_patch_sets_and_null_resets_payment_method(test_db_pool):
    async with await _client() as ac:
        h, email = await _signup(ac)
        tid = await _txn(test_db_pool, email)
        r = await ac.patch(f"/transactions/{tid}/payment-method", headers=h,
                           json={"payment_method": "cash"})
        assert r.status_code == 204, r.text
        assert (await _methods_by_id(ac, h))[str(tid)] == ("cash", "cash")

        r = await ac.patch(f"/transactions/{tid}/payment-method", headers=h,
                           json={"payment_method": None})
        assert r.status_code == 204
        assert (await _methods_by_id(ac, h))[str(tid)] == ("card:woori:6247", None)


async def test_patch_rejects_unknown_value_and_other_users_transaction(test_db_pool):
    async with await _client() as ac:
        h, email = await _signup(ac)
        h_other, _ = await _signup(ac)
        tid = await _txn(test_db_pool, email)
        bad = await ac.patch(f"/transactions/{tid}/payment-method", headers=h,
                             json={"payment_method": "bitcoin"})
        other = await ac.patch(f"/transactions/{tid}/payment-method", headers=h_other,
                               json={"payment_method": "cash"})
    assert bad.status_code == 422
    assert other.status_code == 404
    assert other.json()["detail"] == "NOT_FOUND"


async def test_list_filters_by_payment_method(test_db_pool):
    async with await _client() as ac:
        h, email = await _signup(ac)
        a = await _txn(test_db_pool, email, last4="6247")
        await _txn(test_db_pool, email, last4="5102")
        await _txn(test_db_pool, email, source="hana_bank_xlsx", last4=None)
        r = await ac.get("/transactions", headers=h, params={"payment_method": "card:woori:6247"})
    assert [t["id"] for t in r.json()] == [str(a)]


async def test_manual_entry_stores_chosen_payment_method(test_db_pool):
    async with await _client() as ac:
        h, _ = await _signup(ac)
        body = {"kind": "expense", "txn_date": "2026-03-10", "amount": 5000,
                "merchant": "동네 분식", "category": "food"}
        cash = await ac.post("/transactions", headers=h, json={**body, "payment_method": "cash"})
        unset = await ac.post("/transactions", headers=h, json=body)
        bad = await ac.post("/transactions", headers=h, json={**body, "payment_method": "nope"})
    assert cash.status_code == 201, cash.text
    assert cash.json()["payment_method"] == "cash"
    assert unset.json()["payment_method"] == "unknown"
    assert bad.status_code == 422


async def test_payment_methods_list_counts_and_names(test_db_pool):
    async with await _client() as ac:
        h, email = await _signup(ac)
        await _txn(test_db_pool, email, last4="6247")
        await _txn(test_db_pool, email, last4="6247")
        await _txn(test_db_pool, email, source="hana_bank_xlsx", last4=None)
        put = await ac.put("/transactions/payment-methods/name", headers=h,
                           json={"method": "card:woori:6247", "name": "  생활비 카드  "})
        assert put.status_code == 204, put.text
        rows = (await ac.get("/transactions/payment-methods", headers=h)).json()
        assert rows == [
            {"method": "card:woori:6247", "name": "생활비 카드", "count": 2},
            {"method": "transfer", "name": None, "count": 1},
        ]

        # 빈 이름 = 지우기
        await ac.put("/transactions/payment-methods/name", headers=h,
                     json={"method": "card:woori:6247", "name": ""})
        rows = (await ac.get("/transactions/payment-methods", headers=h)).json()
        assert rows[0] == {"method": "card:woori:6247", "name": None, "count": 2}


async def test_payment_method_names_are_per_user(test_db_pool):
    async with await _client() as ac:
        h_a, email_a = await _signup(ac)
        h_b, email_b = await _signup(ac)
        await _txn(test_db_pool, email_a)
        await _txn(test_db_pool, email_b)
        await ac.put("/transactions/payment-methods/name", headers=h_a,
                     json={"method": "card:woori:6247", "name": "A의 카드"})
        rows_b = (await ac.get("/transactions/payment-methods", headers=h_b)).json()
    assert rows_b == [{"method": "card:woori:6247", "name": None, "count": 1}]


async def test_name_rejects_too_long_and_invalid_method(test_db_pool):
    async with await _client() as ac:
        h, _ = await _signup(ac)
        long_name = await ac.put("/transactions/payment-methods/name", headers=h,
                                 json={"method": "cash", "name": "가" * 31})
        bad_method = await ac.put("/transactions/payment-methods/name", headers=h,
                                  json={"method": "unknown", "name": "x"})
    assert long_name.status_code == 422
    assert bad_method.status_code == 422


async def test_dashboard_by_payment_method_matches_summary(test_db_pool):
    async with await _client() as ac:
        h, email = await _signup(ac)
        await _txn(test_db_pool, email, last4="6247", amount=30000)
        await _txn(test_db_pool, email, last4="6247", amount=25000, category="shopping")
        await _txn(test_db_pool, email, last4="6247", amount=-25000, category="shopping",
                   canceled=True)
        await _txn(test_db_pool, email, last4="5102", amount=12000)
        cash = await _txn(test_db_pool, email, source="manual", last4=None, amount=8000)
        await _txn(test_db_pool, email, source="hana_bank_xlsx", last4=None, amount=500000,
                   category="own_transfer")  # 내 계좌 이체는 지출이 아니다
        await _txn(test_db_pool, email, last4="6247", amount=999, d="2026-04-01")  # 다른 달
        await ac.patch(f"/transactions/{cash}/payment-method", headers=h,
                       json={"payment_method": "cash"})
        await ac.put("/transactions/payment-methods/name", headers=h,
                     json={"method": "card:woori:6247", "name": "생활비 카드"})
        rows = (await ac.get("/dashboard/by-payment-method?month=2026-03", headers=h)).json()
        summary = (await ac.get("/dashboard/summary?month=2026-03", headers=h)).json()
        bad = await ac.get("/dashboard/by-payment-method?month=2026-3", headers=h)

    assert [(r["method"], r["name"], float(r["amount"]), r["count"]) for r in rows] == [
        ("card:woori:6247", "생활비 카드", 30000, 2),
        ("card:woori:5102", None, 12000, 1),
        ("cash", None, 8000, 1),
    ]
    assert sum(float(r["amount"]) for r in rows) == float(summary["total_amount"])
    assert bad.status_code == 400
    assert bad.json()["detail"] == "INVALID_MONTH_FORMAT"
