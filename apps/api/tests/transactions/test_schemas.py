import pytest
from pydantic import ValidationError

from app.categorization.rulebook import CATEGORIES
from app.transactions.schemas import ManualTransactionRequest, TransactionPatchRequest


def test_patch_request_accepts_valid_category():
    req = TransactionPatchRequest(category="groceries")
    assert req.category == "groceries"


def test_patch_request_accepts_new_w3_categories():
    for cat in ("savings", "insurance", "income", "transfer", "housing"):
        req = TransactionPatchRequest(category=cat)
        assert req.category == cat


def test_patch_request_rejects_invalid_category():
    with pytest.raises(ValidationError):
        TransactionPatchRequest(category="totally_not_a_category")


def test_builtin_categories_has_16_options():
    assert len(CATEGORIES) == 16
    assert "unknown" in CATEGORIES
    assert "savings" in CATEGORIES


def test_patch_request_accepts_custom_category_key():
    # 모양만 본다 — 본인 카테고리인지는 라우터가 DB로 확인한다.
    assert TransactionPatchRequest(category="custom:0123456789ab").category == (
        "custom:0123456789ab")


@pytest.mark.parametrize(
    "bad", ["custom:", "custom:XYZ", "custom:0123456789abc", "Custom:0123456789ab"])
def test_patch_request_rejects_malformed_custom_key(bad):
    with pytest.raises(ValidationError):
        TransactionPatchRequest(category=bad)


def test_manual_request_validates_category_format():
    base = {"kind": "expense", "txn_date": "2026-03-05", "amount": 1000, "merchant": "m"}
    assert ManualTransactionRequest(**base).category is None
    assert ManualTransactionRequest(**base, category="custom:0123456789ab").category
    with pytest.raises(ValidationError):
        ManualTransactionRequest(**base, category="nope")
