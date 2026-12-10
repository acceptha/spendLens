"""조회 업체(provider) 등록부 — 카드사 내역을 대신 가져다주는 외부 서비스.

지금은 CODEF 하나다. 다른 업체를 붙이려면 같은 함수 네 개(register / unregister /
fetch_card_approvals / is_login_rejected)와 INSTITUTIONS를 가진 모듈을 만들어 `_PROVIDERS`에
등록한다.

기관 키(institution)는 `<카드사>_card` 모양이다. 가져온 거래의 source_type은
`<기관 키>_<업체>`(예: samsung_card_codef)가 되고, 결제수단 자동값이 엑셀로 올린 같은
카드(`card:samsung:1234`)와 같아진다(마이그레이션 0012).
"""
from dataclasses import dataclass
from datetime import date
from typing import Protocol

from app.settings import settings
from app.transactions.schemas import TransactionIn


class ProviderError(Exception):
    """업체 호출 실패. code는 업체가 준 오류 코드, message는 사용자에게 보여줄 수 있는 설명."""

    def __init__(self, code: str, message: str = ""):
        self.code = code
        self.message = message
        super().__init__(f"{code}: {message}")


@dataclass(frozen=True)
class Institution:
    key: str   # "samsung_card"
    name: str  # "삼성카드"


class Provider(Protocol):
    NAME: str
    INSTITUTIONS: tuple[Institution, ...]

    async def register(
        self, connected_id: str | None, institution: str, login_id: str, password: str
    ) -> str:
        """카드사 로그인을 업체에 등록하고 connected_id를 돌려준다(이미 있으면 거기에 추가)."""

    async def unregister(self, connected_id: str, institution: str) -> None:
        """업체에 등록된 카드사 로그인을 지운다."""

    async def fetch_card_approvals(
        self, connected_id: str, institution: str, start: date, end: date
    ) -> list[TransactionIn]:
        """start~end(양 끝 포함)의 카드 승인내역."""

    def is_login_rejected(self, error: ProviderError) -> bool:
        """카드사가 아이디·비밀번호를 거절해서 난 오류인지 — 반복하면 계정이 잠기는 종류."""


def get_provider() -> Provider | None:
    """설정된 업체. 키가 없으면 None — 연결 기능이 꺼진 서버."""
    if not settings.sync_enabled:
        return None
    from app.providers import codef

    return codef  # type: ignore[return-value]


def source_type(institution: str, provider_name: str) -> str:
    return f"{institution}_{provider_name}"
