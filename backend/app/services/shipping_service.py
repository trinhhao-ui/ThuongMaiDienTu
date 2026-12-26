import hmac
import logging
import re
import secrets
import unicodedata
import uuid
from abc import ABC, abstractmethod
from typing import Any

import httpx
from fastapi import HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, col, select

from app.core.config import settings
from app.core.logging_utils import redact_pii_payload, redact_shipping_snapshot
from app.models.catalog import FulfillmentType, Product
from app.models.order import (
    Order,
    OrderItem,
    OrderStatus,
    PaymentMethod,
    SubOrder,
)
from app.models.shipping import (
    CarrierStatus,
    Shipment,
    ShipmentWebhookLog,
    ShippingCarrier,
    ShippingQuoteResponse,
    WebhookAckResponse,
)
from app.models.store import Store
from app.models.user import User, UserRole, get_datetime_utc
from app.services.state_machine import (
    maybe_settle_cod_order,
    restore_cancelled_sub_order_resources,
)

logger = logging.getLogger(__name__)

# HCMC district codes for GHN v2 Sandbox API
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

_CARRIER_STATUS_RANK: dict[CarrierStatus, int] = {
    CarrierStatus.CREATED: 0,
    CarrierStatus.ASSIGNING: 1,
    CarrierStatus.ACCEPTED: 2,
    CarrierStatus.PICKED_UP: 3,
    CarrierStatus.DELIVERING: 4,
    CarrierStatus.DELIVERED: 5,
    CarrierStatus.CANCELLED: 5,
}
_TERMINAL_CARRIER_STATUSES = {CarrierStatus.DELIVERED, CarrierStatus.CANCELLED}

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
    text = raw.strip().lower().replace("đ", "d")
    text = unicodedata.normalize("NFKD", text)
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    text = re.sub(r"\b(tp\.?|thanh pho|quan\.?|huyen\.?|q\.?)\b", " ", text)
    text = re.sub(r"[^a-z0-9]+", " ", text).strip()
    if text.isdigit():
        return f"quan {text}"
    return text or "quan 1"


def resolve_ghn_district_id(district: str) -> int:
    norm = normalize_district(district)
    return GHN_DISTRICT_ID_MAP.get(norm, 1442)


class CarrierAdapter(ABC):
    carrier: ShippingCarrier
    service_code: str

    @abstractmethod
    def quote(
        self, store: Store, to_district: str, weight_grams: int
    ) -> ShippingQuoteResponse:
        ...

    @abstractmethod
    def create_shipment(
        self,
        store: Store,
        order: Order,
        sub_order: SubOrder,
        weight_grams: int,
    ) -> dict[str, Any]:
        ...

    @abstractmethod
    def map_webhook_status(self, raw_status: str) -> CarrierStatus:
        ...


