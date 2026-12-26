"""Modular 3PL shipping services (AhaMove v3 + GHN v2)."""

from app.services.shipping.adapters import (
    AhaMoveAdapter,
    CarrierAdapter,
    GHNAdapter,
    get_adapter_for_carrier,
    get_adapter_for_fulfillment,
    quote_shipping_fee,
)
from app.services.shipping.constants import (
    GHN_DISTRICT_ID_MAP,
    OUTER_DISTRICTS,
    normalize_district,
    resolve_ghn_district_id,
)
from app.services.shipping.dispatch import dispatch_sub_order_to_carrier
from app.services.shipping.webhooks import process_carrier_webhook

__all__ = [
    "AhaMoveAdapter",
    "CarrierAdapter",
    "GHNAdapter",
    "GHN_DISTRICT_ID_MAP",
    "OUTER_DISTRICTS",
    "dispatch_sub_order_to_carrier",
    "get_adapter_for_carrier",
    "get_adapter_for_fulfillment",
    "normalize_district",
    "process_carrier_webhook",
    "quote_shipping_fee",
    "resolve_ghn_district_id",
]
