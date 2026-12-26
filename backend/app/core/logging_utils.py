"""PII masking helpers for application logs (Nghị định 13/2023/NĐ-CP compliance)."""

from typing import Any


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
