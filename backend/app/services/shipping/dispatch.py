"""True 2-phase 3PL dispatch: claim DISPATCHING in short TX, call HTTP outside any DB TX, then commit or compensate."""

import logging
import uuid

from fastapi import HTTPException, status
from sqlmodel import Session, col, select

from app.core.logging_utils import redact_pii_payload, redact_shipping_snapshot
from app.models.catalog import FulfillmentType, Product
from app.models.order import (
    DeliveryMode,
    Order,
    OrderItem,
    OrderStatus,
    OrderStatusHistory,
    SubOrder,
    TrackerStage,
)
from app.models.shipping import Shipment
from app.models.store import Store, StoreStatus
from app.models.user import User, UserRole, get_datetime_utc
from app.services.shipping.adapters import get_adapter_for_fulfillment
from app.services.state_machine import ensure_order_paid_for_fulfillment

logger = logging.getLogger(__name__)


def _revert_dispatching_status(
    session: Session,
    sub_order_id: uuid.UUID,
    previous_status: OrderStatus,
) -> None:
    """Compensating short TX: revert DISPATCHING -> PREPARING/PACKING when 3PL call fails."""
    try:
        locked_so = session.exec(
            select(SubOrder)
            .where(SubOrder.id == sub_order_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        ).first()
        if locked_so and str(locked_so.status) == OrderStatus.DISPATCHING.value:
            locked_so.status = previous_status
            locked_so.updated_at = get_datetime_utc()
            session.add(locked_so)
            session.commit()
    except Exception:
        session.rollback()
        logger.exception(
            "Failed to revert DISPATCHING status for sub_order=%s", sub_order_id
        )


def dispatch_sub_order_to_carrier(
    session: Session,
    sub_order_id: uuid.UUID,
    actor: User,
) -> tuple[SubOrder, Shipment]:
    """Claim sub-order atomically (DISPATCHING), close DB TX before 3PL HTTP, then commit Shipment."""
    # Phase 1: Short atomic claim TX — locks Order -> SubOrder, validates, sets DISPATCHING, commits.
    try:
        sub_probe = session.get(SubOrder, sub_order_id)
        if not sub_probe:
            raise HTTPException(status_code=404, detail="Sub-order not found")

        order = session.exec(
            select(Order)
            .where(Order.id == sub_probe.order_id)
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
        is_branch_manager = (
            actor.role == UserRole.STORE_MANAGER
            and actor.managed_store_id is not None
            and actor.managed_store_id == store.id
        )
        is_merchant_owner = store.owner_id == actor.id
        if not (is_admin or is_branch_manager or is_merchant_owner):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Not authorized to dispatch this sub-order",
            )
        if not is_admin and store.status != StoreStatus.APPROVED:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Store must be APPROVED to dispatch (current status: {store.status})",
            )

        ensure_order_paid_for_fulfillment(order)
        if str(order.delivery_mode).upper() == DeliveryMode.PICKUP.value:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Không thể gọi đối tác 3PL cho đơn khách đến quán lấy (PICKUP).",
            )

        required_status = (
            OrderStatus.PREPARING
            if order.fulfillment_type == FulfillmentType.INSTANT
            else OrderStatus.PACKING
        )
        if str(sub_order.status) == OrderStatus.DISPATCHING.value:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Shipment dispatch is already in progress for this sub-order",
            )
        existing_shipment = session.exec(
            select(Shipment).where(Shipment.sub_order_id == sub_order.id)
        ).first()
        if existing_shipment:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Shipment has already been dispatched for this sub-order",
            )
        if str(sub_order.status) != required_status.value:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=(
                    f"Cannot dispatch {order.fulfillment_type} sub-order from status "
                    f"{sub_order.status}; expected {required_status.value}"
                ),
            )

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
        total_weight = max(
            500, sum(weight_by_pid.get(i.product_id, 500) * i.quantity for i in items)
        )

        # Snapshot detached copies BEFORE commit so Phase 2 performs zero lazy SQL queries
        order_id = order.id
        actor_id = actor.id
        fulfillment = FulfillmentType(order.fulfillment_type)
        store_copy = Store.model_construct(
            **{k: getattr(store, k) for k in Store.model_fields}
        )
        order_copy = Order.model_construct(
            **{k: getattr(order, k) for k in Order.model_fields}
        )
        sub_order_copy = SubOrder.model_construct(
            **{k: getattr(sub_order, k) for k in SubOrder.model_fields}
        )

        sub_order.status = OrderStatus.DISPATCHING
        sub_order.updated_at = get_datetime_utc()
        session.add(sub_order)
        session.commit()
        session.expunge_all()
    except Exception:
        session.rollback()
        raise

    # Phase 2: Call external 3PL HTTP API with ZERO open DB transaction or row locks
    adapter = get_adapter_for_fulfillment(fulfillment)
    try:
        carrier_data = adapter.create_shipment(
            store_copy, order_copy, sub_order_copy, total_weight
        )
    except Exception:
        _revert_dispatching_status(session, sub_order_id, required_status)
        raise

    # Phase 3: Commit Shipment and transition DISPATCHING -> DELIVERING
    try:
        order_final = session.exec(
            select(Order)
            .where(Order.id == order_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        ).first()
        if not order_final:
            raise HTTPException(status_code=404, detail="Parent order not found")

        sub_final = session.exec(
            select(SubOrder)
            .where(SubOrder.id == sub_order_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        ).first()
        if not sub_final:
            raise HTTPException(status_code=404, detail="Sub-order not found")

        if str(sub_final.status) != OrderStatus.DISPATCHING.value:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Sub-order status changed concurrently during dispatch",
            )
        dup_ship = session.exec(
            select(Shipment).where(Shipment.sub_order_id == sub_final.id)
        ).first()
        if dup_ship:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Shipment has already been dispatched for this sub-order",
            )

        now = get_datetime_utc()
        shipment = Shipment(
            sub_order_id=sub_final.id,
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
        sub_final.status = OrderStatus.DELIVERING
        sub_final.tracker_stage = TrackerStage.DELIVERING.value
        sub_final.updated_at = now
        session.add(shipment)
        session.add(sub_final)
        session.add(
            OrderStatusHistory(
                sub_order_id=sub_final.id,
                status=OrderStatus.DELIVERING.value,
                tracker_stage=TrackerStage.DELIVERING.value,
                note=(
                    f"Đã bàn giao vận chuyển {shipment.carrier} "
                    f"(Mã vận đơn: {shipment.tracking_code})"
                ),
                changed_by_id=actor_id,
                created_at=now,
            )
        )
        session.commit()
        session.refresh(sub_final)
        session.refresh(shipment)

        logger.info(
            "Dispatched sub_order=%s via %s tracking=%s dest=%s",
            sub_final.id,
            shipment.carrier,
            shipment.tracking_code,
            redact_shipping_snapshot(order_final.shipping_address_snapshot),
        )
        return sub_final, shipment
    except Exception:
        session.rollback()
        _revert_dispatching_status(session, sub_order_id, required_status)
        raise
