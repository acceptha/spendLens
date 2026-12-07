import datetime
from uuid import uuid4

import httpx
from httpx import ASGITransport

from app.categories import service
from app.main import app


async def _client():
    return httpx.AsyncClient(
        transport=ASGITransport(app=app, raise_app_exceptions=False),
        base_url="http://test",
    )


async def _signup(ac):
    email = f"_cat-{uuid4()}@example.com"
    r = await ac.post("/auth/signup", json={"email": email, "password": "abcd1234"})
    return {"Authorization": f"Bearer {r.json()['access_token']}"}, email


async def _txn(pool, email, *, d="2026-03-05", amount=10000, merchant="펫샵", category="shopping"):
    async with pool.acquire() as conn:
        u = await conn.fetchrow("SELECT id FROM users WHERE email=$1", email)
        return str(await conn.fetchval(
            "INSERT INTO transactions (user_id, source_type, txn_date, amount, merchant_raw, "
            "merchant_normalized, category, dedup_hash, raw_row) "
            "VALUES ($1,'test',$2,$3,$4,$4,$5,$6,'{}'::jsonb) RETURNING id",
            u["id"], datetime.date.fromisoformat(d), amount, merchant, category, str(uuid4())))


async def _add(ac, h, name="반려동물"):
    r = await ac.post("/categories", headers=h, json={"name": name})
    assert r.status_code == 201, r.text
    return r.json()["key"]


# --- 추가·목록·이름 변경 ---

async def test_create_and_list_categories(test_db_pool):
    async with await _client() as ac:
        h, _ = await _signup(ac)
        r = await ac.post("/categories", headers=h, json={"name": "  반려동물  "})
        key = r.json()["key"]
        await _add(ac, h, "육아")
        listed = (await ac.get("/categories", headers=h)).json()
    assert r.status_code == 201
    assert r.json()["name"] == "반려동물"  # 앞뒤 공백 제거
    assert service.is_custom_key(key)
    assert [c["name"] for c in listed] == ["반려동물", "육아"]


async def test_categories_are_per_user(test_db_pool):
    async with await _client() as ac:
        h, _ = await _signup(ac)
        other, _ = await _signup(ac)
        key = await _add(ac, h)
        other_list = (await ac.get("/categories", headers=other)).json()
        same_name = await ac.post("/categories", headers=other, json={"name": "반려동물"})
        rename = await ac.patch(f"/categories/{key}", headers=other, json={"name": "x"})
        delete = await ac.delete(f"/categories/{key}", headers=other)
    assert other_list == []
    assert same_name.status_code == 201  # 다른 사용자는 같은 이름을 쓸 수 있다
    assert rename.status_code == 404
    assert delete.status_code == 404


async def test_create_rejects_duplicate_and_builtin_names(test_db_pool):
    async with await _client() as ac:
        h, _ = await _signup(ac)
        await _add(ac, h, "Pet")
        dup = await ac.post("/categories", headers=h, json={"name": "pet"})  # 대소문자 무시
        builtin = await ac.post("/categories", headers=h, json={"name": "간식"})
    assert dup.status_code == 409
    assert dup.json()["detail"] == "DUPLICATE_CATEGORY_NAME"
    assert builtin.status_code == 409


async def test_create_validates_name(test_db_pool):
    async with await _client() as ac:
        h, _ = await _signup(ac)
        empty = await ac.post("/categories", headers=h, json={"name": "   "})
        long = await ac.post(
            "/categories", headers=h, json={"name": "가" * (service.NAME_MAX_LENGTH + 1)})
        ok = await ac.post(
            "/categories", headers=h, json={"name": "가" * service.NAME_MAX_LENGTH})
    assert empty.status_code == 422
    assert long.status_code == 422
    assert ok.status_code == 201


async def test_create_stops_at_limit(test_db_pool, monkeypatch):
    monkeypatch.setattr(service, "MAX_PER_USER", 2)
    async with await _client() as ac:
        h, _ = await _signup(ac)
        await _add(ac, h, "a")
        await _add(ac, h, "b")
        r = await ac.post("/categories", headers=h, json={"name": "c"})
    assert r.status_code == 400
    assert r.json()["detail"] == {"error": "CATEGORY_LIMIT_REACHED", "limit": 2}


