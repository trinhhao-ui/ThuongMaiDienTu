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
from collections import OrderedDict
from dataclasses import dataclass
from threading import Lock
from typing import Any

from sqlmodel import Session, select

from app.core.config import settings
from app.core.db import engine
from app.models.store import Store, StoreStatus

MAX_DELIVERY_RADIUS_KM = 10.0
OUT_OF_RANGE_MESSAGE = (
    "Rất tiếc! Địa chỉ giao hàng của bạn nằm ngoài phạm vi phục vụ của chi nhánh này. "
    "UnoPizza chỉ hỗ trợ giao hàng trong bán kính 10 km."
)

# Bounded thread-safe TTL cache for geocoding lookups: query_key -> (lat, lng, display_name, expires_at)
_GEOCODE_CACHE: OrderedDict[str, tuple[float, float, str, float]] = OrderedDict()
_GEOCODE_LOCK = Lock()
_GEOCODE_CACHE_MAX_SIZE = 2000
_CACHE_TTL_SECONDS = 3600.0  # 1 hour

# Deterministic HCMC district centroids used only when offline/mock shipping is enabled
# or external OSM geocoders are unreachable.
_HCMC_DISTRICT_CENTROIDS: dict[str, tuple[float, float]] = {
    "quan 1": (10.7756, 106.7019),
    "q1": (10.7756, 106.7019),
    "quan 2": (10.7872, 106.7498),
    "quan 3": (10.7844, 106.6844),
    "q3": (10.7844, 106.6844),
    "quan 4": (10.7578, 106.7013),
    "quan 5": (10.7540, 106.6634),
    "quan 6": (10.7481, 106.6352),
    "quan 7": (10.7340, 106.7218),
    "q7": (10.7340, 106.7218),
    "quan 8": (10.7241, 106.6286),
    "quan 9": (10.8428, 106.8287),
    "quan 10": (10.7746, 106.6679),
    "quan 11": (10.7629, 106.6501),
    "quan 12": (10.8672, 106.6413),
    "binh thanh": (10.8106, 106.7091),
    "tan binh": (10.8015, 106.6526),
    "tan phu": (10.7901, 106.6282),
    "phu nhuan": (10.7992, 106.6803),
    "go vap": (10.8387, 106.6653),
    "binh tan": (10.7652, 106.6038),
    "thu duc": (10.8494, 106.7537),
    "tp. thu duc": (10.8494, 106.7537),
    "nha be": (10.6953, 106.7049),
    "binh chanh": (10.6874, 106.5939),
    "hoc mon": (10.8837, 106.5955),
    "cu chi": (11.0067, 106.5132),
    "can gio": (10.4112, 106.9547),
}


def _strip_vn_accents(text: str) -> str:
    import unicodedata

    nfkd = unicodedata.normalize("NFKD", text.replace("đ", "d").replace("Đ", "D"))
    return "".join(ch for ch in nfkd if not unicodedata.combining(ch)).lower().strip()


def _fallback_district_centroid(district: str) -> tuple[float, float, str] | None:
    norm = _strip_vn_accents(district)
    for prefix in ("huyen ", "thanh pho ", "tp ", "tp. "):
        if norm.startswith(prefix):
            norm = norm[len(prefix) :].strip()
    coords = _HCMC_DISTRICT_CENTROIDS.get(norm)
    if coords:
        return coords[0], coords[1], district
    for key, val in _HCMC_DISTRICT_CENTROIDS.items():
        if key in norm:
            return val[0], val[1], district
    return None


def _cache_get(cache_key: str, now: float) -> tuple[float, float, str] | None:
    with _GEOCODE_LOCK:
        cached = _GEOCODE_CACHE.get(cache_key)
        if cached is not None:
            if cached[3] > now:
                _GEOCODE_CACHE.move_to_end(cache_key)
                return cached[0], cached[1], cached[2]
            _GEOCODE_CACHE.pop(cache_key, None)
    return None


