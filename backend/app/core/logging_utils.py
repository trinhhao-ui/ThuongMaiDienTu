"""PII masking helpers and Vietnamese text normalization (Nghị định 13/2023/NĐ-CP)."""

import re
import unicodedata
from typing import Any

_PHONE_KEYS = frozenset(
    {
        "phone",
        "mobile",
        "to_phone",
        "from_phone",
        "customer_phone",
        "sender_phone",
        "driver_phone",
        "supplier_id",
        "to_mobile",
        "from_mobile",
    }
)
_ADDRESS_KEYS = frozenset(
    {"address", "to_address", "from_address", "address_line", "street"}
)
_NAME_KEYS = frozenset(
    {
        "recipient_name",
        "to_name",
        "customer_name",
        "email",
        "full_name",
        "driver_name",
        "supplier_name",
    }
)


def normalize_vietnamese_text(raw: str | None) -> str:
    """Strip Vietnamese diacritics and normalize whitespace for accent-insensitive matching."""
    if not raw:
        return ""
    text = raw.strip().lower().replace("đ", "d")
    text = unicodedata.normalize("NFKD", text)
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    return re.sub(r"\s+", " ", text).strip()


def mask_phone(phone: str | None) -> str:
    if not phone:
        return ""
    digits = phone.strip()
    if len(digits) <= 4:
        return "****"
    return f"{digits[:3]}****{digits[-2:]}"


def mask_address(address: str | None) -> str:
    if not address:
        return ""
    return "[REDACTED_ADDRESS]"


def redact_shipping_snapshot(snapshot: dict[str, Any] | None) -> dict[str, Any]:
    if not snapshot:
        return {}
    return {
        "district": snapshot.get("district", ""),
        "city": snapshot.get("city", ""),
        "phone": mask_phone(str(snapshot.get("phone", ""))),
        "address_line": mask_address(str(snapshot.get("address_line", ""))),
    }


def redact_pii_payload(data: Any) -> Any:
    """Recursively mask customer/driver PII fields before persisting 3PL logs."""
    if isinstance(data, dict):
        redacted: dict[str, Any] = {}
        for key, value in data.items():
            lower_key = str(key).lower()
            if lower_key in _PHONE_KEYS and value is not None:
                redacted[key] = mask_phone(str(value))
            elif lower_key in _ADDRESS_KEYS and value is not None:
                redacted[key] = mask_address(str(value))
            elif lower_key in _NAME_KEYS and value is not None:
                redacted[key] = "[REDACTED_NAME]"
            else:
                redacted[key] = redact_pii_payload(value)
        return redacted
    if isinstance(data, list):
        return [redact_pii_payload(item) for item in data]
    return data
