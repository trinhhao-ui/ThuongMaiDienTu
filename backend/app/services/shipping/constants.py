"""Constants and Vietnamese district normalization for 3PL shipping adapters."""

import re

from fastapi import HTTPException, status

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
    "binh tan": 1458,
    "hoc mon": 1459,
    "cu chi": 1460,
    "go vap": 1461,
    "phu nhuan": 1462,
    "binh thanh": 1463,
    "binh chanh": 1533,
    "nha be": 1534,
    "can gio": 1535,
    "thu duc": 3695,
}

HCMC_CITY_ALIASES: frozenset[str] = frozenset(
    {
        "",
        "tp hcm",
        "tphcm",
        "hcm",
        "ho chi minh",
        "tp ho chi minh",
        "thanh pho ho chi minh",
        "sai gon",
        "saigon",
    }
)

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
    text = re.sub(r"\b(tp\.?|thanh pho|quan\.?|huyen\.?|q\.?|h\.?)\b", " ", text)
    text = re.sub(r"[^a-z0-9]+", " ", text).strip()
    if text.isdigit():
        return f"quan {text}"
    return text


def normalize_city(raw: str | None) -> str:
    text = normalize_vietnamese_text(raw)
    return re.sub(r"[^a-z0-9]+", " ", text).strip()


def validate_hcmc_service_area(
    district: str,
    city: str | None = None,
    *,
    service_label: str = "Unopizza",
) -> str:
    """Validate district & city belong to supported HCMC delivery zone; return normalized district."""
    norm_city = normalize_city(city)
    if norm_city and norm_city not in HCMC_CITY_ALIASES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"{service_label} hiện chỉ hỗ trợ giao hàng trong khu vực TP.HCM (không hỗ trợ '{city}').",
        )
    norm_district = normalize_district(district)
    if norm_district not in GHN_DISTRICT_ID_MAP:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Quận/huyện '{district}' chưa nằm trong vùng hỗ trợ giao hàng của {service_label}.",
        )
    return norm_district


def resolve_ghn_district_id(district: str) -> int:
    norm = normalize_district(district)
    district_id = GHN_DISTRICT_ID_MAP.get(norm)
    if district_id is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Quận/huyện '{district}' chưa được hỗ trợ mã định tuyến GHN.",
        )
    return district_id