def _cache_set(cache_key: str, res: tuple[float, float, str], now: float) -> None:
    with _GEOCODE_LOCK:
        _GEOCODE_CACHE[cache_key] = (res[0], res[1], res[2], now + _CACHE_TTL_SECONDS)
        _GEOCODE_CACHE.move_to_end(cache_key)
        while len(_GEOCODE_CACHE) > _GEOCODE_CACHE_MAX_SIZE:
            _GEOCODE_CACHE.popitem(last=False)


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
    now = time.monotonic()
    cached = _cache_get(cache_key, now)
    if cached is not None:
        return cached

    # Fast deterministic fallback in offline/mock-shipping mode to avoid blocking tests
    # on external OSM network calls while still enforcing real Haversine distance.
    if settings.ENABLE_MOCK_SHIPPING:
        fb = _fallback_district_centroid(clean_dist)
        if fb is not None:
            _cache_set(cache_key, fb, now)
            return fb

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
            _cache_set(cache_key, res, now)
            return res

    for q in candidates:
        res = _query_nominatim(q)
        if res is not None:
            _cache_set(cache_key, res, now)
            return res

    # Last-resort HCMC centroid fallback if external OSM APIs are down
    fb = _fallback_district_centroid(clean_dist)
    if fb is not None:
        _cache_set(cache_key, fb, now)
        return fb

    return None


def resolve_store_coordinates(_session: Session, store: Store) -> tuple[float, float]:
    """Return store's real (latitude, longitude) without committing the caller's transaction."""
    if store.latitude is not None and store.longitude is not None:
        return float(store.latitude), float(store.longitude)

    store_city = getattr(store, "city", None) or "TP.HCM"
    geo = geocode_address(store.address, store.district, store_city)
    if geo is None:
        raise ValueError(
            f"Không thể xác định tọa độ của chi nhánh '{store.name}'. Vui lòng liên hệ quản trị viên."
        )
    lat, lng = float(geo[0]), float(geo[1])
    store.latitude, store.longitude = lat, lng
    # Persist asynchronously in an isolated short session so caller's TX/FOR UPDATE locks are untouched.
    try:
        with Session(engine) as isolated:
            db_store = isolated.get(Store, store.id)
            if db_store is not None and (
                db_store.latitude is None or db_store.longitude is None
            ):
                db_store.latitude = lat
                db_store.longitude = lng
                isolated.add(db_store)
                isolated.commit()
    except Exception:
        pass
    return lat, lng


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


def find_nearest_branch(
    session: Session,
    *,
    address_line: str,
    district: str,
    city: str = "TP.HCM",
) -> dict[str, Any]:
    """Auto-route a customer's delivery address to the closest open APPROVED UnoPizza branch."""
    geo = geocode_address(address_line, district, city)
    if geo is None:
        raise ValueError(
            "Không thể xác định tọa độ địa chỉ giao hàng. Vui lòng nhập rõ số nhà, tên đường và quận/huyện."
        )
    cust_lat, cust_lng, _ = geo

    stores = list(
        session.exec(
            select(Store).where(
                Store.status == StoreStatus.APPROVED,
                Store.is_accepting_orders == True,  # noqa: E712
            )
        ).all()
    )
    if not stores:
        stores = list(
            session.exec(select(Store).where(Store.status == StoreStatus.APPROVED)).all()
        )
    if not stores:
        raise ValueError("Hiện chưa có chi nhánh UnoPizza nào đang hoạt động.")

    ranked: list[tuple[float, Store]] = []
    for st in stores:
        try:
            slat, slng = resolve_store_coordinates(session, st)
        except ValueError:
            continue
        dist = haversine_km(slat, slng, cust_lat, cust_lng)
        ranked.append((round(dist, 2), st))

    if not ranked:
        raise ValueError("Không thể xác định tọa độ các chi nhánh UnoPizza.")

    ranked.sort(key=lambda item: item[0])
    best_dist, best_store = ranked[0]
    is_deliverable = best_dist <= MAX_DELIVERY_RADIUS_KM + 1e-6
    alternatives = [
        {
            "store_id": str(st.id),
            "store_name": st.name,
            "store_address": f"{st.address}, {st.district}",
            "distance_km": d,
        }
        for d, st in ranked[1:4]
    ]
    msg = (
        f"Tự động chọn bếp gần nhất: {best_store.name} ({best_dist:.1f} km)."
        if is_deliverable
        else f"Chi nhánh gần nhất là {best_store.name} ({best_dist:.1f} km > {MAX_DELIVERY_RADIUS_KM:.0f} km). {OUT_OF_RANGE_MESSAGE}"
    )
    return {
        "store_id": str(best_store.id),
        "store_name": best_store.name,
        "store_address": f"{best_store.address}, {best_store.district}",
        "store_district": best_store.district,
        "distance_km": best_dist,
        "max_radius_km": MAX_DELIVERY_RADIUS_KM,
        "is_deliverable": is_deliverable,
        "message": msg,
        "alternatives": alternatives,
    }
