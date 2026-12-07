"""키워드/정규식 기반 카테고리 룰북.

순서 의미 있음 (위에서부터 첫 매칭). 매칭 실패 시 None.
LLM 폴백은 service.py에서 처리.
"""
import re

CATEGORIES: tuple[str, ...] = (
    # 고정비 (cost_type.FIXED_CATEGORIES)
    "housing", "telecom", "insurance", "subscription",
    # 변동비
    "food", "snack", "groceries", "transport", "health",
    "entertainment", "shopping", "sent", "unknown",
    # 고정비 — 저축
    "savings",
    # 수입 (cost_type.INCOME_CATEGORIES)
    "salary", "allowance", "side_income", "received",
    # 합계 제외 (cost_type.NON_SPENDING_CATEGORIES)
    "card_payment", "own_transfer",
)

_RULES: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"스타벅스|이디야|투썸|할리스|커피빈|starbucks|coffee\s*bean", re.I), "snack"),
    (re.compile(r"김밥천국|맘스터치|롯데리아|맥도날드|버거킹|쉐이크쉑|서브웨이", re.I), "food"),
    (re.compile(r"BBQ|교촌|굽네|푸라닭|치킨|피자|족발|보쌈", re.I), "snack"),
    (re.compile(r"이마트|EMART|홈플러스|롯데마트|코스트코|GS\s*THE\s*FRESH", re.I), "groceries"),
    (re.compile(r"CGV|메가박스|롯데시네마|예스24|교보문고|올리브영|다이소", re.I), "entertainment"),
    (re.compile(r"넷플릭스|유튜브\s*프리미엄|쿠팡플레이|왓챠|디즈니플러스|티빙|스포티파이", re.I), "subscription"),  # noqa: E501
    # KT 뒤에 word boundary(\b)는 한글 앞에선 안 잡히므로 lookahead로 공백/한글/텔레콤/통신/문장끝 명시  # noqa: E501
    (re.compile(r"KT(?=\s|텔레콤|통신|[가-힣]|$)|SKT|SK텔레콤|LGU\+|LG\s*유플러스", re.I), "telecom"),  # noqa: E501
    (re.compile(r"티머니|T머니|캐시비|교통카드|버스|지하철|코레일|SRT", re.I), "transport"),
    (re.compile(r"한전|한국전력|도시가스|상수도|관리비", re.I), "housing"),  # 공과금은 주거
    (re.compile(r"약국|병원|의원|치과|한의원", re.I), "health"),
    (re.compile(r"쿠팡|11번가|G마켓|네이버\s*스마트스토어|마켓컬리|SSG", re.I), "shopping"),
    # W3 통장 룰 추가 (merchant_raw가 '[구분] 적요' 형태로 들어옴)
    # 카드대금 출금은 카드 명세서와 겹친다 → 합계 제외. (교통카드는 위 transport가 먼저 잡는다.)
    (re.compile(
        r"카드대금|카드결제|카드값|(삼성|우리|신한|현대|국민|KB|롯데|하나|BC|비씨|농협|NH|씨티)\s*카드",
        re.I), "card_payment"),
    (re.compile(r"정기적금|적금|예금", re.I), "savings"),
    (re.compile(r"월세|임대", re.I), "housing"),  # CMS보다 먼저 — [CMS] 월세-임대인 → housing
    (re.compile(r"CMS|보험|손해보험|하나생|화재", re.I), "insurance"),
    # 이체보다 먼저 — [타행이체] 수임월급 → salary
    (re.compile(r"월급|급여|상여|수익|수당", re.I), "salary"),
    (re.compile(r"용돈", re.I), "allowance"),
    # 방향(받은 돈/보낸 돈)은 금액 부호로 정한다 — cost_type.by_direction.
    (re.compile(r"입금", re.I), "received"),
    (re.compile(r"이체|송금", re.I), "sent"),
]


def match(merchant_raw: str) -> str | None:
    if not merchant_raw:
        return None
    for pattern, category in _RULES:
        if pattern.search(merchant_raw):
            return category
    return None
