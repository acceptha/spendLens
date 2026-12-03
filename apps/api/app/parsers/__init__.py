"""Parser registry — auto-detects card issuer from XLSX header signature."""
import zipfile
from collections.abc import Callable
from io import BytesIO

import openpyxl


class ParseError(Exception):
    """Raised when input is unrecoverably malformed."""

    def __init__(self, code: str, **details):
        self.code = code
        self.details = details
        super().__init__(f"{code}: {details}")


SOURCE_TYPE_SAMSUNG_XLSX = "samsung_card_xlsx"
SOURCE_TYPE_WOORI_XLSX = "woori_card_xlsx"
SOURCE_TYPE_WOORI_USAGE_XLSX = "woori_card_usage_xlsx"
SOURCE_TYPE_HANA_BANK_XLSX = "hana_bank_xlsx"


# Imports below MUST come after ParseError + SOURCE_TYPE_* so submodules can
# `from app.parsers import ParseError` without cycle.
from app.parsers.hana_bank import detect as _detect_hana_bank  # noqa: E402
from app.parsers.hana_bank import parse_workbook as _hana_bank_parse  # noqa: E402
from app.parsers.samsung_card import ParseResult  # noqa: E402
from app.parsers.samsung_card import detect as _detect_samsung  # noqa: E402
from app.parsers.samsung_card import parse_workbook as _samsung_parse  # noqa: E402
from app.parsers.woori_card import detect as _detect_woori  # noqa: E402
from app.parsers.woori_card import parse_workbook as _woori_parse  # noqa: E402
from app.parsers.woori_card_usage import detect as _detect_woori_usage  # noqa: E402
from app.parsers.woori_card_usage import parse_workbook as _woori_usage_parse  # noqa: E402

ParserFn = Callable[[bytes], ParseResult]

# 압축 폭탄 가드 — 업로드는 10MB로 제한되지만 xlsx(zip)는 수백 배로 풀릴 수 있다.
_MAX_UNCOMPRESSED_BYTES = 100 * 1024 * 1024


def _check_uncompressed_size(file_bytes: bytes) -> None:
    try:
        with zipfile.ZipFile(BytesIO(file_bytes)) as zf:
            total = sum(info.file_size for info in zf.infolist())
    except zipfile.BadZipFile:
        return  # zip이 아니면 아래 load_workbook이 WORKBOOK_LOAD_FAILED로 처리
    if total > _MAX_UNCOMPRESSED_BYTES:
        raise ParseError("FILE_TOO_LARGE", uncompressed_bytes=total)

# Order = detection priority. First matching detect wins.
_REGISTRY: list[tuple[str, Callable[[openpyxl.Workbook], bool], ParserFn]] = [
    (SOURCE_TYPE_SAMSUNG_XLSX, _detect_samsung, _samsung_parse),
    (SOURCE_TYPE_WOORI_XLSX, _detect_woori, _woori_parse),
    (SOURCE_TYPE_WOORI_USAGE_XLSX, _detect_woori_usage, _woori_usage_parse),
    (SOURCE_TYPE_HANA_BANK_XLSX, _detect_hana_bank, _hana_bank_parse),
]


def detect(file_bytes: bytes) -> tuple[str, ParserFn]:
    """Open the workbook once, ask each parser if it recognizes the format.

    Returns (source_type, parser_function) of the first match.
    Raises ParseError('UNKNOWN_CARD_FORMAT', sheets=[...]) if no parser matches.
    """
    _check_uncompressed_size(file_bytes)
    try:
        wb = openpyxl.load_workbook(BytesIO(file_bytes), read_only=True, data_only=True)
    except Exception as exc:
        raise ParseError("WORKBOOK_LOAD_FAILED", reason=str(exc)) from exc

    try:
        for source_type, detect_fn, parser in _REGISTRY:
            try:
                if detect_fn(wb):
                    return source_type, parser
            except Exception:  # noqa: BLE001, S110
                # 한 파서의 detect 예외가 전체 dispatch를 막지 않게
                pass
        raise ParseError("UNKNOWN_CARD_FORMAT", sheets=list(wb.sheetnames))
    finally:
        wb.close()


def get_parser(source_type: str) -> ParserFn:
    """Backward-compat helper for tests that still want explicit parser lookup."""
    for st, _, parser in _REGISTRY:
        if st == source_type:
            return parser
    raise ParseError("UNSUPPORTED_SOURCE_TYPE", source_type=source_type)
