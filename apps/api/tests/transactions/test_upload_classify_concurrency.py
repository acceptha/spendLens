"""업로드 시 가맹점 분류는 가맹점당 한 번, 동시에 실행된다."""
import asyncio
from io import BytesIO

import openpyxl
from httpx import ASGITransport, AsyncClient

from app.main import app
from app.transactions import routes, service

XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
_HEADERS = [
    "카드번호", "본인가족구분", "승인일자", "승인시각", "가맹점명",
    "승인금액(원)", "일시불할부구분", "할부개월", "승인번호",
    "취소여부", "사용포인트", "결제일",
]


def _workbook(merchants: list[str]) -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "■ 국내이용내역"
    for col, h in enumerate(_HEADERS, start=1):
        ws.cell(row=4, column=col, value=h)
    for i, merchant in enumerate(merchants):
        row = ["1234-5678-9012-3456", "본인", "2026.03.10", "09:00:00", merchant, 1000 + i,
               "일시불", 0, f"A{i:06d}", "-", 0, "2026-04-25"]
        for c, val in enumerate(row, start=1):
            ws.cell(row=5 + i, column=c, value=val)
    out = BytesIO()
    wb.save(out)
    return out.getvalue()


async def test_upload_classifies_each_merchant_once_and_concurrently(monkeypatch):
    calls: list[str] = []
    running = 0
    peak = 0

    async def fake_classify(merchant: str) -> str:
        nonlocal running, peak
        calls.append(merchant)
        running += 1
        peak = max(peak, running)
        await asyncio.sleep(0.02)  # LLM 왕복을 흉내
        running -= 1
        return "shopping"

    monkeypatch.setattr(routes, "classify_category", fake_classify)
    # 12개 가맹점, 각 2행 → 분류는 12번만
    merchants = [f"처음보는가게{i}" for i in range(12)] * 2
    async with AsyncClient(transport=ASGITransport(app=app), base_url="https://test") as ac:
        r = await ac.post("/auth/signup",
                          json={"email": "_conc@example.com", "password": "abcd1234"})
        h = {"Authorization": f"Bearer {r.json()['access_token']}"}
        up = await ac.post("/transactions/upload", headers=h,
                           files={"file": ("s.xlsx", _workbook(merchants), XLSX_MIME)})
        assert up.status_code == 200, up.text
        assert up.json()["uploaded"] == 24
        rows = (await ac.get("/transactions", headers=h)).json()

    assert sorted(calls) == sorted(set(merchants))
    assert 1 < peak <= service._CLASSIFY_CONCURRENCY
    assert {r["category"] for r in rows} == {"shopping"}
