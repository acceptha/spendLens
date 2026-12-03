"""결제수단 키 — 거래를 "어떻게 냈나"로 나누는 값.

    cash                     현금
    transfer                 계좌이체
    card                     카드(어떤 카드인지 모름)
    card:<카드사>:<끝4자리>   특정 카드. 예) card:woori:6247 (끝4자리는 비어 있을 수 있다)
    unknown                  미지정 — 자동값으로만 나온다(사용자가 고를 수 없음, null로 되돌린다)

자동값은 DB 생성 컬럼 transactions.effective_payment_method가 출처(source_type)·카드
끝자리에서 만든다(마이그레이션 0012). 여기서는 사용자가 보내는 값만 검증한다.
"""
import re

_SETTABLE_RE = re.compile(r"^(cash|transfer|card|card:[a-z0-9]{1,20}:[0-9]{0,4})$")

NAME_MAX_LENGTH = 30


def validate_payment_method(value: str) -> str:
    """사용자가 지정할 수 있는 결제수단 키인지 확인. 아니면 ValueError."""
    if not _SETTABLE_RE.match(value):
        raise ValueError(f"invalid payment method: {value!r}")
    return value