class AhaMoveAdapter(CarrierAdapter):
    """AhaMove Staging API v3 adapter (INSTANT hot pizza delivery, SGN-BIKE)."""

    carrier = ShippingCarrier.AHAMOVE
    service_code = "SGN-BIKE"

    def _simulate_quote(
        self, store: Store, to_district: str
    ) -> ShippingQuoteResponse:
        from_d = normalize_district(store.district)
        to_d = normalize_district(to_district)
        if from_d == to_d:
            fee = 18_000
            eta = 22
            breakdown = f"AhaMove SGN-BIKE cùng khu vực ({store.district}): 18.000 ₫"
        elif from_d in OUTER_DISTRICTS or to_d in OUTER_DISTRICTS:
            fee = 35_000
            eta = 40
            breakdown = (
                f"AhaMove SGN-BIKE ngoại thành ({store.district} → {to_district}): 35.000 ₫"
            )
        else:
            fee = 25_000
            eta = 30
            breakdown = (
                f"AhaMove SGN-BIKE liên quận ({store.district} → {to_district}): 25.000 ₫"
            )
        return ShippingQuoteResponse(
            carrier=self.carrier,
            service_code=self.service_code,
            shipping_fee=fee,
            eta_minutes=eta,
            is_mock=True,
            breakdown=breakdown,
        )

    def quote(
        self, store: Store, to_district: str, weight_grams: int
    ) -> ShippingQuoteResponse:
        _ = weight_grams
        if settings.AHAMOVE_TOKEN:
            try:
                url = f"{settings.AHAMOVE_API_URL.rstrip('/')}/v3/orders/estimates"
                payload = {
                    "order_time": 0,
                    "service_id": self.service_code,
                    "path": [
                        {"address": f"{store.address}, {store.district}, TP.HCM"},
                        {"address": f"{to_district}, TP.HCM"},
                    ],
                }
                with httpx.Client(timeout=6.0) as client:
                    resp = client.post(
                        url,
                        json=payload,
                        headers={"Authorization": f"Bearer {settings.AHAMOVE_TOKEN}"},
                    )
                    resp.raise_for_status()
                    data = resp.json()
                    total_fee = int(
                        data.get("total_fee")
                        or data.get("total_pay")
                        or data.get("distance_fee", 25_000)
                    )
                    eta = max(15, int(data.get("duration", 1800)) // 60)
                    return ShippingQuoteResponse(
                        carrier=self.carrier,
                        service_code=self.service_code,
                        shipping_fee=max(0, total_fee),
                        eta_minutes=eta,
                        is_mock=False,
                        breakdown=f"AhaMove Staging v3 ({self.service_code}): {total_fee:,} ₫",
                    )
            except Exception as exc:
                logger.warning("AhaMove estimate call failed: %s", exc)
                if not settings.ENABLE_MOCK_SHIPPING:
                    raise HTTPException(
                        status_code=status.HTTP_502_BAD_GATEWAY,
                        detail="AhaMove estimate API unavailable",
                    )
        if not settings.ENABLE_MOCK_SHIPPING:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="AhaMove API token is not configured and mock shipping is disabled",
            )
        return self._simulate_quote(store, to_district)

    def create_shipment(
        self,
        store: Store,
        order: Order,
        sub_order: SubOrder,
        weight_grams: int,
    ) -> dict[str, Any]:
        snap = order.shipping_address_snapshot or {}
        to_district = str(snap.get("district", store.district))
        quote = self.quote(store, to_district, weight_grams)
        cod_amount = (
            sub_order.customer_paid
            if order.payment_method == PaymentMethod.COD
            else 0
        )

        if settings.AHAMOVE_TOKEN:
            try:
                url = f"{settings.AHAMOVE_API_URL.rstrip('/')}/v3/orders"
                payload = {
                    "order_time": 0,
                    "service_id": self.service_code,
                    "payment_method": "CASH" if cod_amount > 0 else "BALANCE",
                    "path": [
                        {
                            "address": f"{store.address}, {store.district}, TP.HCM",
                            "name": store.name,
                            "mobile": "0901110001",
                        },
                        {
                            "address": f"{snap.get('address_line', '')}, {to_district}, {snap.get('city', 'TP.HCM')}",
                            "name": str(snap.get("recipient_name", "Customer")),
                            "mobile": str(snap.get("phone", "0900000000")),
                            "cod": cod_amount,
                        },
                    ],
                    "remarks": f"Unopizza INSTANT SubOrder {str(sub_order.id)[:8]}",
                }
                with httpx.Client(timeout=8.0) as client:
                    resp = client.post(
                        url,
                        json=payload,
                        headers={"Authorization": f"Bearer {settings.AHAMOVE_TOKEN}"},
                    )
                    resp.raise_for_status()
                    data = resp.json()
                    order_id = str(data.get("order_id") or data.get("_id") or f"AHA-{secrets.token_hex(4).upper()}")
                    return {
                        "carrier": self.carrier,
                        "service_code": self.service_code,
                        "tracking_code": order_id,
                        "carrier_order_id": order_id,
                        "carrier_status": CarrierStatus.ASSIGNING,
                        "shipping_fee": sub_order.shipping_fee or quote.shipping_fee,
                        "eta_minutes": quote.eta_minutes,
                        "driver_name": data.get("supplier_name"),
                        "driver_phone": data.get("supplier_id"),
                        "tracking_url": data.get("shared_link")
                        or f"https://track.ahamove.com/{order_id}",
                        "is_mock": False,
                        "raw_response": data,
                    }
            except Exception as exc:
                logger.warning("AhaMove create order failed: %s", exc)
                if not settings.ENABLE_MOCK_SHIPPING:
                    raise HTTPException(
                        status_code=status.HTTP_502_BAD_GATEWAY,
                        detail="AhaMove order creation API unavailable",
                    )

        if not settings.ENABLE_MOCK_SHIPPING:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="AhaMove API token is not configured and mock shipping is disabled",
            )

        tracking_code = f"AHA-{secrets.token_hex(4).upper()}"
        return {
            "carrier": self.carrier,
            "service_code": self.service_code,
            "tracking_code": tracking_code,
            "carrier_order_id": f"AHM{secrets.token_hex(5).upper()}",
            "carrier_status": CarrierStatus.ACCEPTED,
            "shipping_fee": sub_order.shipping_fee or quote.shipping_fee,
            "eta_minutes": quote.eta_minutes,
            "driver_name": "Nguyễn Văn Tài (AhaMove)",
            "driver_phone": "0909 456 789",
            "tracking_url": f"https://track.ahamove.com/{tracking_code}",
            "is_mock": True,
            "raw_response": {
                "simulator": "ahamove_v3",
                "service_id": self.service_code,
                "tracking_code": tracking_code,
                "cod": cod_amount,
                "eta_minutes": quote.eta_minutes,
            },
        }

    def map_webhook_status(self, raw_status: str) -> CarrierStatus:
        norm = raw_status.strip().upper()
        mapping: dict[str, CarrierStatus] = {
            "CREATED": CarrierStatus.CREATED,
            "IDLE": CarrierStatus.ASSIGNING,
            "ASSIGNING": CarrierStatus.ASSIGNING,
            "ACCEPTED": CarrierStatus.ACCEPTED,
            "PICKED_UP": CarrierStatus.PICKED_UP,
            "IN PROCESS": CarrierStatus.DELIVERING,
            "IN_PROCESS": CarrierStatus.DELIVERING,
            "DELIVERING": CarrierStatus.DELIVERING,
            "COMPLETED": CarrierStatus.DELIVERED,
            "DELIVERED": CarrierStatus.DELIVERED,
            "CANCELLED": CarrierStatus.CANCELLED,
            "CANCELED": CarrierStatus.CANCELLED,
            "RETURNED": CarrierStatus.CANCELLED,
        }
        if norm not in mapping:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Unsupported AhaMove webhook status: {raw_status}",
            )
        return mapping[norm]


