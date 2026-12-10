from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, SecretStr


class ConnectRequest(BaseModel):
    institution: str = Field(min_length=1, max_length=40)
    login_id: str = Field(min_length=1, max_length=100)
    # SecretStr — repr·로그에 값이 찍히지 않게. 조회 업체로 넘길 때만 꺼낸다.
    password: SecretStr = Field(min_length=1, max_length=200)


class ConnectionErrorOut(BaseModel):
    code: str
    message: str


class ConnectionOut(BaseModel):
    institution: str
    name: str
    # none 연결 안 됨 / connecting 연결 중 / connected 연결됨 / syncing 가져오는 중
    state: Literal["none", "connecting", "connected", "syncing"]
    last_synced_at: datetime | None = None
    last_inserted: int | None = None
    last_skipped: int | None = None
    # 연결이 끝나는 시각(연결됨일 때만). 지나면 다시 로그인 정보를 넣어 연결해야 한다.
    expires_at: datetime | None = None
    # 카드사가 아이디·비밀번호를 거절한 연결 시도 수(연속). 연결에 성공하면 0으로 돌아간다.
    login_failures: int = 0
    # 마지막 연결 시도 또는 가져오기가 실패했을 때의 오류. 다음에 성공하면 사라진다.
    error: ConnectionErrorOut | None = None


class ConnectionsResponse(BaseModel):
    # 서버에 조회 업체 키가 없으면 false — 화면은 연결 메뉴를 숨긴다.
    enabled: bool
    connections: list[ConnectionOut] = Field(default_factory=list)


class SyncStartResponse(BaseModel):
    started: list[str]
