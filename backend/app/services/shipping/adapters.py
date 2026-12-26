"""3PL Carrier Adapters (AhaMove v3 for INSTANT, factory for GHN v2)."""

import logging
import secrets
from typing import Any, Protocol

import httpx
from fastapi import HTTPException, status

from app.core.config import settings
from app.core.logging_utils import redact_pii_payload
from app.models.catalog import FulfillmentType
from app.models.order import Order, PaymentMethod, SubOrder
from app.models.shipping import (
    CarrierStatus,
    ShippingCarrier,
    ShippingQuoteResponse,
)
from app.models.store import Store
from app.services.shipping.constants import (
    OUTER_DISTRICTS,
    normalize_district,
    validate_hcmc_service_area,
)
from app.services.shipping.ghn_adapter import GHNAdapter as GHNAdapter

logger = logging.getLogger(__name__)


class CarrierAdapter(Protocol):
    carrier: ShippingCarrier
    service_code: str

    def quote(
        self,
        store: Store,
        to_district: str,
        weight_grams: int,
        *,
        to_city: str = "TP.HCM",
    ) -> ShippingQuoteResponse: ...

    def create_shipment(
        self,
        store: Store,
        order: Order,
        sub_order: SubOrder,
        weight_grams: int,
    ) -> dict[str, Any]: ...

    def map_webhook_status(self, raw_status: str) -> CarrierStatus: ...


class AhaMoveAdapter:
    """AhaMove Staging API v3 adapter (INSTANT hot pizza delivery, SGN-BIKE)."""

    carrier = ShippingCarrier.AHAMOVE
    service_code = "SGN-BIKE"

    def _simulate_quote(
        self, store: Store, to_district: str
    ) -> ShippingQuoteResponse:
        from_d = normalize_district(store.district)
        to_d = normalize_district(to_district)
        if from_d == to_d:
            fee, eta = 18_000, 22
            breakdown = f"AhaMove SGN-BIKE cùng khu vực ({store.district}): 18.000 ₫"
        elif from_d in OUTER_DISTRICTS or to_d in OUTER_DISTRICTS:
            fee, eta = 35_000, 40
            breakdown = (
                f"AhaMove SGN-BIKE ngoại thành ({store.district} → {to_district}): 35.000 ₫"
            )
        else:
            fee, eta = 25_000, 30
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
        self,
        store: Store,
        to_district: str,
        weight_grams: int,
        *,
        to_city: str = "TP.HCM",
    ) -> ShippingQuoteResponse:
        _ = weight_grams
        validate_hcmc_service_area(
            to_district, to_city, service_label="AhaMove (Pizza Giao Ngay)"
        )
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
                        breakdown=f"AhaMove Staging v3 ({self.service_code}): {total_fee:,} ₫".replace(",", "."),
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
        to_city = str(snap.get("city", "TP.HCM"))
        quote = self.quote(store, to_district, weight_grams, to_city=to_city)
        cod_amount = (
            sub_order.customer_paid
            if order.payment_method == PaymentMethod.COD
            else 0
        )
        carrier_fee = sub_order.original_shipping_fee or quote.shipping_fee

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
                            "mobile": store.phone or "0901110001",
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
                    order_id = str(
                        data.get("order_id")
                        or data.get("_id")
                        or f"AHA-{secrets.token_hex(4).upper()}"
                    )
                    return {
                        "carrier": self.carrier,
                        "service_code": self.service_code,
                        "tracking_code": order_id,
                        "carrier_order_id": order_id,
                        "carrier_status": CarrierStatus.ASSIGNING,
                        "shipping_fee": carrier_fee,
                        "eta_minutes": quote.eta_minutes,
                        "driver_name": data.get("supplier_name"),
                        "driver_phone": data.get("supplier_id"),
                        "tracking_url": data.get("shared_link")
                        or f"https://track.ahamove.com/{order_id}",
                        "is_mock": False,
                        "raw_response": redact_pii_payload(data),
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
            "shipping_fee": carrier_fee,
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
            "DELIVERY_FAILED": CarrierStatus.DELIVERY_FAILED,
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
    *,
    to_city: str = "TP.HCM",
) -> ShippingQuoteResponse:
    adapter = get_adapter_for_fulfillment(fulfillment_type)
    return adapter.quote(store, to_district, weight_grams, to_city=to_city)
