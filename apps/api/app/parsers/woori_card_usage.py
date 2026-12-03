"""우리카드 "이용내역 조회"(승인 내역) 엑셀 파서 — 이용대금명세서(woori_card.py)와 다른 양식.

국내 (제목 "▶ 국내 이용내역 (YYYY.MM.DD ~ YYYY.MM.DD)")
  이용일 "MM.DD HH:MM:SS" | 승인번호 | 이용카드 | 이용가맹점(은행)명 | 사업자번호 | 이용구분
  | 할부개월 | 이용금액(원) | 취소금액(원) | 결제예정일
  30행마다 빈 줄 2개 + 머리글이 다시 나온다.

해외 (제목 "▶해외 승인내용 (...)") — 한 거래가 두 줄
  윗줄:   이용일 "MM.DD" | 이용카드 | 이용가맹점 | 이용구분 | 이용금액(원) | … | 취소금액 | …
  아랫줄: 시각 "HH:MM:SS" | 승인번호 | … | 적용환율 | 미국달러환산액 | 해외서비스수수료(원)

- 연도는 제목의 조회 기간에서 가져온다(일자에는 연도가 없다).
- 취소는 별도 행이 아니라 같은 행의 취소금액 칸으로 온다 → 원거래(+)와 취소 행(−,
  is_canceled)으로 나눠 내보낸다. 삼성카드의 "같은 승인번호 취소 행"과 같은 모양이라
  dedup·집계가 그대로 동작하고 부분 취소도 맞게 상계된다.
"""
import io
import re
from datetime import date as _date
from datetime import time
from decimal import Decimal
from typing import Any

import openpyxl

from app.parsers import ParseError
from app.parsers.samsung_card import ParseResult
from app.parsers.woori_card import _infer_year, _norm_header, _to_decimal, _to_int

_H_DATE = "이용일"
_H_AMOUNT = "이용금액(원)"
_H_APPROVAL = "승인번호"
_H_CARD = "이용카드"
_H_CARD_AND_APPROVAL = "이용카드승인번호"  # 해외: 윗줄=카드, 아랫줄=승인번호
_H_MERCHANTS = ("이용가맹점(은행)명", "이용가맹점")
_H_CANCELS = ("취소금액(원)", "취소금액")
_H_INSTALLMENT = "할부개월"

_HEADER_SCAN_ROWS = 5
_DATE_RE = re.compile(r"^(\d{1,2})\.(\d{1,2})(?:\s+(\d{1,2}):(\d{2}):(\d{2}))?$")
_TIME_RE = re.compile(r"^(\d{1,2}):(\d{2}):(\d{2})$")
_PERIOD_RE = re.compile(r"(\d{4})\.(\d{1,2})\.(\d{1,2})\s*~\s*(\d{4})\.(\d{1,2})\.(\d{1,2})")

Period = tuple[_date, _date]


def _header_map(row: tuple) -> dict[str, int]:
    """{공백 제거한 머리글: 0-based 열 인덱스}. 이 양식의 머리글 행이 아니면 빈 dict."""
    col_map = {_norm_header(c): i for i, c in enumerate(row) if _norm_header(c)}
    has_approval = _H_APPROVAL in col_map or _H_CARD_AND_APPROVAL in col_map
    if _H_DATE in col_map and _H_AMOUNT in col_map and has_approval:
        return col_map
    return {}


def detect(wb: openpyxl.Workbook) -> bool:
    for name in wb.sheetnames:
        rows = wb[name].iter_rows(min_row=1, max_row=_HEADER_SCAN_ROWS, values_only=True)
        if any(_header_map(row) for row in rows):
            return True
    return False


def _find_period(rows: list[tuple]) -> Period | None:
    for row in rows:
        for cell in row:
            m = _PERIOD_RE.search(str(cell)) if cell is not None else None
            if m:
                y1, m1, d1, y2, m2, d2 = map(int, m.groups())
                try:
                    return _date(y1, m1, d1), _date(y2, m2, d2)
                except ValueError:
                    return None
    return None


def _resolve_date(month: int, day: int, period: Period | None, fallback_year: int) -> _date:
    """MM.DD에 연도를 붙인다. 조회 기간 안에 드는 연도를 고르고, 없으면 기간에 가장 가까운 연도."""
    if period is None:
        return _date(fallback_year, month, day)
    start, end = period
    candidates = []
    for year in range(start.year - 1, end.year + 2):
        try:
            candidates.append(_date(year, month, day))
        except ValueError:  # 2월 29일 등 해당 연도에 없는 날짜
            continue
    if not candidates:
        raise ValueError(f"invalid date: {month:02d}.{day:02d}")

    def distance(d: _date) -> int:
        if d < start:
            return (start - d).days
        if d > end:
            return (d - end).days
        return 0

    return min(candidates, key=distance)


def _text(v: Any) -> str:
    return "" if v is None else str(v).strip()


def _get(row: tuple, idx: int | None) -> Any:
    if idx is None or idx >= len(row):
        return None
    return row[idx]