async def test_rename_category(test_db_pool):
    async with await _client() as ac:
        h, _ = await _signup(ac)
        key = await _add(ac, h, "반려동물")
        await _add(ac, h, "육아")
        ok = await ac.patch(f"/categories/{key}", headers=h, json={"name": "강아지"})
        same = await ac.patch(f"/categories/{key}", headers=h, json={"name": "강아지"})
        dup = await ac.patch(f"/categories/{key}", headers=h, json={"name": "육아"})
        builtin = await ac.patch(f"/categories/{key}", headers=h, json={"name": "쇼핑"})
        missing = await ac.patch(
            "/categories/custom:000000000000", headers=h, json={"name": "x"})
        listed = (await ac.get("/categories", headers=h)).json()
    assert ok.json() == {"key": key, "name": "강아지", "cost_type": "variable", "count": 0}
    assert same.status_code == 200  # 자기 이름 그대로는 중복이 아니다
    assert dup.status_code == 409
    assert builtin.status_code == 409
    assert missing.status_code == 404
    assert [c["name"] for c in listed] == ["강아지", "육아"]


async def test_categories_require_auth(test_db_pool):
    async with await _client() as ac:
        assert (await ac.get("/categories")).status_code == 401
        assert (await ac.post("/categories", json={"name": "x"})).status_code == 401


# --- 거래에 지정 ---

async def test_assign_custom_category_to_transaction(test_db_pool):
    async with await _client() as ac:
        h, email = await _signup(ac)
        key = await _add(ac, h)
        txn = await _txn(test_db_pool, email)
        r = await ac.patch(f"/transactions/{txn}", headers=h, json={"category": key})
        rows = (await ac.get(f"/transactions?category={key}", headers=h)).json()
        cats = (await ac.get("/dashboard/by-category?month=2026-03", headers=h)).json()
        summary = (await ac.get("/dashboard/summary?month=2026-03", headers=h)).json()
        trend = (await ac.get("/dashboard/category-trend", headers=h)).json()
        cost = (await ac.get("/dashboard/by-cost-type?month=2026-03", headers=h)).json()
    assert r.status_code == 200, r.text
    assert [(t["id"], t["effective_category"]) for t in rows] == [(txn, key)]
    assert [(c["category"], float(c["amount"])) for c in cats] == [(key, 10000)]
    assert float(summary["total_amount"]) == 10000  # 지출에 포함
    assert [c["category"] for c in trend["categories"]] == [key]
    # 추가 카테고리 기본값은 변동비
    assert [(b["cost_type"], float(b["amount"])) for b in cost] == [
        ("fixed", 0), ("variable", 10000)]


async def test_assign_rejects_unknown_or_foreign_custom_category(test_db_pool):
    async with await _client() as ac:
        h, email = await _signup(ac)
        other, _ = await _signup(ac)
        foreign = await _add(ac, other)
        txn = await _txn(test_db_pool, email)
        r1 = await ac.patch(f"/transactions/{txn}", headers=h, json={"category": foreign})
        r2 = await ac.patch(
            f"/transactions/{txn}", headers=h, json={"category": "custom:000000000000"})
        r3 = await ac.patch(f"/transactions/{txn}", headers=h, json={"category": "custom:zz"})
    assert r1.status_code == 400 and r1.json()["detail"] == "INVALID_CATEGORY"
    assert r2.status_code == 400
    assert r3.status_code == 422  # 키 모양이 아님


async def test_manual_entry_with_custom_category(test_db_pool):
    async with await _client() as ac:
        h, _ = await _signup(ac)
        other, _ = await _signup(ac)
        key = await _add(ac, h)
        foreign = await _add(ac, other)
        body = {"kind": "expense", "txn_date": "2026-03-05", "amount": 5000, "merchant": "사료"}
        ok = await ac.post("/transactions", headers=h, json={**body, "category": key})
        bad = await ac.post("/transactions", headers=h, json={**body, "category": foreign})
    assert ok.status_code == 201, ok.text
    assert ok.json()["effective_category"] == key
    assert bad.status_code == 400 and bad.json()["detail"] == "INVALID_CATEGORY"


async def test_apply_custom_category_to_same_merchant(test_db_pool):
    async with await _client() as ac:
        h, email = await _signup(ac)
        key = await _add(ac, h)
        first = await _txn(test_db_pool, email, d="2026-03-05")
        await _txn(test_db_pool, email, d="2026-03-06")
        await _txn(test_db_pool, email, d="2026-03-07")
        patched = await ac.patch(f"/transactions/{first}", headers=h, json={"category": key})
        applied = await ac.post(f"/transactions/{first}/apply-to-merchant", headers=h)
        rows = (await ac.get(f"/transactions?category={key}", headers=h)).json()
    assert patched.json()["same_merchant_pending"] == 2
    assert applied.json() == {"updated": 2}
    assert len(rows) == 3


