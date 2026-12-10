from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    database_url: str
    admin_email: str
    admin_password_hash: str
    jwt_secret: str
    jwt_access_ttl_minutes: int = 15
    jwt_refresh_ttl_days: int = 7
    web_origin: str = "http://localhost:5173"
    redis_url: str = "redis://localhost:6379/0"
    anthropic_monthly_budget_usd: float = 5.0
    anthropic_api_key: str = "sk-ant-test-placeholder"
    log_level: str = "INFO"
    # 이메일 검증이 없으므로, 공개 가입을 닫고 싶을 때 SIGNUP_ENABLED=false.
    signup_enabled: bool = True
    # 카드 내역 자동 가져오기(CODEF). 세 값이 모두 있어야 켜진다 — 없으면 연결 메뉴가 숨겨진다.
    # 키는 codef.io에서 각자 발급받는다. 데모 키는 development, 정식 키는 api 호스트를 쓴다.
    codef_client_id: str = ""
    codef_client_secret: str = ""
    codef_public_key: str = ""
    codef_api_base: str = "https://development.codef.io"

    @property
    def llm_enabled(self) -> bool:
        """ANTHROPIC_API_KEY가 실제 키로 설정됐는지(placeholder/빈 값 아님).

        False면 인사이트는 룰 기반 폴백을 쓰고 LLM 분류는 건너뛴다.
        """
        return self.anthropic_api_key not in ("", "sk-ant-test-placeholder")

    @property
    def sync_enabled(self) -> bool:
        """카드 내역 가져오기에 필요한 CODEF 키가 모두 설정됐는지."""
        return bool(self.codef_client_id and self.codef_client_secret and self.codef_public_key)


settings = Settings()
