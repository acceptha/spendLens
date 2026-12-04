"""카테고리 → 고정비/변동비 대분류, 그리고 지출 집계에서 빠지는 카테고리.

고정비/변동비는 카테고리가 정한다(거래마다 따로 지정하지 않는다):
- 기본 카테고리: FIXED_CATEGORIES에 있으면 고정비, 나머지 지출 카테고리는 변동비.
- 사용자가 추가한 카테고리: user_categories.cost_type (기본 'variable').
CATEGORIES(rulebook), 프론트 apps/web/src/lib/categories.ts와 키 동기화 유지.
"""
FIXED = "fixed"
VARIABLE = "variable"

FIXED_CATEGORIES: tuple[str, ...] = ("housing", "telecom", "insurance", "subscription")

# 소비(consumption)로 보기 어려운 카테고리 — 지출 집계에서 제외한다.
# transfer(계좌 이체)는 저축성/지출성이 섞여 있어 라벨 없이는 성격 불명이고,
# savings(저축)는 지출이 아니라 이연된 자금이다. 사용자가 이체를 실제 지출
# 카테고리로 재분류하면 effective_category가 바뀌어 자연히 집계에 포함된다.
NON_SPENDING_CATEGORIES: tuple[str, ...] = ("transfer", "savings")