class GHNAdapter(CarrierAdapter):
    """GHN Staging API v2 adapter (STANDARD DIY kits & ingredients, service_type_id=2)."""

    carrier = ShippingCarrier.GHN
    service_code = "GHN-STANDARD"

    def _simulate_quote(
        self, store: Store, to_district: str, weight_grams: int
    ) -> ShippingQuoteResponse:
        from_d = normalize_district(store.district)
        to_d = normalize_district(to_district)
        if from_d == to_d:
            base_fee = 25_000
            eta = 720  # 12h
            zone_label = f"cùng quận ({store.district})"
        elif from_d in OUTER_DISTRICTS or to_d in OUTER_DISTRICTS:
            base_fee = 35_000
            eta = 1440  # 24h
            zone_label = f"ngoại thành ({store.district} → {to_district})"
        else:
            base_fee = 30_000
            eta = 1440
            zone_label = f"nội thành ({store.district} → {to_district})"

        # Extra 3.000 VND per 500g above 1.000g
        extra_blocks = max(0, (weight_grams - 1000 + 499) // 500)
        weight_surcharge = extra_blocks * 3_000
        total = base_fee + weight_surcharge
        breakdown = (
            f"GHN Chuẩn {zone_label} ({weight_grams}g): {total:,} ₫"
            if weight_surcharge == 0
            else f"GHN Chuẩn {zone_label} ({weight_grams}g, phụ phí cân nặng +{weight_surcharge:,} ₫): {total:,} ₫"
        )
        return ShippingQuoteResponse(
            carrier=self.carrier,
            service_code=self.service_code,
            shipping_fee=total,
            eta_minutes=eta,
            is_mock=True,
            breakdown=breakdown,
        )

    def quote(
        self, store: Store, to_district: str, weight_grams: int
    ) -> ShippingQuoteResponse:
        safe_weight = max(100, weight_grams)
        if settings.GHN_TOKEN and settings.GHN_SHOP_ID:
            try:
                url = f"{settings.GHN_API_URL.rstrip('/')}/v2/shipping-order/fee"
                payload = {
                    "service_type_id": 2,
                    "from_district_id": resolve_ghn_district_id(store.district),
                    "to_district_id": resolve_ghn_district_id(to_district),
                    "weight": safe_weight,
                    "length": 25,
                    "width": 25,
                    "height": 12,
                }
                with httpx.Client(timeout=6.0) as client:
                    resp = client.post(
                        url,
                        json=payload,
                        headers={
                            "Token": settings.GHN_TOKEN,
                            "ShopId": str(settings.GHN_SHOP_ID),
                        },
                    )
                    resp.raise_for_status()
                    body = resp.json()
                    total_fee = int((body.get("data") or {}).get("total", 25_000))
                    return ShippingQuoteResponse(
                        carrier=self.carrier,
                        service_code=self.service_code,
                        shipping_fee=max(0, total_fee),
                        eta_minutes=1440,
                        is_mock=False,
                        breakdown=f"GHN Staging v2 (service_type_id=2, {safe_weight}g): {total_fee:,} ₫",
                    )
            except Exception as exc:
                logger.warning("GHN fee call failed: %s", exc)
                if not settings.ENABLE_MOCK_SHIPPING:
                    raise HTTPException(
                        status_code=status.HTTP_502_BAD_GATEWAY,
                        detail="GHN shipping fee API unavailable",
                    )
        if not settings.ENABLE_MOCK_SHIPPING:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="GHN credentials are not configured and mock shipping is disabled",
            )
        return self._simulate_quote(store, to_district, safe_weight)

    def create_shipment(
        self,
        store: Store,
        order: Order,
        sub_order: SubOrder,
        weight_grams: int,
    ) -> dict[str, Any]:
        snap = order.shipping_address_snapshot or {}
        to_district = str(snap.get("district", store.district))
        safe_weight = max(100, weight_grams)
        quote = self.quote(store, to_district, safe_weight)
        cod_amount = (
            sub_order.customer_paid
            if order.payment_method == PaymentMethod.COD
            else 0
        )

        if settings.GHN_TOKEN and settings.GHN_SHOP_ID:
            try:
                url = f"{settings.GHN_API_URL.rstrip('/')}/v2/shipping-order/create"
                payload = {
                    "payment_type_id": 2,
                    "note": f"Unopizza DIY SubOrder {str(sub_order.id)[:8]}",
                    "required_note": "KHONGCHOXEMHANG",
                    "to_name": str(snap.get("recipient_name", "Customer")),
                    "to_phone": str(snap.get("phone", "0900000000")),
                    "to_address": f"{snap.get('address_line', '')}, {to_district}, {snap.get('city', 'TP.HCM')}",
                    "to_district_id": resolve_ghn_district_id(to_district),
                    "cod_amount": cod_amount,
                    "weight": safe_weight,
                    "length": 25,
                    "width": 25,
                    "height": 12,
                    "service_type_id": 2,
                }
                with httpx.Client(timeout=8.0) as client:
                    resp = client.post(
                        url,
                        json=payload,
                        headers={
                            "Token": settings.GHN_TOKEN,
                            "ShopId": str(settings.GHN_SHOP_ID),
                        },
                    )
                    resp.raise_for_status()
                    body = resp.json()
                    data = body.get("data") or {}
                    order_code = str(
                        data.get("order_code") or f"GHN-{secrets.token_hex(4).upper()}"
                    )
                    return {
                        "carrier": self.carrier,
                        "service_code": self.service_code,
                        "tracking_code": order_code,
                        "carrier_order_id": order_code,
                        "carrier_status": CarrierStatus.CREATED,
                        "shipping_fee": sub_order.shipping_fee or quote.shipping_fee,
                        "eta_minutes": quote.eta_minutes,
                        "driver_name": "Bưu tá GHN",
                        "driver_phone": "1900 636 677",
                        "tracking_url": f"https://donhang.ghn.vn/?order_code={order_code}",
                        "is_mock": False,
                        "raw_response": body,
                    }
            except Exception as exc:
                logger.warning("GHN create order failed: %s", exc)
                if not settings.ENABLE_MOCK_SHIPPING:
                    raise HTTPException(
                        status_code=status.HTTP_502_BAD_GATEWAY,
                        detail="GHN order creation API unavailable",
                    )

        if not settings.ENABLE_MOCK_SHIPPING:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="GHN credentials are not configured and mock shipping is disabled",
            )

        tracking_code = f"GHN-{secrets.token_hex(4).upper()}"
        return {
            "carrier": self.carrier,
            "service_code": self.service_code,
            "tracking_code": tracking_code,
            "carrier_order_id": f"GHN{secrets.token_hex(5).upper()}",
            "carrier_status": CarrierStatus.CREATED,
            "shipping_fee": sub_order.shipping_fee or quote.shipping_fee,
            "eta_minutes": quote.eta_minutes,
            "driver_name": "Trần Quốc Bảo (Bưu tá GHN)",
            "driver_phone": "1900 636 677",
            "tracking_url": f"https://donhang.ghn.vn/?order_code={tracking_code}",
            "is_mock": True,
            "raw_response": {
                "simulator": "ghn_v2",
                "service_type_id": 2,
                "order_code": tracking_code,
                "weight": safe_weight,
                "cod_amount": cod_amount,
            },
        }

    def map_webhook_status(self, raw_status: str) -> CarrierStatus:
        norm = raw_status.strip().lower()
        mapping: dict[str, CarrierStatus] = {
            "created": CarrierStatus.CREATED,
            "ready_to_pick": CarrierStatus.CREATED,
            "assigning": CarrierStatus.ASSIGNING,
            "accepted": CarrierStatus.ACCEPTED,
            "picking": CarrierStatus.PICKED_UP,
            "picked": CarrierStatus.PICKED_UP,
            "picked_up": CarrierStatus.PICKED_UP,
            "storing": CarrierStatus.DELIVERING,
            "transporting": CarrierStatus.DELIVERING,
            "sorting": CarrierStatus.DELIVERING,
            "delivering": CarrierStatus.DELIVERING,
            "delivered": CarrierStatus.DELIVERED,
            "completed": CarrierStatus.DELIVERED,
            "cancel": CarrierStatus.CANCELLED,
            "cancelled": CarrierStatus.CANCELLED,
            "canceled": CarrierStatus.CANCELLED,
            "delivery_fail": CarrierStatus.CANCELLED,
            "return": CarrierStatus.CANCELLED,
            "returned": CarrierStatus.CANCELLED,
        }
        if norm not in mapping:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Unsupported GHN webhook status: {raw_status}",
            )
        return mapping[norm]


