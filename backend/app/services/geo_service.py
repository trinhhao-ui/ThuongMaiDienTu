"""
Real Geocoding (OpenStreetMap Nominatim + Photon) & Haversine Delivery Radius Engine.
Enforces UnoPizza's 10.0 km delivery radius consistently across quote checks & checkout.
"""

from __future__ import annotations

import json
import math
import re
import time
import urllib.parse
import urllib.request
from dataclasses import dataclass
from typing import Any

from sqlmodel import Session, select

from app.models.store import Store, StoreStatus

MAX_DELIVERY_RADIUS_KM = 10.0
OUT_OF_RANGE_MESSAGE = (
    "Rất tiếc! Địa chỉ giao hàng của bạn nằm ngoài phạm vi phục vụ của chi nhánh này. "
    "UnoPizza chỉ hỗ trợ giao hàng trong bán kính 10 km."
)

# In-memory TTL cache for geocoding lookups: query_key -> (lat, lng, display_name, expires_at)
_GEOCODE_CACHE: dict[str, tuple[float, float, str, float]] = {}
_CACHE_TTL_SECONDS = 3600.0  # 1 hour


@dataclass
class SuggestedStoreInfo:
    store_id: str
    store_name: str
    store_address: str
    distance_km: float


@dataclass
class DistanceCheckResult:
    store_id: str
    store_name: str
    store_address: str
    store_lat: float
    store_lng: float
    customer_address: str
    customer_lat: float
    customer_lng: float
    distance_km: float
    max_radius_km: float
    is_deliverable: bool
    method: str
    message: str
    suggested_stores: list[SuggestedStoreInfo]


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Calculate great-circle distance between two WGS84 coordinates in kilometers."""
    r = 6371.0088  # Mean Earth radius in km
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lng2 - lng1)
    a = (
        math.sin(dphi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2.0) ** 2
    )
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))
    return r * c


def _normalize_city(city: str) -> str:
    c = city.strip()
    lower = c.lower()
    if lower in {"tp.hcm", "tphcm", "hcm", "tp hcm", "sài gòn", "sai gon", "hồ chí minh", "ho chi minh"}:
        return "Ho Chi Minh City"
    return c


def _strip_house_number(address_line: str) -> str:
    return re.sub(r"^\s*\d+[A-Za-z0-9/\-]*\s+", "", address_line.strip()).strip()


def _query_nominatim(query: str) -> tuple[float, float, str] | None:
    params = urllib.parse.urlencode(
        {"q": query, "format": "json", "limit": 1, "countrycodes": "vn"}
    )
    req = urllib.request.Request(
        f"https://nominatim.openstreetmap.org/search?{params}",
        headers={"User-Agent": "UnoPizzaDelivery/1.0 (contact@unopizza.vn)"},
    )
    try:
        with urllib.request.urlopen(req, timeout=6) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            if isinstance(data, list) and data:
                return (
                    float(data[0]["lat"]),
                    float(data[0]["lon"]),
                    str(data[0].get("display_name") or query),
                )
    except Exception:
        return None
    return None


def _query_photon(query: str) -> tuple[float, float, str] | None:
    params = urllib.parse.urlencode({"q": query, "limit": 3})
    req = urllib.request.Request(
        f"https://photon.komoot.io/api/?{params}",
        headers={"User-Agent": "UnoPizzaDelivery/1.0 (contact@unopizza.vn)"},
    )
    try:
        with urllib.request.urlopen(req, timeout=6) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            feats = data.get("features") or []
            for feat in feats:
                props = feat.get("properties") or {}
                if str(props.get("countrycode") or "").upper() in {"VN", ""}:
                    coords = feat.get("geometry", {}).get("coordinates")
                    if isinstance(coords, list) and len(coords) >= 2:
                        lng, lat = float(coords[0]), float(coords[1])
                        # Sanity check Vietnam bounding box (8.0..23.5 N, 102.0..110.0 E)
                        if 8.0 <= lat <= 23.5 and 102.0 <= lng <= 110.0:
                            label = ", ".join(
                                str(props.get(k))
                                for k in ("name", "street", "district", "city", "state")
                                if props.get(k)
                            )
                            return (lat, lng, label or query)
    except Exception:
        return None
    return None


def geocode_address(
    address_line: str,
    district: str,
    city: str = "TP.HCM",
) -> tuple[float, float, str] | None:
    """Resolve a Vietnamese street address into real (lat, lng, matched_label) via OSM Geocoding."""
    clean_line = (address_line or "").strip()
    clean_dist = (district or "").strip()
    norm_city = _normalize_city(city or "TP.HCM")

    cache_key = f"{clean_line.lower()}|{clean_dist.lower()}|{norm_city.lower()}"
    cached = _GEOCODE_CACHE.get(cache_key)
    now = time.monotonic()
    if cached and cached[3] > now:
        return cached[0], cached[1], cached[2]

    # Build progressively broader real geocoding candidates (exact -> street -> district)
    candidates: list[str] = []
    if clean_line and clean_dist:
        candidates.append(f"{clean_line}, {clean_dist}, {norm_city}, Vietnam")
        street_only = _strip_house_number(clean_line)
        if street_only and street_only.lower() != clean_line.lower():
            candidates.append(f"{street_only}, {clean_dist}, {norm_city}, Vietnam")
    elif clean_line:
        candidates.append(f"{clean_line}, {norm_city}, Vietnam")

    if clean_dist:
        candidates.append(f"{clean_dist}, {norm_city}, Vietnam")

    # Try Photon first (fast, no 1req/sec throttle) then Nominatim
    for q in candidates:
        res = _query_photon(q)
        if res is not None:
            _GEOCODE_CACHE[cache_key] = (res[0], res[1], res[2], now + _CACHE_TTL_SECONDS)
            return res

    for q in candidates:
        res = _query_nominatim(q)
        if res is not None:
            _GEOCODE_CACHE[cache_key] = (res[0], res[1], res[2], now + _CACHE_TTL_SECONDS)
            return res

    return None


def resolve_store_coordinates(session: Session, store: Store) -> tuple[float, float]:
    """Return store's real (latitude, longitude), geocoding & caching in DB if missing."""
    if store.latitude is not None and store.longitude is not None:
        return float(store.latitude), float(store.longitude)

    geo = geocode_address(store.address, store.district, "TP.HCM")
    if geo is None:
        raise ValueError(
            f"Không thể xác định tọa độ của chi nhánh '{store.name}'. Vui lòng liên hệ quản trị viên."
        )
    store.latitude, store.longitude = geo[0], geo[1]
    session.add(store)
    session.commit()
    return float(store.latitude), float(store.longitude)


