from datetime import date
from decimal import Decimal
from uuid import UUID

from app.transactions.service import compute_dedup_hash

USER = UUID("00000000-0000-0000-0000-000000000001")


def test_dedup_uses_approval_when_present():
    h1 = compute_dedup_hash(USER, "samsung_card_xlsx", "A001",
                            fallback_date=date(2026, 4, 1),
                            fallback_amount=Decimal("100"),
                            fallback_merchant="X")
    h2 = compute_dedup_hash(USER, "samsung_card_xlsx", "A001",
                            fallback_date=date(2026, 4, 2),  # 다른 fallback
                            fallback_amount=Decimal("999"),
                            fallback_merchant="Y")
    assert h1 == h2  # approval_no가 있으면 fallback 무관


def test_dedup_falls_back_when_no_approval():
    h = compute_dedup_hash(USER, "samsung_card_xlsx", None,
                           fallback_date=date(2026, 4, 1),
                           fallback_amount=Decimal("100"),
                           fallback_merchant="X")
    assert isinstance(h, str)
    assert len(h) == 64  # sha256 hex


def test_dedup_different_users_get_different_hashes():
    other = UUID("00000000-0000-0000-0000-000000000002")
    h1 = compute_dedup_hash(USER, "samsung_card_xlsx", "A001",
                            fallback_date=date(2026, 4, 1),
                            fallback_amount=Decimal("100"),
                            fallback_merchant="X")
    h2 = compute_dedup_hash(other, "samsung_card_xlsx", "A001",
                            fallback_date=date(2026, 4, 1),
                            fallback_amount=Decimal("100"),
                            fallback_merchant="X")
    assert h1 != h2


def test_dedup_cancel_row_does_not_collide_with_original_approval():
    """삼성카드: 취소 행은 원거래와 같은 승인번호 — 다른 키여야 둘 다 저장된다."""
    kw = {"fallback_date": date(2026, 3, 27), "fallback_merchant": "X"}
    original = compute_dedup_hash(USER, "samsung_card_xlsx", "A001",
                                  fallback_amount=Decimal("25000"), **kw)
    cancel = compute_dedup_hash(USER, "samsung_card_xlsx", "A001",
                                fallback_amount=Decimal("-25000"), is_canceled=True, **kw)
    assert original != cancel
    # 같은 취소 행을 다시 올리면 같은 키 (25000.0 같은 표기 차이에도)
    again = compute_dedup_hash(USER, "samsung_card_xlsx", "A001",
                               fallback_amount=Decimal("-25000.0"), is_canceled=True, **kw)
    assert cancel == again


def test_dedup_fallback_occurrence_distinguishes_repeated_rows():
    kw = {"fallback_date": date(2026, 4, 1), "fallback_amount": Decimal("4500"),
          "fallback_merchant": "카페"}
    first = compute_dedup_hash(USER, "woori_card_xlsx", None, **kw)
    second = compute_dedup_hash(USER, "woori_card_xlsx", None, occurrence=2, **kw)
    assert first != second
    # 첫 번째 행의 키는 occurrence 도입 전과 같다(기존 데이터 호환)
    assert first == compute_dedup_hash(USER, "woori_card_xlsx", None, occurrence=1, **kw)


def test_dedup_fallback_cancel_row_keeps_legacy_key():
    """우리카드 취소 행은 예전에 절댓값으로 해시했다 — 재업로드 시 중복이 생기면 안 된다."""
    kw = {"fallback_date": date(2026, 4, 18), "fallback_merchant": "취소-GS25"}
    legacy = compute_dedup_hash(USER, "woori_card_xlsx", None,
                                fallback_amount=Decimal("800"), **kw)
    now = compute_dedup_hash(USER, "woori_card_xlsx", None,
                             fallback_amount=Decimal("-800"), is_canceled=True, **kw)
    assert legacy == now
