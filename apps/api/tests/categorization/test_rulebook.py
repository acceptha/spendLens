import pytest

from app.categorization.rulebook import CATEGORIES, match


@pytest.mark.parametrize(
    "merchant,expected",
    [
        ("스타벅스 강남점", "snack"),
        ("STARBUCKS COFFEE", "snack"),
        ("이디야커피 역삼", "snack"),
        ("김밥천국", "food"),
        ("맥도날드 잠실점", "food"),
        ("BBQ 치킨 잠실", "snack"),
        ("이마트 성수점", "groceries"),
        ("코스트코 양재", "groceries"),
        ("CGV 왕십리", "entertainment"),
        ("넷플릭스", "subscription"),
        ("KT 통신요금", "telecom"),
        ("KT통신요금", "telecom"),  # 공백 없는 한글 직결 — \b 회귀 방지
        ("KT텔레콤", "telecom"),
        ("티머니 충전", "transport"),
        ("EMART 잠실점", "groceries"),  # 기존 test_simple_rules 케이스 흡수
        # W3 통장 룰북 추가
        ("[정기적금] 청년도약", "savings"),
        ("[CMS] 하나생02022", "insurance"),
        ("[타행이체] 수임월급", "salary"),
        ("엄마 용돈", "allowance"),
        ("[자동이체] 삼성카드", "card_payment"),
        ("우리카드대금", "card_payment"),
        ("교통카드 충전", "transport"),
        ("[전자금융] 입금", "received"),
        ("[타행이체] 정혜숙", "sent"),
        ("[CMS] 월세-임대인", "housing"),
    ],
)
def test_rulebook_matches_known_merchants(merchant, expected):
    assert match(merchant) == expected


def test_rulebook_returns_none_for_unknown():
    assert match("아무도 모르는 가맹점 12345") is None


def test_rulebook_returns_none_for_empty_string():
    assert match("") is None


def test_categories_enum_has_unknown_and_16_total():
    assert "unknown" in CATEGORIES
    assert "savings" in CATEGORIES
    assert "insurance" in CATEGORIES
    assert "salary" in CATEGORIES
    assert "sent" in CATEGORIES
    assert "income" not in CATEGORIES
    assert "transfer" not in CATEGORIES
    assert "housing" in CATEGORIES
    assert len(CATEGORIES) == 20


def test_by_direction_picks_received_or_sent_from_the_amount_sign():
    from app.categorization.cost_type import by_direction

    assert by_direction("sent", -50000) == "received"   # 들어온 이체
    assert by_direction("sent", 50000) == "sent"
    assert by_direction("received", 30000) == "sent"    # "입금"이라 적힌 출금
    assert by_direction("salary", -1) == "salary"       # 이체가 아니면 그대로
    assert by_direction("food", -1) == "food"


def test_category_groups_do_not_overlap():
    from app.categorization.cost_type import (
        FIXED_CATEGORIES,
        INCOME_CATEGORIES,
        NON_SPENDING_CATEGORIES,
    )

    groups = [set(FIXED_CATEGORIES), set(INCOME_CATEGORIES), set(NON_SPENDING_CATEGORIES)]
    assert all(g <= set(CATEGORIES) for g in groups)
    assert sum(len(g) for g in groups) == len(set().union(*groups))