# --- 예산 ---

async def test_budget_on_custom_category(test_db_pool, monkeypatch):
    from app.budgets import service as budgets
    monkeypatch.setattr(budgets, "today_kst", lambda: datetime.date(2026, 3, 31))
    async with await _client() as ac:
        h, email = await _signup(ac)
        other, _ = await _signup(ac)
        key = await _add(ac, h)
        foreign = await _add(ac, other)
        txn = await _txn(test_db_pool, email, amount=30000)
        await ac.patch(f"/transactions/{txn}", headers=h, json={"category": key})
        ok = await ac.put("/budgets", headers=h, json={"category": key, "amount": 100000})
        bad = await ac.put("/budgets", headers=h, json={"category": foreign, "amount": 1})
        status = (await ac.get("/budgets/status?month=2026-03", headers=h)).json()
    assert ok.status_code == 204, ok.text
    assert bad.status_code == 400
    assert [(i["category"], float(i["budget"]), float(i["spent"])) for i in status["items"]] == [
        (key, 100000, 30000)]


# --- 삭제 ---

async def test_delete_reverts_transactions_and_removes_budget(test_db_pool, monkeypatch):
    from app.budgets import service as budgets
    monkeypatch.setattr(budgets, "today_kst", lambda: datetime.date(2026, 3, 31))
    async with await _client() as ac:
        h, email = await _signup(ac)
        key = await _add(ac, h)
        keep = await _add(ac, h, "육아")
        overridden = await _txn(test_db_pool, email, category="shopping")
        await ac.patch(f"/transactions/{overridden}", headers=h, json={"category": key})
        manual = (await ac.post("/transactions", headers=h, json={
            "kind": "expense", "txn_date": "2026-03-06", "amount": 5000, "merchant": "사료",
            "category": key})).json()["id"]
        kept = await _txn(test_db_pool, email, d="2026-03-07", merchant="키즈카페")
        await ac.patch(f"/transactions/{kept}", headers=h, json={"category": keep})
        await ac.put("/budgets", headers=h, json={"category": key, "amount": 100000})
        await ac.put("/budgets", headers=h, json={"category": keep, "amount": 50000})

        r = await ac.delete(f"/categories/{key}", headers=h)
        again = await ac.delete(f"/categories/{key}", headers=h)
        rows = {t["id"]: t for t in (await ac.get("/transactions", headers=h)).json()}
        listed = (await ac.get("/categories", headers=h)).json()
        status = (await ac.get("/budgets/status?month=2026-03", headers=h)).json()
        reuse = await ac.patch(f"/transactions/{kept}", headers=h, json={"category": key})
    assert r.status_code == 204
    assert again.status_code == 404
    # 고쳐서 붙인 거래는 자동 분류값으로, 직접 입력하며 고른 거래는 미분류로.
    assert rows[overridden]["effective_category"] == "shopping"
    assert rows[overridden]["user_category_override"] is None
    assert rows[manual]["effective_category"] == "unknown"
    assert rows[kept]["effective_category"] == keep  # 다른 추가 카테고리는 그대로
    assert [c["key"] for c in listed] == [keep]
    assert [i["category"] for i in status["items"]] == [keep]
    assert reuse.status_code == 400  # 지운 카테고리는 다시 지정할 수 없다


async def test_delete_does_not_touch_other_users(test_db_pool):
    async with await _client() as ac:
        h, _ = await _signup(ac)
        other, other_email = await _signup(ac)
        key = await _add(ac, h)
        other_key = await _add(ac, other)
        txn = await _txn(test_db_pool, other_email)
        await ac.patch(f"/transactions/{txn}", headers=other, json={"category": other_key})
        await ac.delete(f"/categories/{key}", headers=h)
        rows = (await ac.get("/transactions", headers=other)).json()
    assert rows[0]["effective_category"] == other_key


# --- 인사이트 ---

async def test_insight_uses_custom_category_name(test_db_pool):
    async with await _client() as ac:
        h, email = await _signup(ac)
        key = await _add(ac, h)
        txn = await _txn(test_db_pool, email, amount=90000)
        await ac.patch(f"/transactions/{txn}", headers=h, json={"category": key})
        r = await ac.post("/insights/generate", headers=h, json={"month": "2026-03"})
    assert r.status_code == 200, r.text
    titles = [x["title"] for x in r.json()["highlights"]]
    assert "반려동물 최다 지출" in titles
    assert not any("custom:" in t for t in titles)


