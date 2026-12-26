"""GHN Staging API v2 carrier adapter (STANDARD DIY kits & ingredients)."""

import logging
import secrets
from typing import Any

import httpx
from fastapi import HTTPException, status

from app.core.config import settings
from app.core.logging_utils import redact_pii_payload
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
    resolve_ghn_district_id,
    validate_hcmc_service_area,
)

logger = logging.getLogger(__name__)


class GHNAdapter:
    """GHN Staging API v2 adapter (STANDARD DIY kits & ingredients, service_type_id=2)."""

    carrier = ShippingCarrier.GHN
    service_code = "GHN-STANDARD"

    def _simulate_quote(
        self, store: Store, to_district: str, weight_grams: int
    ) -> ShippingQuoteResponse:
        from_d = normalize_district(store.district)
        to_d = normalize_district(to_district)
        if from_d == to_d:
            base_fee, eta = 25_000, 720
            zone_label = f"cùng quận ({store.district})"
        elif from_d in OUTER_DISTRICTS or to_d in OUTER_DISTRICTS:
            base_fee, eta = 35_000, 1440
            zone_label = f"ngoại thành ({store.district} → {to_district})"
        else:
            base_fee, eta = 30_000, 1440
            zone_label = f"nội thành ({store.district} → {to_district})"

        extra_blocks = max(0, (weight_grams - 1000 + 499) // 500)
        weight_surcharge = extra_blocks * 3_000
        total = base_fee + weight_surcharge
        total_fmt = f"{total:,}".replace(",", ".")
        surcharge_fmt = f"{weight_surcharge:,}".replace(",", ".")
        breakdown = (
            f"GHN Chuẩn {zone_label} ({weight_grams}g): {total_fmt} ₫"
            if weight_surcharge == 0
            else f"GHN Chuẩn {zone_label} ({weight_grams}g, phụ phí cân nặng +{surcharge_fmt} ₫): {total_fmt} ₫"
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
        self,
        store: Store,
        to_district: str,
        weight_grams: int,
        *,
        to_city: str = "TP.HCM",
    ) -> ShippingQuoteResponse:
        safe_weight = max(100, weight_grams)
        validate_hcmc_service_area(
            to_district, to_city, service_label="GHN (Nguyên Liệu & DIY)"
        )
        resolve_ghn_district_id(to_district)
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
                        breakdown=f"GHN Staging v2 (service_type_id=2, {safe_weight}g): {total_fee:,} ₫".replace(",", "."),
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
        to_city = str(snap.get("city", "TP.HCM"))
        safe_weight = max(100, weight_grams)
        quote = self.quote(store, to_district, safe_weight, to_city=to_city)
        cod_amount = (
            sub_order.customer_paid
            if order.payment_method == PaymentMethod.COD
            else 0
        )
        carrier_fee = sub_order.original_shipping_fee or quote.shipping_fee

        if settings.GHN_TOKEN and settings.GHN_SHOP_ID:
            try:
                url = f"{settings.GHN_API_URL.rstrip('/')}/v2/shipping-order/create"
                payload: dict[str, Any] = {
                    "payment_type_id": 1,
                    "note": f"Unopizza DIY SubOrder {str(sub_order.id)[:8]}",
                    "required_note": "KHONGCHOXEMHANG",
                    "to_name": str(snap.get("recipient_name", "Customer")),
                    "to_phone": str(snap.get("phone", "0900000000")),
                    "to_address": f"{snap.get('address_line', '')}, {to_district}, {snap.get('city', 'TP.HCM')}",
                    "to_district_id": resolve_ghn_district_id(to_district),
                    "to_ward_code": str(snap.get("ward_code") or "20101"),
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
                        "shipping_fee": carrier_fee,
                        "eta_minutes": quote.eta_minutes,
                        "driver_name": "Bưu tá GHN",
                        "driver_phone": "1900 636 677",
                        "tracking_url": f"https://donhang.ghn.vn/?order_code={order_code}",
                        "is_mock": False,
                        "raw_response": redact_pii_payload(body),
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
            "shipping_fee": carrier_fee,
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
            "delivery_fail": CarrierStatus.DELIVERY_FAILED,
            "delivery_failed": CarrierStatus.DELIVERY_FAILED,
            "delivered": CarrierStatus.DELIVERED,
            "completed": CarrierStatus.DELIVERED,
            "cancel": CarrierStatus.CANCELLED,
            "cancelled": CarrierStatus.CANCELLED,
            "canceled": CarrierStatus.CANCELLED,
            "return": CarrierStatus.DELIVERY_FAILED,
            "returned": CarrierStatus.CANCELLED,
        }
        if norm not in mapping:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Unsupported GHN webhook status: {raw_status}",
            )
        return mapping[norm]