def get_adapter_for_fulfillment(fulfillment_type: FulfillmentType) -> CarrierAdapter:
    if fulfillment_type == FulfillmentType.INSTANT:
        return AhaMoveAdapter()
    return GHNAdapter()


def get_adapter_for_carrier(carrier: ShippingCarrier) -> CarrierAdapter:
    if carrier == ShippingCarrier.AHAMOVE:
        return AhaMoveAdapter()
    return GHNAdapter()


def quote_shipping_fee(
    store: Store,
    to_district: str,
    fulfillment_type: FulfillmentType,
    weight_grams: int = 500,
) -> ShippingQuoteResponse:
    adapter = get_adapter_for_fulfillment(fulfillment_type)
    return adapter.quote(store, to_district, weight_grams)


def dispatch_sub_order_to_carrier(
    session: Session,
    sub_order_id: uuid.UUID,
    actor: User,
) -> tuple[SubOrder, Shipment]:
    """Lock SubOrder via FOR UPDATE, dispatch to 3PL carrier, persist Shipment, move to DELIVERING."""
    try:
        sub_order_probe = session.get(SubOrder, sub_order_id)
        if not sub_order_probe:
            raise HTTPException(status_code=404, detail="Sub-order not found")

        order = session.exec(
            select(Order)
            .where(Order.id == sub_order_probe.order_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        ).first()
        if not order:
            raise HTTPException(status_code=404, detail="Parent order not found")

        sub_order = session.exec(
            select(SubOrder)
            .where(SubOrder.id == sub_order_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        ).first()
        if not sub_order:
            raise HTTPException(status_code=404, detail="Sub-order not found")

        store = session.get(Store, sub_order.store_id)
        if not store:
            raise HTTPException(status_code=404, detail="Store not found")

        is_admin = actor.is_superuser or actor.role == UserRole.ADMIN
        is_merchant_owner = store.owner_id == actor.id
        if not (is_admin or is_merchant_owner):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Not authorized to dispatch this sub-order",
            )

        required_status = (
            OrderStatus.PREPARING
            if order.fulfillment_type == FulfillmentType.INSTANT
            else OrderStatus.PACKING
        )
        if sub_order.status != required_status:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=(
                    f"Cannot dispatch {order.fulfillment_type} sub-order from status "
                    f"{sub_order.status}; expected {required_status.value}"
                ),
            )

        existing_shipment = session.exec(
            select(Shipment).where(Shipment.sub_order_id == sub_order.id)
        ).first()
        if existing_shipment:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Shipment has already been dispatched for this sub-order",
            )

        # Compute total parcel weight from order items
        items = session.exec(
            select(OrderItem).where(OrderItem.sub_order_id == sub_order.id)
        ).all()
        pids = list({i.product_id for i in items})
        prods = (
            session.exec(select(Product).where(col(Product.id).in_(pids))).all()
            if pids
            else []
        )
        weight_by_pid = {p.id: max(1, p.weight_grams) for p in prods}
        total_weight = sum(weight_by_pid.get(i.product_id, 500) * i.quantity for i in items)
        total_weight = max(500, total_weight)

        adapter = get_adapter_for_fulfillment(FulfillmentType(order.fulfillment_type))
        carrier_data = adapter.create_shipment(store, order, sub_order, total_weight)

        now = get_datetime_utc()
        shipment = Shipment(
            sub_order_id=sub_order.id,
            carrier=carrier_data["carrier"],
            service_code=carrier_data["service_code"],
            tracking_code=carrier_data["tracking_code"],
            carrier_order_id=carrier_data.get("carrier_order_id"),
            carrier_status=carrier_data["carrier_status"],
            shipping_fee=int(carrier_data["shipping_fee"]),
            eta_minutes=int(carrier_data["eta_minutes"]),
            driver_name=carrier_data.get("driver_name"),
            driver_phone=carrier_data.get("driver_phone"),
            tracking_url=carrier_data.get("tracking_url"),
            is_mock=bool(carrier_data.get("is_mock", True)),
            raw_response=carrier_data.get("raw_response") or {},
            created_at=now,
            updated_at=now,
        )
        sub_order.status = OrderStatus.DELIVERING
        sub_order.updated_at = now
        session.add(shipment)
        session.add(sub_order)
        session.commit()
        session.refresh(sub_order)
        session.refresh(shipment)

        logger.info(
            "Dispatched sub_order=%s via %s tracking=%s dest=%s",
            sub_order.id,
            shipment.carrier,
            shipment.tracking_code,
            redact_shipping_snapshot(order.shipping_address_snapshot),
        )
        return sub_order, shipment
    except Exception:
        session.rollback()
        raise