# --- 고정비/변동비 ---

async def test_custom_category_cost_type_defaults_to_variable_and_can_be_set(test_db_pool):
    async with await _client() as ac:
        h, _ = await _signup(ac)
        default = await ac.post("/categories", headers=h, json={"name": "반려동물"})
        fixed = await ac.post(
            "/categories", headers=h, json={"name": "헬스장", "cost_type": "fixed"})
        bad = await ac.post("/categories", headers=h, json={"name": "x", "cost_type": "essential"})
        listed = (await ac.get("/categories", headers=h)).json()
    assert default.json()["cost_type"] == "variable"
    assert fixed.status_code == 201 and fixed.json()["cost_type"] == "fixed"
    assert bad.status_code == 422
    assert [(c["name"], c["cost_type"]) for c in listed] == [
        ("반려동물", "variable"), ("헬스장", "fixed")]


async def test_patch_category_changes_only_what_is_sent(test_db_pool):
    async with await _client() as ac:
        h, _ = await _signup(ac)
        key = await _add(ac, h)
        name = (await ac.get("/categories", headers=h)).json()[0]["name"]
        to_fixed = await ac.patch(f"/categories/{key}", headers=h, json={"cost_type": "fixed"})
        renamed = await ac.patch(f"/categories/{key}", headers=h, json={"name": "새 이름"})
        empty = await ac.patch(f"/categories/{key}", headers=h, json={})
    assert to_fixed.json() == {"key": key, "name": name, "cost_type": "fixed", "count": 0}
    assert renamed.json() == {"key": key, "name": "새 이름", "cost_type": "fixed", "count": 0}
    assert empty.status_code == 422


async def test_fixed_custom_category_counts_as_fixed_cost(test_db_pool):
    async with await _client() as ac:
        h, email = await _signup(ac)
        key = await _add(ac, h)
        txn = await _txn(test_db_pool, email)
        await ac.patch(f"/transactions/{txn}", headers=h, json={"category": key})
        await ac.patch(f"/categories/{key}", headers=h, json={"cost_type": "fixed"})
        cost = (await ac.get("/dashboard/by-cost-type?month=2026-03", headers=h)).json()
    assert [(b["cost_type"], float(b["amount"]), [c["category"] for c in b["categories"]])
            for b in cost] == [("fixed", 10000, [key]), ("variable", 0, [])]



# --- 거래 수 ---

async def test_list_categories_includes_usage_count(test_db_pool):
    async with await _client() as ac:
        h, email = await _signup(ac)
        key = await _add(ac, h)
        tid = await _txn(test_db_pool, email)
        await _txn(test_db_pool, email, merchant="다른곳")
        await ac.patch(f"/transactions/{tid}", headers=h, json={"category": key})
        listed = (await ac.get("/categories", headers=h)).json()
    assert listed[0]["count"] == 1


# --- 기본 카테고리 삭제·되살리기 ---

async def _builtin(ac, h):
    return {c["key"]: c for c in (await ac.get("/categories/builtin", headers=h)).json()}


async def test_builtin_list_shows_counts_and_deletable(test_db_pool):
    async with await _client() as ac:
        h, email = await _signup(ac)
        await _txn(test_db_pool, email, category="snack")
        builtin = await _builtin(ac, h)
    assert len(builtin) == 20
    assert builtin["snack"] == {"key": "snack", "hidden": False, "deletable": True, "count": 1}
    assert [k for k, c in builtin.items() if not c["deletable"]] == [
        k for k in builtin if k in service.UNDELETABLE_BUILTINS]
    assert len(service.UNDELETABLE_BUILTINS) == 4


async def test_delete_builtin_moves_its_transactions_to_unknown(test_db_pool):
    async with await _client() as ac:
        h, email = await _signup(ac)
        auto = await _txn(test_db_pool, email, category="snack")
        chosen = await _txn(test_db_pool, email, merchant="빵집", category="food")
        await ac.patch(f"/transactions/{chosen}", headers=h, json={"category": "snack"})
        await ac.put("/budgets", headers=h, json={"category": "snack", "amount": 50000})
        r = await ac.delete("/categories/snack", headers=h)
        again = await ac.delete("/categories/snack", headers=h)
        builtin = await _builtin(ac, h)
    assert r.status_code == 204
    assert again.status_code == 204  # 이미 삭제한 카테고리 — 그대로
    assert builtin["snack"]["hidden"] is True
    assert builtin["snack"]["count"] == 0
    async with test_db_pool.acquire() as conn:
        cats = {str(r["id"]): r["effective_category"] for r in await conn.fetch(
            "SELECT id, effective_category FROM transactions")}
        budgets = await conn.fetchval("SELECT count(*) FROM budgets")
    assert cats[auto] == "unknown"   # 자동 분류값이 삭제한 카테고리 → 미분류
    assert cats[chosen] == "food"    # 직접 지정한 거래 → 자동 분류값으로
    assert budgets == 0


