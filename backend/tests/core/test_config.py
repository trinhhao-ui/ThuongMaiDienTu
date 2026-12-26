import warnings
from typing import Any

import pytest

from app.core.config import Settings

BASE_SETTINGS_KWARGS: dict[str, Any] = {
    "PROJECT_NAME": "Unopizza Test",
    "SECRET_KEY": "a-very-strong-non-default-secret-key",
    "FIRST_SUPERUSER": "admin@unopizza.vn",
    "FIRST_SUPERUSER_PASSWORD": "StrongPassword123!",
    "DATABASE_URL": "postgresql://postgres:StrongDbPass123@localhost:5439/app",
    "SHIPPING_WEBHOOK_SECRET": "a-very-strong-non-default-webhook-secret",
}

INVALID_VNPAY_SECRETS = [
    "changethis",
    "UNOPIZZA_SANDBOX_SECRET_KEY_123456",
    "your-sandbox-hash-secret",
    "",
    "   ",
    " changethis ",
]

INVALID_WEBHOOK_SECRETS = [
    "changethis",
    "unopizza-3pl-webhook-secret",
    "replace-with-strong-webhook-secret",
    "",
    "   ",
    " changethis ",
]


@pytest.mark.parametrize("placeholder", INVALID_VNPAY_SECRETS)
def test_vnpay_hash_secret_placeholder_raises_outside_development(
    placeholder: str,
) -> None:
    with pytest.raises(ValueError, match="VNPAY_HASH_SECRET"):
        Settings(
            _env_file=None,
            FASTAPI_ENV=None,
            VNPAY_HASH_SECRET=placeholder,
            **BASE_SETTINGS_KWARGS,
        )


@pytest.mark.parametrize("placeholder", INVALID_VNPAY_SECRETS)
def test_vnpay_hash_secret_placeholder_warns_in_development(
    placeholder: str,
) -> None:
    with pytest.warns(UserWarning, match="VNPAY_HASH_SECRET"):
        cfg = Settings(
            _env_file=None,
            FASTAPI_ENV="development",
            VNPAY_HASH_SECRET=placeholder,
            **BASE_SETTINGS_KWARGS,
        )
    assert cfg.VNPAY_HASH_SECRET == placeholder


def test_vnpay_hash_secret_omitted_or_empty_env_raises_outside_development(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("VNPAY_HASH_SECRET", "")
    with pytest.raises(ValueError, match="VNPAY_HASH_SECRET"):
        Settings(
            _env_file=None,
            FASTAPI_ENV=None,
            **BASE_SETTINGS_KWARGS,
        )


def test_vnpay_hash_secret_whitespace_env_raises_outside_development(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("VNPAY_HASH_SECRET", "   ")
    with pytest.raises(ValueError, match="VNPAY_HASH_SECRET"):
        Settings(
            _env_file=None,
            FASTAPI_ENV=None,
            **BASE_SETTINGS_KWARGS,
        )


def test_vnpay_hash_secret_custom_value_passes_without_warning() -> None:
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        cfg = Settings(
            _env_file=None,
            FASTAPI_ENV=None,
            VNPAY_HASH_SECRET="CUSTOM_PRODUCTION_VNPAY_SECRET_999",
            **BASE_SETTINGS_KWARGS,
        )
    assert cfg.VNPAY_HASH_SECRET == "CUSTOM_PRODUCTION_VNPAY_SECRET_999"
    assert caught == []


@pytest.mark.parametrize("placeholder", INVALID_WEBHOOK_SECRETS)
def test_shipping_webhook_secret_placeholder_raises_outside_development(
    placeholder: str,
) -> None:
    kwargs = {**BASE_SETTINGS_KWARGS, "SHIPPING_WEBHOOK_SECRET": placeholder}
    with pytest.raises(ValueError, match="SHIPPING_WEBHOOK_SECRET"):
        Settings(
            _env_file=None,
            FASTAPI_ENV=None,
            VNPAY_HASH_SECRET="CUSTOM_PRODUCTION_VNPAY_SECRET_999",
            **kwargs,
        )


@pytest.mark.parametrize("placeholder", INVALID_WEBHOOK_SECRETS)
def test_shipping_webhook_secret_placeholder_warns_in_development(
    placeholder: str,
) -> None:
    kwargs = {**BASE_SETTINGS_KWARGS, "SHIPPING_WEBHOOK_SECRET": placeholder}
    with pytest.warns(UserWarning, match="SHIPPING_WEBHOOK_SECRET"):
        cfg = Settings(
            _env_file=None,
            FASTAPI_ENV="development",
            VNPAY_HASH_SECRET="CUSTOM_PRODUCTION_VNPAY_SECRET_999",
            **kwargs,
        )
    assert cfg.SHIPPING_WEBHOOK_SECRET == placeholder
