"""업로드 회귀 테스트 — 실제 명세서에서 숫자가 틀리던 두 경로.

1. 삼성카드: 취소 행이 원거래와 같은 승인번호로 내려와 dedup에 걸려 저장되지 않았다.
2. 승인번호 없는 명세서(우리카드·하나은행): 같은 날 같은 가게·같은 금액의 정상 거래
   두 건이 하나로 합쳐졌다.
"""
from datetime import date
from decimal import Decimal
from io import BytesIO

import openpyxl
from httpx import ASGITransport, AsyncClient

from app.main import app
from app.transactions.schemas import TransactionIn
from app.transactions.service import insert_transactions

XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

_HEADERS = [
    "카드번호", "본인가족구분", "승인일자", "승인시각", "가맹점명",
    "승인금액(원)", "일시불할부구분", "할부개월", "승인번호",
    "취소여부", "사용포인트", "결제일",
]


def _samsung_workbook(rows: list[list]) -> bytes:
    """실제 삼성카드 명세서 모양: 4행 헤더, 취소는 원거래 다음의 음수 행(같은 승인번호)."""
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "■ 국내이용내역"
    ws["A1"] = "삼성카드 국내이용내역"
    for col, h in enumerate(_HEADERS, start=1):
        ws.cell(row=4, column=col, value=h)
    for r, row in enumerate(rows, start=5):
        for c, val in enumerate(row, start=1):
            ws.cell(row=r, column=c, value=val)
    out = BytesIO()
    wb.save(out)
    return out.getvalue()


def _row(d, t, merchant, amount, approval, cancel="-"):
    return ["1234-5678-9012-3456", "본인", d, t, merchant, amount, "일시불", 0,
            approval, cancel, 0, "2026-04-25"]


async def _signup(ac) -> dict:
    r = await ac.post("/auth/signup",
                      json={"email": "_upload-cancel@example.com", "password": "abcd1234"})
    token = r.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


async def test_upload_samsung_cancel_pair_is_stored_and_nets_to_zero():
    data = _samsung_workbook([
        _row("2026.03.27", "17:25:34", "환불된가게", 25000, "11112222"),
        _row("2026.03.27", "17:25:34", "환불된가게", -25000, "11112222", "전체취소"),
        _row("2026.03.10", "09:00:00", "스타벅스 강남점", 5400, "33334444"),
    ])
    async with AsyncClient(transport=ASGITransport(app=app), base_url="https://test") as ac:
        h = await _signup(ac)
        files = {"file": ("samsung.xlsx", data, XLSX_MIME)}
        up = await ac.post("/transactions/upload", headers=h, files=files)
        assert up.status_code == 200, up.text
        # 취소 행이 원거래의 "중복"으로 버려지지 않는다
        assert up.json() == {"uploaded": 3, "skipped": 0, "parse_errors": []}

        rows = (await ac.get("/transactions", headers=h)).json()
        canceled = [r for r in rows if r["is_canceled"]]
        assert [float(r["amount"]) for r in canceled] == [-25000]

        summary = (await ac.get("/dashboard/summary?month=2026-03", headers=h)).json()
        assert float(summary["total_amount"]) == 5400
        assert float(summary["income_total"]) == 0

        # 같은 파일을 다시 올려도 늘지 않는다
        again = await ac.post("/transactions/upload", headers=h,
                              files={"file": ("samsung.xlsx", data, XLSX_MIME)})
        assert again.json()["uploaded"] == 0
        assert again.json()["skipped"] == 3


def _coffee() -> TransactionIn:
    return TransactionIn(
        txn_date=date(2026, 4, 1), amount=Decimal("4500"), merchant_raw="동네카페",
        approval_no=None, raw_row={},
    )


async def test_repeated_rows_without_approval_no_are_all_kept(test_db_pool):
    async with test_db_pool.acquire() as conn:
        uid = await conn.fetchval(
            "INSERT INTO users (email, password_hash) VALUES ('_rep@example.com', 'x') "
            "RETURNING id"
        )
        sf = await conn.fetchval(
            "INSERT INTO source_files (user_id, source_type, filename, rows_total, "
            "rows_inserted, rows_skipped) VALUES ($1, 'woori_card_xlsx', 'f', 2, 0, 0) "
            "RETURNING id", uid,
        )
        # 같은 날 같은 가게에서 4,500원을 두 번 — 둘 다 정상 거래다.
        first = await insert_transactions(
            conn, uid, sf, "woori_card_xlsx", [_coffee(), _coffee()]
        )
        assert first == (2, 0)

        # 같은 명세서를 다시 올리면 둘 다 중복으로 건너뛴다.
        second = await insert_transactions(
            conn, uid, sf, "woori_card_xlsx", [_coffee(), _coffee()]
        )
        assert second == (0, 2)
        assert await conn.fetchval(
            "SELECT COUNT(*) FROM transactions WHERE user_id = $1", uid
        ) == 2


