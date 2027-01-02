"""Idempotent 3PL carrier webhook verification and state synchronization."""

import hashlib
import hmac
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, select

from app.core.config import settings
from app.core.logging_utils import redact_pii_payload
from app.models.order import Order, OrderStatus, SubOrder
from app.models.shipping import (
    CarrierStatus,
    Shipment,
    ShipmentWebhookLog,
    ShippingCarrier,
    WebhookAckResponse,
)
from app.models.user import get_datetime_utc
from app.services.shipping.adapters import get_adapter_for_carrier
from app.services.shipping.constants import (
    CARRIER_STATUS_RANK,
    TERMINAL_CARRIER_STATUSES,
)
from app.services.state_machine import (
    apply_sub_order_cancelled_effects,
    apply_sub_order_completed_effects,
)


def _verify_webhook_auth(
    *,
    secret_header: str | None,
    signature_header: str | None = None,
    raw_body: bytes | None = None,
) -> bool:
    expected_secret = settings.SHIPPING_WEBHOOK_SECRET
    if signature_header and raw_body is not None:
        expected_sig = hmac.new(
            expected_secret.encode("utf-8"),
            raw_body,
            hashlib.sha256,
        ).hexdigest()
        cleaned = signature_header.removeprefix("sha256=").strip()
        return hmac.compare_digest(cleaned.lower(), expected_sig.lower())
    if secret_header and hmac.compare_digest(secret_header, expected_secret):
        return True
    return False


def process_carrier_webhook(
    session: Session,
    carrier: ShippingCarrier,
    payload: dict[str, Any],
    secret_header: str | None,
    *,
    signature_header: str | None = None,
    raw_body: bytes | None = None,
) -> WebhookAckResponse:
    """Verify webhook auth (HMAC-SHA256 or secret header), enforce idempotency, and sync state."""
    if not _verify_webhook_auth(
        secret_header=secret_header,
        signature_header=signature_header,
        raw_body=raw_body,
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid webhook secret or signature",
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

    # Fast-path idempotency check (returns actual current shipment status, never stale mapped_status)
    existing_log = session.exec(
        select(ShipmentWebhookLog).where(
            ShipmentWebhookLog.idempotency_key == idempotency_key
        )
    ).first()
    if existing_log:
        existing_shipment = session.exec(
            select(Shipment).where(Shipment.tracking_code == tracking_code)
        ).first()
        cur_carrier_status = mapped_status
        sub_status = "UNKNOWN"
        if existing_shipment:
            cur_carrier_status = CarrierStatus(existing_shipment.carrier_status)
            so = session.get(SubOrder, existing_shipment.sub_order_id)
            if so:
                sub_status = str(so.status)
        return WebhookAckResponse(
            status="ok",
            idempotent=True,
            tracking_code=tracking_code,
            carrier_status=cur_carrier_status,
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
            current_carrier_status not in TERMINAL_CARRIER_STATUSES
            and CARRIER_STATUS_RANK[mapped_status]
            >= CARRIER_STATUS_RANK[current_carrier_status]
        )

        if can_advance:
            shipment.carrier_status = mapped_status
            if payload.get("driver_name"):
                shipment.driver_name = str(payload["driver_name"])[:120]
            if payload.get("driver_phone"):
                shipment.driver_phone = str(payload["driver_phone"])[:30]
            shipment.updated_at = now
            session.add(shipment)

            if (
                mapped_status == CarrierStatus.DELIVERED
                and sub_order.status == OrderStatus.DELIVERING
            ):
                apply_sub_order_completed_effects(
                    session,
                    order,
                    sub_order,
                    actor_id=None,
                    note=f"Đối tác {carrier.value} xác nhận giao hàng thành công ({tracking_code})",
                    now=now,
                )

            elif mapped_status == CarrierStatus.CANCELLED and sub_order.status in {
                OrderStatus.PENDING,
                OrderStatus.PREPARING,
                OrderStatus.PACKING,
                OrderStatus.DELIVERING,
            }:
                was_already_prep = sub_order.status in {
                    OrderStatus.PREPARING,
                    OrderStatus.PACKING,
                    OrderStatus.DELIVERING,
                }
                reason = str(
                    payload.get("cancel_reason")
                    or payload.get("Reason")
                    or payload.get("reason")
                    or f"Đối tác vận chuyển {carrier.value} hủy đơn"
                ).strip()
                apply_sub_order_cancelled_effects(
                    session,
                    order,
                    sub_order,
                    actor_id=None,
                    was_already_preparing=was_already_prep,
                    cancel_reason=reason,
                    note=reason,
                    now=now,
                )
            # Note: DELIVERY_FAILED updates carrier_status only without premature restocking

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
