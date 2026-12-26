"""Backward-compatible facade re-exporting modular 3PL shipping services."""

import httpx

from app.services.shipping import (
    GHN_DISTRICT_ID_MAP,
    OUTER_DISTRICTS,
    AhaMoveAdapter,
    CarrierAdapter,
    GHNAdapter,
    dispatch_sub_order_to_carrier,
    get_adapter_for_carrier,
    get_adapter_for_fulfillment,
    normalize_district,
    process_carrier_webhook,
    quote_shipping_fee,
    resolve_ghn_district_id,
)

__all__ = [
    "AhaMoveAdapter",
    "CarrierAdapter",
    "GHNAdapter",
    "GHN_DISTRICT_ID_MAP",
    "OUTER_DISTRICTS",
    "dispatch_sub_order_to_carrier",
    "get_adapter_for_carrier",
    "get_adapter_for_fulfillment",
    "httpx",
    "normalize_district",
    "process_carrier_webhook",
    "quote_shipping_fee",
    "resolve_ghn_district_id",
]