def _first(col_map: dict[str, int], names: tuple[str, ...]) -> int | None:
    for name in names:
        if name in col_map:
            return col_map[name]
    return None


def parse_workbook(file_bytes: bytes) -> ParseResult:
    from app.transactions.schemas import TransactionIn

    try:
        wb = openpyxl.load_workbook(io.BytesIO(file_bytes), read_only=True, data_only=True)
    except Exception as e:
        raise ParseError("WORKBOOK_LOAD_FAILED", reason=str(e)) from e

    try:
        sheet_name, rows, header_idx, col_map = _load_target_sheet(wb)
    finally:
        wb.close()

    overseas = _H_CARD_AND_APPROVAL in col_map
    date_col = col_map[_H_DATE]
    amount_col = col_map[_H_AMOUNT]
    merchant_col = _first(col_map, _H_MERCHANTS)
    cancel_col = _first(col_map, _H_CANCELS)
    card_col = col_map[_H_CARD_AND_APPROVAL] if overseas else col_map.get(_H_CARD)
    approval_col = None if overseas else col_map.get(_H_APPROVAL)
    install_col = col_map.get(_H_INSTALLMENT)
    # 해외 아랫줄의 칸 이름(적용환율·수수료 등)은 머리글 바로 아래 줄에 있다.
    sub_map: dict[str, int] = {}
    if overseas and header_idx + 1 < len(rows):
        sub_map = {
            _norm_header(c): i for i, c in enumerate(rows[header_idx + 1]) if _norm_header(c)
        }

    period = _find_period(rows[:header_idx])
    fallback_year = _infer_year([
        _text(_get(r, date_col)).split(" ")[0] for r in rows[header_idx + 1:]
    ])

    transactions: list[TransactionIn] = []
    errors: list[dict[str, Any]] = []
    data_rows = 0

    for i in range(header_idx + 1, len(rows)):
        row = rows[i]
        m = _DATE_RE.match(_text(_get(row, date_col)))
        if not m:
            continue  # 빈 줄·반복 머리글·해외 아랫줄
        data_rows += 1
        try:
            txn_time = None
            if m.group(3):
                txn_time = time(int(m.group(3)), int(m.group(4)), int(m.group(5)))
            approval_no = _text(_get(row, approval_col)) or None
            raw_row = {h: _get(row, c) for h, c in col_map.items()}

            if overseas and i + 1 < len(rows):
                second = rows[i + 1]
                tm = _TIME_RE.match(_text(_get(second, date_col)))
                if tm:
                    txn_time = time(int(tm.group(1)), int(tm.group(2)), int(tm.group(3)))
                    approval_no = _text(_get(second, card_col)) or None
                    raw_row[_H_APPROVAL] = approval_no
                    for h, c in sub_map.items():
                        raw_row[h] = _get(second, c)

            merchant = re.sub(r"\s+", " ", _text(_get(row, merchant_col)))
            if not merchant:
                raise ValueError("missing merchant")
            amount = _to_decimal(_get(row, amount_col))
            cancel_raw = _text(_get(row, cancel_col))
            canceled = _to_decimal(cancel_raw).copy_abs() if cancel_raw else Decimal("0")
            last4 = _text(_get(row, card_col))
            common = {
                "txn_date": _resolve_date(int(m.group(1)), int(m.group(2)), period, fallback_year),
                "txn_time": txn_time,
                "merchant_raw": merchant,
                "approval_no": approval_no,
                "card_last4": last4 if len(last4) == 4 and last4.isdigit() else None,
                "installment_months": _to_int(_get(row, install_col)),
                "raw_row": raw_row,
            }
            transactions.append(TransactionIn(amount=amount, is_canceled=False, **common))
            if canceled > 0:
                data_rows += 1
                transactions.append(TransactionIn(amount=-canceled, is_canceled=True, **common))
        except Exception as e:  # noqa: BLE001 — 한 행의 오류가 전체 업로드를 막지 않게
            errors.append({"row": i + 1, "error": str(e)})

    if data_rows == 0:
        raise ParseError("EMPTY_SHEET", sheet=sheet_name)

    return ParseResult(rows_total=data_rows, transactions=transactions, parse_errors=errors)


def _load_target_sheet(wb: openpyxl.Workbook) -> tuple[str, list[tuple], int, dict[str, int]]:
    """(시트명, 전체 행, 머리글 행 0-based 인덱스, 머리글→열 인덱스)."""
    for name in wb.sheetnames:
        rows = list(wb[name].iter_rows(values_only=True))
        for idx, row in enumerate(rows[:_HEADER_SCAN_ROWS]):
            col_map = _header_map(row)
            if col_map:
                return name, rows, idx, col_map
    raise ParseError(
        "HEADER_NOT_FOUND", required=[_H_DATE, _H_APPROVAL, _H_AMOUNT],
        scanned_rows=_HEADER_SCAN_ROWS,
    )
