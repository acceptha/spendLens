"""카테고리 목록은 세 곳에 있다 — 어긋나면 여기서 잡는다.

- app.categorization.rulebook.CATEGORIES (원본)
- app.transactions.schemas.CategoryLiteral (API 입력 검증)
- apps/web/src/lib/categories.ts CATEGORY_LABELS (화면 라벨)
"""
import re
from pathlib import Path
from typing import get_args

from app.categorization.rulebook import CATEGORIES
from app.transactions.schemas import CategoryLiteral

_WEB_CATEGORIES = Path(__file__).resolve().parents[4] / "apps/web/src/lib/categories.ts"


def test_category_literal_matches_rulebook():
    assert set(get_args(CategoryLiteral)) == set(CATEGORIES)
    assert len(get_args(CategoryLiteral)) == len(CATEGORIES)


def test_web_category_labels_match_rulebook():
    src = _WEB_CATEGORIES.read_text(encoding="utf-8")
    block = re.search(r"CATEGORY_LABELS[^=]*=\s*\{(.*?)\};", src, re.S)
    assert block, "CATEGORY_LABELS 블록을 찾지 못했습니다"
    web_keys = set(re.findall(r"^\s*(\w+):", block.group(1), re.M))
    assert web_keys == set(CATEGORIES)