async def test_upload_rolls_back_when_insert_fails(test_db_pool, monkeypatch):
    """중간 실패 시 업로드 기록(source_files)만 남는 반쪽 상태가 생기지 않는다."""
    from app.transactions import routes

    async def boom(*args, **kwargs):
        raise RuntimeError("insert failed midway")

    monkeypatch.setattr(routes, "insert_transactions", boom)
    data = _samsung_workbook([_row("2026.03.10", "09:00:00", "스타벅스", 5400, "55556666")])
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="https://test") as ac:
        h = await _signup(ac)
        up = await ac.post("/transactions/upload", headers=h,
                           files={"file": ("samsung.xlsx", data, XLSX_MIME)})
        assert up.status_code == 500
    async with test_db_pool.acquire() as conn:
        assert await conn.fetchval("SELECT COUNT(*) FROM source_files") == 0


async def test_search_treats_like_wildcards_literally(test_db_pool):
    async with AsyncClient(transport=ASGITransport(app=app), base_url="https://test") as ac:
        h = await _signup(ac)
        async with test_db_pool.acquire() as conn:
            uid = await conn.fetchval("SELECT id FROM users WHERE email = $1",
                                      "_upload-cancel@example.com")
            for i, name in enumerate(["50%할인마트", "50프로마트", "a_b상점", "aXb상점"]):
                await conn.execute(
                    "INSERT INTO transactions (user_id, source_type, txn_date, amount, "
                    "merchant_raw, category, dedup_hash, raw_row) "
                    "VALUES ($1,'test','2026-04-01',1000,$2,'shopping',$3,'{}'::jsonb)",
                    uid, name, f"like-{i}",
                )
        pct = (await ac.get("/transactions", headers=h, params={"search": "50%"})).json()
        under = (await ac.get("/transactions", headers=h, params={"search": "a_b"})).json()
    assert [r["merchant_raw"] for r in pct] == ["50%할인마트"]
    assert [r["merchant_raw"] for r in under] == ["a_b상점"]


def test_detect_rejects_zip_bomb(monkeypatch):
    import pytest

    from app import parsers

    monkeypatch.setattr(parsers, "_MAX_UNCOMPRESSED_BYTES", 1000)
    data = _samsung_workbook([_row("2026.03.10", "09:00:00", "스타벅스", 5400, "1")])
    with pytest.raises(parsers.ParseError) as exc:
        parsers.detect(data)
    assert exc.value.code == "FILE_TOO_LARGE"


async def test_upload_woori_usage_history_nets_cancels_and_dedups_on_reupload():
    """우리카드 이용내역: 취소가 같은 행의 취소금액 칸으로 온다 → 원거래(+)·취소(−) 한 쌍."""
    from pathlib import Path

    data = (
        Path(__file__).resolve().parents[1] / "fixtures" / "woori-card-usage-fixture.xlsx"
    ).read_bytes()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="https://test") as ac:
        h = await _signup(ac)
        files = {"file": ("woori.xlsx", data, XLSX_MIME)}
        up = await ac.post("/transactions/upload", headers=h, files=files)
        assert up.status_code == 200, up.text
        # 구매 7건 + 취소 행 2건(전액 1, 부분 1)
        assert up.json() == {"uploaded": 9, "skipped": 0, "parse_errors": []}

        rows = (await ac.get("/transactions", headers=h)).json()
        assert {r["source_type"] for r in rows} == {"woori_card_usage_xlsx"}
        assert sorted(float(r["amount"]) for r in rows if r["is_canceled"]) == [-15100, -13000]

        # 3월: 1,200 + 5,400 + (15,100 − 15,100) + (103,200 − 13,000) + 60,000
        summary = (await ac.get("/dashboard/summary?month=2026-03", headers=h)).json()
        assert float(summary["total_amount"]) == 156800
        assert float(summary["income_total"]) == 0

        again = await ac.post("/transactions/upload", headers=h,
                              files={"file": ("woori.xlsx", data, XLSX_MIME)})
        assert again.json()["uploaded"] == 0
        assert again.json()["skipped"] == 9
