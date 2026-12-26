"""Constants and Vietnamese district normalization for 3PL shipping adapters."""

import re

from app.core.logging_utils import normalize_vietnamese_text
from app.models.shipping import CarrierStatus

GHN_DISTRICT_ID_MAP: dict[str, int] = {
    "quan 1": 1442,
    "quan 2": 1443,
    "quan 3": 1444,
    "quan 4": 1446,
    "quan 5": 1447,
    "quan 6": 1448,
    "quan 7": 1449,
    "quan 8": 1450,
    "quan 9": 1451,
    "quan 10": 1452,
    "quan 11": 1453,
    "quan 12": 1454,
    "tan binh": 1455,
    "tan phu": 1456,
    "binh thanh": 1463,
    "phu nhuan": 1462,
    "go vap": 1461,
    "thu duc": 3695,
    "binh tan": 1458,
}

CARRIER_STATUS_RANK: dict[CarrierStatus, int] = {
    CarrierStatus.CREATED: 0,
    CarrierStatus.ASSIGNING: 1,
    CarrierStatus.ACCEPTED: 2,
    CarrierStatus.PICKED_UP: 3,
    CarrierStatus.DELIVERING: 4,
    CarrierStatus.DELIVERY_FAILED: 4,
    CarrierStatus.DELIVERED: 5,
    CarrierStatus.CANCELLED: 5,
}
TERMINAL_CARRIER_STATUSES = {CarrierStatus.DELIVERED, CarrierStatus.CANCELLED}

OUTER_DISTRICTS: set[str] = {
    "thu duc",
    "quan 7",
    "quan 9",
    "quan 12",
    "binh tan",
    "binh chanh",
    "nha be",
    "hoc mon",
    "cu chi",
    "can gio",
}


def normalize_district(raw: str) -> str:
    """Normalize Vietnamese district names for reliable same/cross-district matching."""
    text = normalize_vietnamese_text(raw)
    text = re.sub(r"\b(tp\.?|thanh pho|quan\.?|huyen\.?|q\.?)\b", " ", text)
    text = re.sub(r"[^a-z0-9]+", " ", text).strip()
    if text.isdigit():
        return f"quan {text}"
    return text or "quan 1"


def resolve_ghn_district_id(district: str) -> int:
    norm = normalize_district(district)
    return GHN_DISTRICT_ID_MAP.get(norm, 1442)
