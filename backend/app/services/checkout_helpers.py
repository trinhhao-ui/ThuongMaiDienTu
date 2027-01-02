"""Helper functions for atomic checkout pricing, shipping snapshot, and voucher validation."""

import secrets
import uuid
from datetime import UTC, datetime
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from fastapi import HTTPException, status
from sqlmodel import Session, col, func, select

from app.core.config import settings
from app.models.cart import CartItem
from app.models.catalog import FulfillmentType, Modifier, ModifierGroup, Product
from app.models.ingredient import Ingredient as BuilderIngredient
from app.models.order import CheckoutRequest, DeliveryMode, Order, OrderStatus, SubOrder
from app.models.store import Store
from app.models.user import User, UserAddress
from app.models.voucher import DiscountType, Voucher, VoucherScope, VoucherUsage
from app.services.pricing import (
    calculate_configured_item_price,
    validate_modifier_selection,
)
from app.services.shipping_service import quote_shipping_fee
from app.services.voucher_service import evaluate_voucher_eligibility


def generate_txn_ref() -> str:
    ts = datetime.now(UTC).strftime("%Y%m%d%H%M%S")
    return f"UNO{ts}{secrets.token_hex(4).upper()}"


def calculate_platform_fee_vnd(net_after_store: int, commission_rate: float) -> int:
    """Compute integer VND platform fee using Decimal ROUND_HALF_UP (no float drift)."""
    fee = (Decimal(net_after_store) * Decimal(str(commission_rate))).quantize(
        Decimal("1"), rounding=ROUND_HALF_UP
    )
    return max(0, int(fee))


def resolve_shipping_snapshot(
    session: Session,
    user: User,
    req: CheckoutRequest,
    *,
    serving_store: Store | None = None,
) -> dict[str, str]:
    is_pickup = (req.delivery_mode or DeliveryMode.DELIVERY) == DeliveryMode.PICKUP
    if req.address_id is not None:
        addr = session.get(UserAddress, req.address_id)
        if not addr or addr.user_id != user.id:
            raise HTTPException(status_code=404, detail="Shipping address not found")
        snap = {
            "recipient_name": addr.recipient_name,
            "phone": addr.phone,
            "address_line": addr.address_line,
            "district": addr.district,
            "city": addr.city,
        }
        if addr.ward_code:
            snap["ward_code"] = addr.ward_code
        return snap
    if req.shipping_address:
        required = (
            ("recipient_name", "phone")
            if is_pickup
            else ("recipient_name", "phone", "address_line", "district")
        )
        missing = [k for k in required if not str(req.shipping_address.get(k, "")).strip()]
        if missing:
            raise HTTPException(
                status_code=400,
                detail=f"Missing shipping address fields: {', '.join(missing)}",
            )
        fallback_addr = (
            f"Nhận tại quầy - {serving_store.address}"
            if serving_store
            else "Nhận tại quầy UnoPizza"
        )
        fallback_district = serving_store.district if serving_store else "Quận 1"
        snap = {
            "recipient_name": str(req.shipping_address["recipient_name"]).strip(),
            "phone": str(req.shipping_address["phone"]).strip(),
            "address_line": str(req.shipping_address.get("address_line", "")).strip()
            or fallback_addr,
            "district": str(req.shipping_address.get("district", "")).strip()
            or fallback_district,
            "city": str(req.shipping_address.get("city", "TP.HCM")).strip() or "TP.HCM",
        }
        if req.shipping_address.get("ward_code"):
            snap["ward_code"] = str(req.shipping_address["ward_code"]).strip()
        return snap
    if is_pickup:
        return {
            "recipient_name": (user.full_name or user.email).strip(),
            "phone": (user.phone or "0900000000").strip(),
            "address_line": (
                f"Nhận tại quầy - {serving_store.address}"
                if serving_store
                else "Nhận tại quầy UnoPizza"
            ),
            "district": serving_store.district if serving_store else "Quận 1",
            "city": "TP.HCM",
        }
    raise HTTPException(
        status_code=400,
        detail="Either address_id or shipping_address must be provided",
    )


def check_voucher_per_user_limit(
    session: Session, voucher: Voucher, user_id: uuid.UUID
) -> None:
    if voucher.first_order_only:
        prior_orders = int(
            session.exec(
                select(func.count())
                .select_from(SubOrder)
                .join(Order, col(SubOrder.order_id) == col(Order.id))
                .where(
                    Order.customer_id == user_id,
                    col(SubOrder.status) != OrderStatus.CANCELLED.value,
                )
            ).one()
        )
        if prior_orders > 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Voucher '{voucher.code}' chỉ áp dụng cho đơn hàng đầu tiên",
            )
    if voucher.max_uses_per_user is None:
        return
    used_by_user = session.exec(
        select(func.count())
        .select_from(VoucherUsage)
        .where(
            VoucherUsage.voucher_id == voucher.id,
            VoucherUsage.user_id == user_id,
            VoucherUsage.is_restored == False,  # noqa: E712
        )
    ).one()
    if used_by_user >= voucher.max_uses_per_user:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Voucher '{voucher.code}' has reached its per-user usage limit",
        )