async def test_delete_builtin_is_per_user(test_db_pool):
    async with await _client() as ac:
        h, _ = await _signup(ac)
        other, _ = await _signup(ac)
        await ac.delete("/categories/snack", headers=h)
        builtin = await _builtin(ac, other)
    assert builtin["snack"]["hidden"] is False


async def test_delete_builtin_rejects_protected_categories(test_db_pool):
    async with await _client() as ac:
        h, _ = await _signup(ac)
        codes = [
            (await ac.delete(f"/categories/{k}", headers=h)).status_code
            for k in ("unknown", "received", "card_payment", "own_transfer")
        ]
        r = await ac.delete("/categories/unknown", headers=h)
    assert codes == [400, 400, 400, 400]
    assert r.json()["detail"] == "CATEGORY_NOT_DELETABLE"


async def test_deleted_builtin_cannot_be_assigned_or_budgeted(test_db_pool):
    async with await _client() as ac:
        h, email = await _signup(ac)
        tid = await _txn(test_db_pool, email)
        await ac.delete("/categories/snack", headers=h)
        patch = await ac.patch(f"/transactions/{tid}", headers=h, json={"category": "snack"})
        manual = await ac.post("/transactions", headers=h, json={
            "txn_date": "2026-03-05", "amount": 3000, "merchant": "과자",
            "kind": "expense", "category": "snack"})
        budget = await ac.put("/budgets", headers=h, json={"category": "snack", "amount": 1000})
        total = await ac.put("/budgets", headers=h, json={"category": "_total", "amount": 1000})
    assert patch.status_code == 400
    assert manual.status_code == 400
    assert budget.status_code == 400
    assert total.status_code == 204


async def test_auto_classification_into_deleted_builtin_becomes_unknown(test_db_pool):
    async with await _client() as ac:
        h, _ = await _signup(ac)
        body = {"txn_date": "2026-03-05", "amount": 4500, "merchant": "스타벅스 강남점",
                "kind": "expense"}
        before = await ac.post("/transactions", headers=h, json=body)
        await ac.delete("/categories/snack", headers=h)
        after = await ac.post("/transactions", headers=h, json={**body, "amount": 5000})
    assert before.json()["category"] == "snack"
    assert after.json()["category"] == "unknown"


async def test_restore_builtin(test_db_pool):
    async with await _client() as ac:
        h, email = await _signup(ac)
        tid = await _txn(test_db_pool, email, category="snack")
        await ac.delete("/categories/snack", headers=h)
        r = await ac.post("/categories/snack/restore", headers=h)
        again = await ac.post("/categories/snack/restore", headers=h)
        builtin = await _builtin(ac, h)
        patch = await ac.patch(f"/transactions/{tid}", headers=h, json={"category": "snack"})
    assert r.status_code == 204
    assert again.status_code == 404  # 삭제한 적 없는 카테고리
    assert builtin["snack"]["hidden"] is False
    assert builtin["snack"]["count"] == 0  # 미분류로 바뀐 거래는 돌아오지 않는다
    assert patch.status_code == 200


async def test_deleted_income_category_falls_back_to_received(test_db_pool):
    async with await _client() as ac:
        h, email = await _signup(ac)
        tid = await _txn(test_db_pool, email, amount=-3000000, merchant="월급", category="salary")
        r = await ac.delete("/categories/salary", headers=h)
        manual = await ac.post("/transactions", headers=h, json={
            "txn_date": "2026-03-05", "amount": 100, "merchant": "3월 급여", "kind": "income"})
    assert r.status_code == 204
    async with test_db_pool.acquire() as conn:
        cat = await conn.fetchval(
            "SELECT effective_category FROM transactions WHERE id = $1::uuid", tid)
    assert cat == "received"                      # 수입 카테고리는 미분류가 아니라 받은 돈으로
    assert manual.json()["category"] == "received"
