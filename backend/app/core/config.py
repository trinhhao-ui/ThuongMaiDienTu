import warnings
from typing import Literal, Self

from pydantic import (
    EmailStr,
    HttpUrl,
    PostgresDsn,
    computed_field,
    field_validator,
    model_validator,
)
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        # Use top level .env file (one level above ./backend/)
        env_file="../.env",
        env_ignore_empty=True,
        extra="ignore",
    )
    API_V1_STR: str = "/api/v1"
    SECRET_KEY: str
    # 60 minutes * 24 hours * 8 days = 8 days
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24 * 8
    FRONTEND_HOST: str = "http://localhost:5173"
    FASTAPI_ENV: Literal["development"] | None = None

    PROJECT_NAME: str
    SENTRY_DSN: HttpUrl | None = None
    DATABASE_URL: PostgresDsn

    @field_validator("DATABASE_URL", mode="before")
    @classmethod
    def _use_psycopg_driver(cls, value: str | PostgresDsn) -> str:
        database_url = str(value)
        for scheme in ("postgres://", "postgresql://"):
            if database_url.startswith(scheme):
                return database_url.replace(scheme, "postgresql+psycopg://", 1)
        return database_url

    SMTP_TLS: bool = True
    SMTP_SSL: bool = False
    SMTP_PORT: int = 587
    SMTP_HOST: str | None = None
    SMTP_USER: str | None = None
    SMTP_PASSWORD: str | None = None
    EMAILS_FROM_EMAIL: EmailStr | None = None
    EMAILS_FROM_NAME: str | None = None

    @model_validator(mode="after")
    def _set_default_emails_from(self) -> Self:
        if not self.EMAILS_FROM_NAME:
            self.EMAILS_FROM_NAME = self.PROJECT_NAME
        return self

    EMAIL_RESET_TOKEN_EXPIRE_HOURS: int = 1
    ENABLE_BACKGROUND_EXPIRY_WORKER: bool = True

    @computed_field  # type: ignore[prop-decorator]
    @property
    def emails_enabled(self) -> bool:
        return bool(self.SMTP_HOST and self.EMAILS_FROM_EMAIL)

    EMAIL_TEST_USER: EmailStr = "test@example.com"
    FIRST_SUPERUSER: EmailStr
    FIRST_SUPERUSER_PASSWORD: str

    # Unopizza D2C Chain Store Config (default 0.0 commission for internal branches)
    DEFAULT_COMMISSION_RATE: float = 0.0
    MAX_COD_ORDER_TOTAL_VND: int = 1_000_000
    ENABLE_MOCK_PAYMENT: bool = False
    RATE_LIMIT_ENABLED: bool = True
    TRUSTED_PROXIES: str = ""

    @computed_field  # type: ignore[prop-decorator]
    @property
    def trusted_proxies_set(self) -> frozenset[str]:
        return frozenset(
            ip.strip() for ip in self.TRUSTED_PROXIES.split(",") if ip.strip()
        )

    # 3PL Logistics Integrations (AhaMove v3 + GHN v2 + Sandbox Simulator)
    ENABLE_MOCK_SHIPPING: bool = False
    SHIPPING_WEBHOOK_SECRET: str = "unopizza-3pl-webhook-secret"
    AHAMOVE_API_URL: str = "https://partner-apistg.ahamove.com"
    AHAMOVE_TOKEN: str | None = None
    GHN_API_URL: str = "https://dev-online-gateway.ghn.vn/shiip/public-api"
    GHN_TOKEN: str | None = None
    GHN_SHOP_ID: int | None = None

    # VNPay Sandbox (v2.1.0)
    VNPAY_TMN_CODE: str = "UNOPIZZA_SANDBOX"
    VNPAY_HASH_SECRET: str = "UNOPIZZA_SANDBOX_SECRET_KEY_123456"
    VNPAY_PAYMENT_URL: str = "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html"
    VNPAY_RETURN_URL: str = "http://localhost:5173/payment/vnpay-return"

    # Gemini / OpenAI AI APIs (Backend env only — never exposed to frontend)
    GEMINI_API_KEY: str | None = None
    GEMINI_CHAT_MODEL: str = "gemini-2.0-flash"
    OPENAI_API_KEY: str | None = None
    OPENAI_MODEL: str = "gpt-4o-mini"
    EMBEDDING_MODEL: str = "gemini-embedding-001"
    EMBEDDING_DIM: int = 768

    def _check_default_secret(
        self,
        var_name: str,
        value: str | None,
        *,
        placeholders: tuple[str, ...] = ("changethis",),
        reject_empty: bool = False,
    ) -> None:
        normalized = value.strip() if value is not None else None
        is_empty_invalid = reject_empty and (normalized is None or normalized == "")
        if is_empty_invalid or normalized in placeholders:
            message = (
                f'The value of {var_name} is "{value}", '
                "for security, please change it, at least for deployments."
            )
            if self.FASTAPI_ENV == "development":
                warnings.warn(message, stacklevel=1)
            else:
                raise ValueError(message)

    @model_validator(mode="after")
    def _enforce_non_default_secrets(self) -> Self:
        self._check_default_secret(
            "SECRET_KEY",
            self.SECRET_KEY,
            placeholders=("changethis", "replace-with-strong-random-secret"),
            reject_empty=True,
        )
        for host in self.DATABASE_URL.hosts():
            self._check_default_secret(
                "DATABASE_URL password",
                host["password"],
                placeholders=("changethis", "replace-with-strong-db-password"),
            )
        self._check_default_secret(
            "FIRST_SUPERUSER_PASSWORD",
            self.FIRST_SUPERUSER_PASSWORD,
            placeholders=("changethis", "replace-with-strong-password"),
            reject_empty=True,
        )
        self._check_default_secret(
            "VNPAY_HASH_SECRET",
            self.VNPAY_HASH_SECRET,
            placeholders=(
                "changethis",
                "UNOPIZZA_SANDBOX_SECRET_KEY_123456",
                "your-sandbox-hash-secret",
            ),
            reject_empty=True,
        )
        self._check_default_secret(
            "SHIPPING_WEBHOOK_SECRET",
            self.SHIPPING_WEBHOOK_SECRET,
            placeholders=(
                "changethis",
                "unopizza-3pl-webhook-secret",
                "replace-with-strong-webhook-secret",
            ),
            reject_empty=True,
        )
        if self.FASTAPI_ENV != "development":
            if self.ENABLE_MOCK_PAYMENT:
                raise ValueError(
                    "ENABLE_MOCK_PAYMENT must be False outside development environment."
                )
            if self.ENABLE_MOCK_SHIPPING:
                raise ValueError(
                    "ENABLE_MOCK_SHIPPING must be False outside development environment."
                )

        return self


settings = Settings()  # type: ignore # ty: ignore[unused-ignore-comment]
