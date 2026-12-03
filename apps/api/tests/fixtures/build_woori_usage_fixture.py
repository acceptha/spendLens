"""Build the Woori card usage-history ("이용내역 조회") fixtures. Run once.

Usage:
    cd apps/api && uv run python tests/fixtures/build_woori_usage_fixture.py

실제 파일 레이아웃(국내/해외)을 그대로 따르되 가맹점·승인번호는 가짜다.
"""
from pathlib import Path

import openpyxl

HERE = Path(__file__).parent

_DOMESTIC_HEADER = [
    "이용일", "승인번호", "이용카드", "이용가맹점(은행)명", "사업자번호", "이용구분",
    "할부\n개월", "이용금액(원)", "취소금액(원)", "결제예정일",
]


def _write(ws, rows: list[list]) -> None:
    for row in rows:
        ws.append(row)


def build_domestic() -> Path:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "sheet 1"
    _write(ws, [
        [" ▶ 국내 이용내역", None, "(2026.01.01 ~ 2026.03.31)"],
        _DOMESTIC_HEADER,
        ["03.31 20:46:02", "66410001", "6247", "지에스25 테스트점", "1010000001", "체크계좌",
         None, "1,200", "0", "2026.04.15"],
        ["03.30 18:11:33", "83320002", "6247", "스타벅스 강남점", "1010000002", "일시불",
         None, "5,400", "0", "2026.04.15"],
        # 전액 취소 — 매입 전 취소라 결제예정일 자리에 "미접수/취소"
        ["03.29 17:45:41", "50400003", "6247", "홈플러스", "1010000003", "일시불",
         None, "15,100", "15,100", "미접수/취소"],
        # 부분 취소
        ["03.23 21:46:57", "35690004", "5102", "한국철도공사", "1010000004", "체크계좌",
         None, "103,200", "13,000", "2026.04.15"],
        ["03.20 12:00:00", "70000005", "6247", "이마트 성수점", "1010000005", "할부",
         "3", "60,000", "0", "2026.04.15"],
        # 실제 파일은 30행마다 빈 줄 2개 + 머리글이 다시 나온다
        [],
        [],
        _DOMESTIC_HEADER,
        ["02.10 09:32:31", "80880006", "6247", "교통-버스 9건", "1010000006", "일시불",
         None, "6,700", "0", "2026.03.15"],
        ["01.01 09:32:31", "80880007", "5717", "넷플릭스", "1010000007", "일시불",
         None, "13,500", "0", "2026.01.15"],
    ])
    out = HERE / "woori-card-usage-fixture.xlsx"
    wb.save(out)
    return out


def build_overseas() -> Path:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "sheet 1"
    _write(ws, [
        [" ▶해외 승인내용", None, None, "(2026.01.01 ~ 2026.03.31)"],
        [None, "이용일", "이용카드\n승인번호", "이용가맹점", "이용구분", "이용금액(원)",
         "현지\n통화금액", "결제금액", None, "취소금액", "매입일", "결제예정일"],
        [None, None, None, None, "할부기간", "적용환율", "미국달러\n환산액",
         "해외서비스\n수수료(원)", "해외단기카드\n대출수수료(원)", None, None, None],
        # 한 거래가 두 줄: 윗줄 = 날짜·카드·가맹점·금액, 아랫줄 = 시각·승인번호·환율·수수료
        [None, "02.15", "5102", "TEST HOTEL AMSTERDAM     NLD", "체크계좌", "212,881",
         "KRW207,363", "212,881", None, "0", "2026.02.19", "2026.03.15"],
        [None, "23:42:12", "215071", None, None, "00001456.9", "USD 145.62", "728",
         None, None, None, None],
        [None, "01.20", "6247", "TEST STORE TOKYO          JPN", "일시불", "30,000",
         "JPY 3,200", "30,000", None, "30,000", "2026.01.23", "2026.02.15"],
        [None, "10:05:00", "215072", None, None, "00000009.3", "USD 21.50", "105",
         None, None, None, None],
    ])
    out = HERE / "woori-card-usage-overseas-fixture.xlsx"
    wb.save(out)
    return out


if __name__ == "__main__":
    for path in (build_domestic(), build_overseas()):
        print(f"wrote {path}")
