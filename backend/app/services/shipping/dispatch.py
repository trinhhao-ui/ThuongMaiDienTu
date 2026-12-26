"""Two-phase 3PL dispatch: never hold PostgreSQL row locks across external HTTP calls."""

import logging
import uuid

from fastapi import HTTPException, status
from sqlmodel import Session, col, select

from app.core.logging_utils import redact_pii_payload, redact_shipping_snapshot
from app.models.catalog import FulfillmentType, Product
from app.models.order import Order, OrderItem, OrderStatus, SubOrder
from app.models.shipping import Shipment
from app.models.store import Store
from app.models.user import User, UserRole, get_datetime_utc
from app.services.shipping.adapters import get_adapter_for_fulfillment
from app.services.state_machine import ensure_order_paid_for_fulfillment

logger = logging.getLogger(__name__)


def dispatch_sub_order_to_carrier(
    session: Session,
    sub_order_id: uuid.UUID,
    actor: User,
) -> tuple[SubOrder, Shipment]:
    """Validate under short lock, call 3PL API outside DB lock, then commit Shipment."""
    # Phase 1: Read & validate pre-conditions without holding FOR UPDATE across network I/O
    sub_order_probe = session.get(SubOrder, sub_order_id)
    if not sub_order_probe:
        raise HTTPException(status_code=404, detail="Sub-order not found")

    order_probe = session.get(Order, sub_order_probe.order_id)
    if not order_probe:
        raise HTTPException(status_code=404, detail="Parent order not found")

    store = session.get(Store, sub_order_probe.store_id)
    if not store:
        raise HTTPException(status_code=404, detail="Store not found")

    is_admin = actor.is_superuser or actor.role == UserRole.ADMIN
    is_merchant_owner = store.owner_id == actor.id
    if not (is_admin or is_merchant_owner):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Not authorized to dispatch this sub-order",
        )

    ensure_order_paid_for_fulfillment(order_probe)

    required_status = (
        OrderStatus.PREPARING
        if order_probe.fulfillment_type == FulfillmentType.INSTANT
        else OrderStatus.PACKING
    )
    if sub_order_probe.status != required_status:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=(
                f"Cannot dispatch {order_probe.fulfillment_type} sub-order from status "
                f"{sub_order_probe.status}; expected {required_status.value}"
            ),
        )

    existing_shipment = session.exec(
        select(Shipment).where(Shipment.sub_order_id == sub_order_probe.id)
    ).first()
    if existing_shipment:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Shipment has already been dispatched for this sub-order",
        )

    items = session.exec(
        select(OrderItem).where(OrderItem.sub_order_id == sub_order_probe.id)
    ).all()
    pids = list({i.product_id for i in items})
    prods = (
        session.exec(select(Product).where(col(Product.id).in_(pids))).all()
        if pids
        else []
    )
    weight_by_pid = {p.id: max(1, p.weight_grams) for p in prods}
    total_weight = max(
        500, sum(weight_by_pid.get(i.product_id, 500) * i.quantity for i in items)
    )

    # Release any read transaction snapshot before performing external 3PL HTTP call
    fulfillment = FulfillmentType(order_probe.fulfillment_type)
    adapter = get_adapter_for_fulfillment(fulfillment)
    carrier_data = adapter.create_shipment(store, order_probe, sub_order_probe, total_weight)

    # Phase 2: Acquire hierarchical FOR UPDATE locks ONLY for the fast DB commit
    try:
        order = session.exec(
            select(Order)
            .where(Order.id == order_probe.id)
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

        ensure_order_paid_for_fulfillment(order)
        if sub_order.status != required_status:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Sub-order status changed concurrently during dispatch",
            )
        dup_ship = session.exec(
            select(Shipment).where(Shipment.sub_order_id == sub_order.id)
        ).first()
        if dup_ship:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Shipment has already been dispatched for this sub-order",
            )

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
            raw_response=redact_pii_payload(carrier_data.get("raw_response") or {}),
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
