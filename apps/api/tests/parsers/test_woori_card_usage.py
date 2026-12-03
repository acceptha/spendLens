"""우리카드 "이용내역 조회"(승인 내역) 엑셀 — 국내/해외."""
from datetime import date, time
from decimal import Decimal
from io import BytesIO
from pathlib import Path

import openpyxl
import pytest

from app.parsers import ParseError
from app.parsers.woori_card import detect as detect_statement
from app.parsers.woori_card_usage import _resolve_date, detect, parse_workbook

FIXTURES = Path(__file__).parent.parent / "fixtures"
DOMESTIC = FIXTURES / "woori-card-usage-fixture.xlsx"
OVERSEAS = FIXTURES / "woori-card-usage-overseas-fixture.xlsx"


def _detect(path: Path, fn=detect) -> bool:
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        return fn(wb)
    finally:
        wb.close()


@pytest.mark.parametrize("path", [DOMESTIC, OVERSEAS])
def test_detect_usage_workbook(path):
    assert _detect(path) is True


def test_detect_rejects_statement_workbook():
    """이용대금명세서는 기존 파서 몫 — 서로 가로채면 안 된다."""
    assert _detect(FIXTURES / "woori-card-fixture.xlsx") is False
    assert _detect(DOMESTIC, detect_statement) is False


def test_parse_domestic_skips_repeated_headers_and_blank_rows():
    result = parse_workbook(DOMESTIC.read_bytes())
    assert result.parse_errors == []
    purchases = [t for t in result.transactions if not t.is_canceled]
    assert len(purchases) == 7
    assert not any("이용가맹점" in t.merchant_raw for t in result.transactions)


def test_parse_domestic_row_fields():
    result = parse_workbook(DOMESTIC.read_bytes())
    t = next(t for t in result.transactions if t.merchant_raw == "스타벅스 강남점")
    assert t.txn_date == date(2026, 3, 30)
    assert t.txn_time == time(18, 11, 33)
    assert t.amount == Decimal("5400")
    assert t.approval_no == "83320002"
    assert t.card_last4 == "6247"
    assert t.is_canceled is False


def test_parse_domestic_year_comes_from_title_period():
    result = parse_workbook(DOMESTIC.read_bytes())
    assert {t.txn_date.year for t in result.transactions} == {2026}


def test_parse_domestic_full_cancel_emits_offsetting_row():
    result = parse_workbook(DOMESTIC.read_bytes())
    rows = [t for t in result.transactions if t.approval_no == "50400003"]
    assert sorted(t.amount for t in rows) == [Decimal("-15100"), Decimal("15100")]
    cancel = next(t for t in rows if t.is_canceled)
    assert cancel.amount < 0
    assert cancel.merchant_raw == "홈플러스"


def test_parse_domestic_partial_cancel_keeps_net_amount():
    result = parse_workbook(DOMESTIC.read_bytes())
    rows = [t for t in result.transactions if t.approval_no == "35690004"]
    assert sum(t.amount for t in rows) == Decimal("90200")
    assert [t.amount for t in rows if t.is_canceled] == [Decimal("-13000")]


def test_parse_domestic_installment_months():
    result = parse_workbook(DOMESTIC.read_bytes())
    t = next(t for t in result.transactions if t.merchant_raw == "이마트 성수점")
    assert t.installment_months == 3


def test_parse_overseas_merges_two_line_records():
    result = parse_workbook(OVERSEAS.read_bytes())
    assert result.parse_errors == []
    purchases = [t for t in result.transactions if not t.is_canceled]
    assert len(purchases) == 2
    t = next(t for t in purchases if "AMSTERDAM" in t.merchant_raw)
    assert t.txn_date == date(2026, 2, 15)
    assert t.txn_time == time(23, 42, 12)
    assert t.amount == Decimal("212881")
    assert t.approval_no == "215071"
    assert t.card_last4 == "5102"
    # 가맹점명 뒤의 정렬용 공백은 하나로 줄인다
    assert t.merchant_raw == "TEST HOTEL AMSTERDAM NLD"
    assert t.raw_row["해외서비스수수료(원)"] == "728"


def test_parse_overseas_cancel():
    result = parse_workbook(OVERSEAS.read_bytes())
    rows = [t for t in result.transactions if t.approval_no == "215072"]
    assert sorted(t.amount for t in rows) == [Decimal("-30000"), Decimal("30000")]


def test_parse_empty_usage_sheet_raises():
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append([" ▶ 국내 이용내역", None, "(2026.01.01 ~ 2026.03.31)"])
    ws.append(["이용일", "승인번호", "이용카드", "이용가맹점(은행)명", "이용금액(원)"])
    buf = BytesIO()
    wb.save(buf)
    with pytest.raises(ParseError) as exc:
        parse_workbook(buf.getvalue())
    assert exc.value.code == "EMPTY_SHEET"


def test_resolve_date_picks_year_inside_period_across_new_year():
    period = (date(2025, 12, 1), date(2026, 2, 28))
    assert _resolve_date(12, 31, period, 2026) == date(2025, 12, 31)
    assert _resolve_date(1, 2, period, 2026) == date(2026, 1, 2)


def test_resolve_date_without_period_uses_fallback_year():
    assert _resolve_date(3, 5, None, 2024) == date(2024, 3, 5)
