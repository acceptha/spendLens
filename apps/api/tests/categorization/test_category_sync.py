"""기본 카테고리 목록은 두 곳에 있다 — 어긋나면 여기서 잡는다.

- app.categorization.rulebook.CATEGORIES (원본. API 입력 검증도 이것을 쓴다)
- apps/web/src/lib/categories.ts CATEGORY_LABELS (화면 라벨)

사용자가 추가한 카테고리('custom:…')는 DB(user_categories)에 있어 여기 대상이 아니다.
"""
import re
from pathlib import Path

from app.categorization.cost_type import FIXED_CATEGORIES
from app.categorization.labels import CATEGORY_LABELS
from app.categorization.rulebook import CATEGORIES
from app.transactions.schemas import TransactionPatchRequest

_WEB_CATEGORIES = Path(__file__).resolve().parents[4] / "apps/web/src/lib/categories.ts"


def test_patch_request_accepts_every_rulebook_category():
    for cat in CATEGORIES:
        assert TransactionPatchRequest(category=cat).category == cat


def test_server_labels_match_rulebook():
    assert set(CATEGORY_LABELS) == set(CATEGORIES)


def test_web_category_labels_match_rulebook():
    src = _WEB_CATEGORIES.read_text(encoding="utf-8")
    block = re.search(r"CATEGORY_LABELS[^=]*=\s*\{(.*?)\};", src, re.S)
    assert block, "CATEGORY_LABELS 블록을 찾지 못했습니다"
    web_keys = set(re.findall(r"^\s*(\w+):", block.group(1), re.M))
    assert web_keys == set(CATEGORIES)


def test_web_fixed_categories_match_server():
    src = _WEB_CATEGORIES.read_text(encoding="utf-8")
    block = re.search(r"FIXED_CATEGORIES\s*=\s*\[(.*?)\]", src, re.S)
    assert block, "FIXED_CATEGORIES 블록을 찾지 못했습니다"
    assert set(re.findall(r'"(\w+)"', block.group(1))) == set(FIXED_CATEGORIES)