def evaluate_delivery_distance(
    session: Session,
    *,
    store: Store,
    address_line: str,
    district: str,
    city: str = "TP.HCM",
) -> DistanceCheckResult:
    """Compute real Haversine distance between a store and a customer's shipping address."""
    store_lat, store_lng = resolve_store_coordinates(session, store)
    geo = geocode_address(address_line, district, city)
    if geo is None:
        raise ValueError(
            "Không thể xác định tọa độ địa chỉ giao hàng. Vui lòng nhập rõ số nhà, tên đường, quận/huyện và tỉnh/thành phố."
        )

    cust_lat, cust_lng, _ = geo
    raw_dist = haversine_km(store_lat, store_lng, cust_lat, cust_lng)
    dist_km = round(raw_dist, 2)
    is_deliverable = raw_dist <= MAX_DELIVERY_RADIUS_KM + 1e-6

    # Always compute nearby alternative branches when out of range
    suggested: list[SuggestedStoreInfo] = []
    if not is_deliverable:
        other_stores = session.exec(
            select(Store).where(
                Store.status == StoreStatus.APPROVED,
                Store.id != store.id,
            )
        ).all()
        for st in other_stores:
            if st.latitude is None or st.longitude is None:
                continue
            d_alt = haversine_km(float(st.latitude), float(st.longitude), cust_lat, cust_lng)
            if d_alt <= MAX_DELIVERY_RADIUS_KM + 1e-6:
                suggested.append(
                    SuggestedStoreInfo(
                        store_id=str(st.id),
                        store_name=st.name,
                        store_address=f"{st.address}, {st.district}",
                        distance_km=round(d_alt, 2),
                    )
                )
        suggested.sort(key=lambda x: x.distance_km)

    full_customer_addr = ", ".join(
        p for p in (address_line.strip(), district.strip(), city.strip()) if p
    )
    msg = (
        f"Địa chỉ nằm trong phạm vi giao hàng ({dist_km:.2f} km ≤ {MAX_DELIVERY_RADIUS_KM:.0f} km)."
        if is_deliverable
        else OUT_OF_RANGE_MESSAGE
    )

    return DistanceCheckResult(
        store_id=str(store.id),
        store_name=store.name,
        store_address=f"{store.address}, {store.district}",
        store_lat=store_lat,
        store_lng=store_lng,
        customer_address=full_customer_addr,
        customer_lat=cust_lat,
        customer_lng=cust_lng,
        distance_km=dist_km,
        max_radius_km=MAX_DELIVERY_RADIUS_KM,
        is_deliverable=is_deliverable,
        method="HAVERSINE",
        message=msg,
        suggested_stores=suggested,
    )


def distance_result_to_dict(res: DistanceCheckResult) -> dict[str, Any]:
    return {
        "store_id": res.store_id,
        "store_name": res.store_name,
        "store_address": res.store_address,
        "store_lat": res.store_lat,
        "store_lng": res.store_lng,
        "customer_address": res.customer_address,
        "customer_lat": res.customer_lat,
        "customer_lng": res.customer_lng,
        "distance_km": res.distance_km,
        "max_radius_km": res.max_radius_km,
        "is_deliverable": res.is_deliverable,
        "method": res.method,
        "message": res.message,
        "suggested_stores": [
            {
                "store_id": s.store_id,
                "store_name": s.store_name,
                "store_address": s.store_address,
                "distance_km": s.distance_km,
            }
            for s in res.suggested_stores
        ],
    }
