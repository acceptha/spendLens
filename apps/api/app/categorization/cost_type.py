"""카테고리의 큰 갈래: 수입 / 지출(고정비·변동비) / 합계 제외.

갈래는 카테고리가 정한다(거래마다 따로 지정하지 않는다):
- 수입: INCOME_CATEGORIES.
- 지출 · 고정비: 기본 카테고리는 FIXED_CATEGORIES, 사용자가 추가한 카테고리는
  user_categories.cost_type = 'fixed'.
- 지출 · 변동비: 나머지 지출 카테고리(추가 카테고리의 기본값).
- 합계 제외: NON_SPENDING_CATEGORIES — 지출·수입 합계 어디에도 넣지 않는다.
CATEGORIES(rulebook), 프론트 apps/web/src/lib/categories.ts와 키 동기화 유지.
"""
from decimal import Decimal

FIXED = "fixed"
VARIABLE = "variable"

# 저축(적금·예금 납입)은 매달 나가는 돈이라 고정비로 본다.
FIXED_CATEGORIES: tuple[str, ...] = ("housing", "telecom", "insurance", "subscription", "savings")

INCOME_CATEGORIES: tuple[str, ...] = ("salary", "allowance", "side_income", "received")

# 두 번 집계되는 돈 — 지출·수입 합계에서 뺀다.
# card_payment(카드대금 출금)는 카드 명세서에 이미 건별로 있고,
# own_transfer(내 계좌 이체)는 내 돈이 자리만 옮긴 것이다.
NON_SPENDING_CATEGORIES: tuple[str, ...] = ("card_payment", "own_transfer")

# 자동 분류가 갈 곳을 못 찾았을 때의 기본값.
UNKNOWN = "unknown"       # 지출
RECEIVED = "received"     # 수입
SENT = "sent"


def by_direction(category: str, amount: Decimal | int) -> str:
    """이체는 내용만으로 방향을 알 수 없다 — 금액 부호로 받은 돈/보낸 돈을 정한다.
    (지출은 양수, 수입은 음수.) 다른 카테고리는 그대로."""
    if category in (SENT, RECEIVED):
        return RECEIVED if amount < 0 else SENT
    return category


def fallback_for(category: str) -> str:
    """이 카테고리를 쓸 수 없을 때(사용자가 삭제) 대신 넣을 카테고리."""
    return RECEIVED if category in INCOME_CATEGORIES else UNKNOWN