def build_configured_lines_by_store(
    session: Session,
    cart_items: list[CartItem],
    store_ids: list[uuid.UUID],
    prod_map: dict[uuid.UUID, Product],
    forced_store_id: uuid.UUID | None = None,
    flash_price_by_product: dict[uuid.UUID, int] | None = None,
) -> dict[uuid.UUID, list[tuple[CartItem, Product, Product | None, list[Modifier], int]]]:
    items_by_store: dict[
        uuid.UUID, list[tuple[CartItem, Product, Product | None, list[Modifier], int]]
    ] = {sid: [] for sid in store_ids}
    primary_ids = list({ci.product_id for ci in cart_items})
    all_groups = list(
        session.exec(
            select(ModifierGroup).where(col(ModifierGroup.product_id).in_(primary_ids))
        ).all()
    )
    groups_by_prod: dict[uuid.UUID, list[ModifierGroup]] = {pid: [] for pid in primary_ids}
    for g in all_groups:
        groups_by_prod[g.product_id].append(g)

    gids = [g.id for g in all_groups]
    all_mods = (
        list(session.exec(select(Modifier).where(col(Modifier.group_id).in_(gids))).all())
        if gids
        else []
    )
    mods_by_group: dict[uuid.UUID, list[Modifier]] = {g.id: [] for g in all_groups}
    for m in all_mods:
        mods_by_group[m.group_id].append(m)

    for ci in cart_items:
        primary = prod_map[ci.product_id]
        second_half = (
            prod_map.get(ci.second_half_product_id)
            if ci.second_half_product_id
            else None
        )
        if ci.second_half_product_id is not None and second_half is None:
            raise HTTPException(
                status_code=400, detail="Second half product is no longer available"
            )
        if ci.custom_config and ci.custom_config.get("is_custom_builder"):
            # Recompute live custom pizza price & availability from BuilderIngredient table
            size_code = str(ci.custom_config.get("size", "M")).upper()
            size_prices = {"S": 0, "M": 35_000, "L": 70_000}
            size_price = size_prices.get(size_code, 35_000)
            raw_ings = ci.custom_config.get("ingredients") or []
            ing_uuids: list[uuid.UUID] = []
            for entry in raw_ings:
                raw_id = entry.get("id") if isinstance(entry, dict) else None
                if raw_id:
                    try:
                        ing_uuids.append(uuid.UUID(str(raw_id)))
                    except ValueError:
                        raise HTTPException(
                            status_code=400, detail="Invalid custom pizza ingredient ID"
                        )
            live_ings = (
                list(
                    session.exec(
                        select(BuilderIngredient).where(
                            col(BuilderIngredient.id).in_(ing_uuids)
                        )
                    ).all()
                )
                if ing_uuids
                else []
            )
            live_map = {ing.id: ing for ing in live_ings}
            ing_total = 0
            for iid in ing_uuids:
                live_ing = live_map.get(iid)
                if not live_ing or not live_ing.is_available:
                    raise HTTPException(
                        status_code=409,
                        detail="Một số nguyên liệu trong pizza tự tạo hiện không còn phục vụ.",
                    )
                ing_total += int(live_ing.price)
            unit_price = 89_000 + size_price + ing_total
            target_sid = forced_store_id or primary.store_id
            items_by_store[target_sid].append(
                (ci, primary, None, [], unit_price)
            )
            continue

        groups = groups_by_prod.get(primary.id, [])
        selected_uuids = [uuid.UUID(str(mid)) for mid in ci.selected_modifier_ids]
        try:
            selected_mods = validate_modifier_selection(
                groups, selected_uuids, mods_by_group
            )
            unit_price = calculate_configured_item_price(
                primary,
                second_half,
                selected_mods,
                flash_price_override=(
                    flash_price_by_product.get(primary.id)
                    if flash_price_by_product and second_half is None
                    else None
                ),
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

        target_sid = forced_store_id or primary.store_id
        items_by_store[target_sid].append(
            (ci, primary, second_half, selected_mods, unit_price)
        )
    return items_by_store


def compute_sub_order_calculation(
    session: Session,
    *,
    user_id: uuid.UUID,
    store: Store,
    store_lines: list[tuple[CartItem, Product, Product | None, list[Modifier], int]],
    fulfillment_type: FulfillmentType,
    to_district: str,
    to_city: str = "TP.HCM",
    delivery_mode: DeliveryMode = DeliveryMode.DELIVERY,
    store_voucher_code: str | None,
    voucher_by_code: dict[str, Voucher],
) -> dict[str, Any]:
    subtotal = sum(unit_price * ci.quantity for ci, _, _, _, unit_price in store_lines)
    store_weight = max(
        100,
        sum(
            max(1, primary.weight_grams) * ci.quantity
            for ci, primary, _, _, _ in store_lines
        ),
    )
    if delivery_mode == DeliveryMode.PICKUP:
        original_shipping_fee = 0
    else:
        quote = quote_shipping_fee(
            store=store,
            to_district=to_district,
            fulfillment_type=fulfillment_type,
            weight_grams=store_weight,
            to_city=to_city,
        )
        original_shipping_fee = quote.shipping_fee
    shipping_fee = original_shipping_fee
    store_shipping_subsidy = 0

    store_voucher: Voucher | None = None
    store_discount = 0
    if store_voucher_code is not None:
        store_voucher = voucher_by_code.get(store_voucher_code)
        if not store_voucher:
            raise HTTPException(
                status_code=404,
                detail=f"Store voucher '{store_voucher_code}' not found",
            )
        if (
            store_voucher.scope != VoucherScope.STORE
            or store_voucher.store_id != store.id
        ):
            raise HTTPException(
                status_code=400,
                detail=f"Voucher '{store_voucher_code}' does not apply to store '{store.name}'",
            )
        store_pids: list[uuid.UUID] = []
        store_cats: set[str] = set()
        store_prod_subtotals: dict[str, int] = {}
        store_cat_subtotals: dict[str, int] = {}
        for ci, primary, second_half, _mods, unit_price in store_lines:
            lt = unit_price * ci.quantity
            store_pids.append(primary.id)
            store_prod_subtotals[str(primary.id)] = (
                store_prod_subtotals.get(str(primary.id), 0) + lt
            )
            if second_half is not None:
                store_pids.append(second_half.id)
                store_prod_subtotals[str(second_half.id)] = (
                    store_prod_subtotals.get(str(second_half.id), 0) + lt
                )
            ck = str(primary.category).upper()
            store_cats.add(ck)
            store_cat_subtotals[ck] = store_cat_subtotals.get(ck, 0) + lt

        sv_ok, sv_reason, raw_disc = evaluate_voucher_eligibility(
            session,
            store_voucher,
            subtotal=subtotal,
            shipping_fee=shipping_fee,
            user_id=user_id,
            store_id=store.id,
            delivery_mode=delivery_mode.value,
            product_ids=store_pids,
            categories=list(store_cats),
            product_subtotals=store_prod_subtotals,
            category_subtotals=store_cat_subtotals,
        )
        if not sv_ok:
            low_reason = (sv_reason or "").lower()
            code_err = (
                status.HTTP_409_CONFLICT
                if ("hết" in low_reason and "lượt" in low_reason)
                or "giới hạn" in low_reason
                else status.HTTP_400_BAD_REQUEST
            )
            raise HTTPException(
                status_code=code_err,
                detail=sv_reason or f"Voucher '{store_voucher_code}' không hợp lệ",
            )

        if store_voucher.discount_type == DiscountType.FREESHIP:
            store_shipping_subsidy = min(raw_disc, shipping_fee)
            shipping_fee = max(0, shipping_fee - store_shipping_subsidy)
        else:
            store_discount = raw_disc

    net_after_store = max(0, subtotal - store_discount)
    commission_rate = (
        store.commission_rate
        if store.commission_rate is not None
        else settings.DEFAULT_COMMISSION_RATE
    )
    platform_fee = calculate_platform_fee_vnd(net_after_store, commission_rate)
    # Store FREESHIP subsidy is funded by the merchant; do not clamp at 0 so ledger reconciles to 0
    merchant_payout = net_after_store - platform_fee - store_shipping_subsidy

    return {
        "store": store,
        "lines": store_lines,
        "subtotal": subtotal,
        "store_voucher": store_voucher,
        "store_discount": store_discount,
        "net_after_store": net_after_store,
        "original_shipping_fee": original_shipping_fee,
        "store_shipping_subsidy": store_shipping_subsidy,
        "platform_shipping_subsidy": 0,
        "shipping_fee": shipping_fee,
        "commission_rate": commission_rate,
        "platform_fee": platform_fee,
        "merchant_payout": merchant_payout,
    }