def process_carrier_webhook(
    session: Session,
    carrier: ShippingCarrier,
    payload: dict[str, Any],
    secret_header: str | None,
) -> WebhookAckResponse:
    """Verify webhook secret, enforce idempotency, and sync Shipment & SubOrder state."""
    expected_secret = settings.SHIPPING_WEBHOOK_SECRET
    if not secret_header or not hmac.compare_digest(secret_header, expected_secret):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid webhook secret",
        )

    tracking_code = str(
        payload.get("tracking_code")
        or payload.get("OrderCode")
        or payload.get("order_code")
        or payload.get("order_id")
        or payload.get("_id")
        or ""
    ).strip()
    raw_status = str(
        payload.get("status")
        or payload.get("Status")
        or payload.get("event_status")
        or ""
    ).strip()

    if not tracking_code or not raw_status:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Webhook payload must include tracking_code and status",
        )

    adapter = get_adapter_for_carrier(carrier)
    mapped_status = adapter.map_webhook_status(raw_status)

    event_id = payload.get("event_id")
    idempotency_key = (
        f"{carrier.value}:{event_id}"
        if event_id
        else f"{carrier.value}:{tracking_code}:{mapped_status.value}"
    )

    # Fast-path idempotency check
    existing_log = session.exec(
        select(ShipmentWebhookLog).where(
            ShipmentWebhookLog.idempotency_key == idempotency_key
        )
    ).first()
    if existing_log:
        existing_shipment = session.exec(
            select(Shipment).where(Shipment.tracking_code == tracking_code)
        ).first()
        sub_status = "UNKNOWN"
        if existing_shipment:
            so = session.get(SubOrder, existing_shipment.sub_order_id)
            if so:
                sub_status = str(so.status)
        return WebhookAckResponse(
            status="ok",
            idempotent=True,
            tracking_code=tracking_code,
            carrier_status=mapped_status,
            sub_order_status=sub_status,
        )

    try:
        shipment_probe = session.exec(
            select(Shipment).where(
                Shipment.tracking_code == tracking_code,
                Shipment.carrier == carrier,
            )
        ).first()
        if not shipment_probe:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Shipment '{tracking_code}' not found for carrier {carrier.value}",
            )

        sub_order_probe = session.get(SubOrder, shipment_probe.sub_order_id)
        if not sub_order_probe:
            raise HTTPException(status_code=404, detail="Sub-order not found")

        # Strict hierarchical lock order: Order -> SubOrder -> Shipment
        order = session.exec(
            select(Order)
            .where(Order.id == sub_order_probe.order_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        ).first()
        if not order:
            raise HTTPException(status_code=404, detail="Parent order not found")

        sub_order = session.exec(
            select(SubOrder)
            .where(SubOrder.id == shipment_probe.sub_order_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        ).first()
        if not sub_order:
            raise HTTPException(status_code=404, detail="Sub-order not found")

        shipment = session.exec(
            select(Shipment)
            .where(Shipment.id == shipment_probe.id)
            .with_for_update()
            .execution_options(populate_existing=True)
        ).first()
        if not shipment:
            raise HTTPException(status_code=404, detail="Shipment not found")

        # Re-check idempotency under FOR UPDATE locks to handle concurrent duplicate webhooks
        locked_existing_log = session.exec(
            select(ShipmentWebhookLog).where(
                ShipmentWebhookLog.idempotency_key == idempotency_key
            )
        ).first()
        if locked_existing_log:
            return WebhookAckResponse(
                status="ok",
                idempotent=True,
                tracking_code=tracking_code,
                carrier_status=CarrierStatus(shipment.carrier_status),
                sub_order_status=str(sub_order.status),
            )

        now = get_datetime_utc()
        current_carrier_status = CarrierStatus(shipment.carrier_status)
        can_advance = (
            current_carrier_status not in _TERMINAL_CARRIER_STATUSES
            and _CARRIER_STATUS_RANK[mapped_status]
            >= _CARRIER_STATUS_RANK[current_carrier_status]
        )

        if can_advance:
            shipment.carrier_status = mapped_status
            if payload.get("driver_name"):
                shipment.driver_name = str(payload["driver_name"])[:120]
            if payload.get("driver_phone"):
                shipment.driver_phone = str(payload["driver_phone"])[:30]
            shipment.updated_at = now
            session.add(shipment)

            # Sync SubOrder state machine
            if (
                mapped_status == CarrierStatus.DELIVERED
                and sub_order.status == OrderStatus.DELIVERING
            ):
                sub_order.status = OrderStatus.COMPLETED
                sub_order.updated_at = now
                session.add(sub_order)
                maybe_settle_cod_order(session, order, sub_order)

            elif mapped_status == CarrierStatus.CANCELLED and sub_order.status in {
                OrderStatus.PENDING,
                OrderStatus.PREPARING,
                OrderStatus.PACKING,
                OrderStatus.DELIVERING,
            }:
                sub_order.status = OrderStatus.CANCELLED
                reason = str(
                    payload.get("cancel_reason")
                    or payload.get("Reason")
                    or payload.get("reason")
                    or f"Đối tác vận chuyển {carrier.value} hủy đơn"
                ).strip()
                sub_order.cancel_reason = reason[:500]
                sub_order.updated_at = now
                session.add(sub_order)
                restore_cancelled_sub_order_resources(session, order, sub_order)
                maybe_settle_cod_order(session, order, sub_order)

        log_entry = ShipmentWebhookLog(
            shipment_id=shipment.id,
            carrier=carrier,
            idempotency_key=idempotency_key,
            tracking_code=tracking_code,
            event_status=mapped_status.value,
            payload=redact_pii_payload(payload),
            processed_at=now,
        )
        session.add(log_entry)
        session.commit()

        return WebhookAckResponse(
            status="ok",
            idempotent=False,
            tracking_code=tracking_code,
            carrier_status=CarrierStatus(shipment.carrier_status),
            sub_order_status=str(sub_order.status),
        )
    except IntegrityError:
        session.rollback()
        existing_shipment = session.exec(
            select(Shipment).where(Shipment.tracking_code == tracking_code)
        ).first()
        sub_status = "SYNCED"
        cur_status = mapped_status
        if existing_shipment:
            cur_status = CarrierStatus(existing_shipment.carrier_status)
            so = session.get(SubOrder, existing_shipment.sub_order_id)
            if so:
                sub_status = str(so.status)
        return WebhookAckResponse(
            status="ok",
            idempotent=True,
            tracking_code=tracking_code,
            carrier_status=cur_status,
            sub_order_status=sub_status,
        )
    except Exception:
        session.rollback()
        raise
