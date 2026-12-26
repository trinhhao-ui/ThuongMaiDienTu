import warnings

import pytest

from app.core.config import Settings

BASE_SETTINGS_KWARGS = {
    "PROJECT_NAME": "Unopizza Test",
    "SECRET_KEY": "a-very-strong-non-default-secret-key",
    "FIRST_SUPERUSER": "admin@unopizza.vn",
    "FIRST_SUPERUSER_PASSWORD": "StrongPassword123!",
    "DATABASE_URL": "postgresql://postgres:StrongDbPass123@localhost:5439/app",
}


@pytest.mark.parametrize(
    "placeholder",
    [
        "changethis",
        "UNOPIZZA_SANDBOX_SECRET_KEY_123456",
        "your-sandbox-hash-secret",
    ],
)
def test_vnpay_hash_secret_placeholder_raises_outside_development(
    placeholder: str,
) -> None:
    with pytest.raises(ValueError, match="VNPAY_HASH_SECRET"):
        Settings(
            _env_file=None,  # type: ignore[call-arg]
            FASTAPI_ENV=None,
            VNPAY_HASH_SECRET=placeholder,
            **BASE_SETTINGS_KWARGS,
        )


@pytest.mark.parametrize(
    "placeholder",
    [
        "changethis",
        "UNOPIZZA_SANDBOX_SECRET_KEY_123456",
        "your-sandbox-hash-secret",
    ],
)
def test_vnpay_hash_secret_placeholder_warns_in_development(
    placeholder: str,
) -> None:
    with pytest.warns(UserWarning, match="VNPAY_HASH_SECRET"):
        cfg = Settings(
            _env_file=None,  # type: ignore[call-arg]
            FASTAPI_ENV="development",
            VNPAY_HASH_SECRET=placeholder,
            **BASE_SETTINGS_KWARGS,
        )
    assert cfg.VNPAY_HASH_SECRET == placeholder


def test_vnpay_hash_secret_custom_value_passes_without_warning() -> None:
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        cfg = Settings(
            _env_file=None,  # type: ignore[call-arg]
            FASTAPI_ENV=None,
            VNPAY_HASH_SECRET="CUSTOM_PRODUCTION_VNPAY_SECRET_999",
            **BASE_SETTINGS_KWARGS,
        )
    assert cfg.VNPAY_HASH_SECRET == "CUSTOM_PRODUCTION_VNPAY_SECRET_999"
    assert caught == []
