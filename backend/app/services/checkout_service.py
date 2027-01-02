import logging
import uuid
from typing import Any

from fastapi import HTTPException, status
from sqlmodel import Session, col, delete, select

from app.core.config import settings
from app.core.logging_utils import redact_shipping_snapshot
from app.models.cart import Cart, CartItem, CartType
from app.models.catalog import FulfillmentType, Product
from app.models.enterprise import FlashSale, Notification
from app.models.order import (
    CheckoutIdempotency,
    CheckoutRequest,
    Order,
    OrderItem,
    OrderItemModifier,
    OrderStatus,
    OrderStatusHistory,
    PaymentMethod,
    PaymentStatus,
    SubOrder,
    TrackerStage,
)
from app.models.store import Store, StoreStatus
from app.models.user import User, get_datetime_utc
from app.models.voucher import DiscountType, Voucher, VoucherScope, VoucherUsage
from app.services.branch_availability_service import (
    evaluate_products_availability_for_store,
)
from app.services.checkout_helpers import (
    build_configured_lines_by_store,
    compute_sub_order_calculation,
    generate_txn_ref,
    resolve_shipping_snapshot,
)
from app.services.geo_service import (
    OUT_OF_RANGE_MESSAGE,
    evaluate_delivery_distance,
)
from app.services.pricing import get_active_flash_sales_map
from app.services.store_service import is_store_open_now
from app.services.voucher_service import (
    allocate_platform_discount,
    evaluate_voucher_eligibility,
    validate_voucher_stacking,
)

logger = logging.getLogger(__name__)

DEFAULT_SHIPPING_FEE_VND = 25_000


def execute_checkout(
    session: Session,
    user: User,
    req: CheckoutRequest,
    *,
    idempotency_key: str | None = None,
) -> Order:
    """Execute atomic ACID checkout for either INSTANT or STANDARD cart.

    Locks the user's Cart row first (preventing same-user TOCTOU double-checkout),
    then locks STANDARD products and vouchers via SELECT ... FOR UPDATE in deterministic
    ascending UUID order to prevent overselling, voucher overuse, and deadlocks.
    """
    if req.payment_method == PaymentMethod.MOCK and not settings.ENABLE_MOCK_PAYMENT:
        raise HTTPException(
            status_code=400, detail="Mock payment method is disabled"
        )
    cart_type = (
        CartType.INSTANT
        if req.fulfillment_type == FulfillmentType.INSTANT
        else CartType.STANDARD
    )
    probe_store_for_snap: Store | None = (
        session.get(Store, req.store_id) if req.store_id is not None else None
    )
    shipping_snapshot = resolve_shipping_snapshot(
        session, user, req, serving_store=probe_store_for_snap
    )
    clean_idem_key = idempotency_key.strip()[:128] if idempotency_key else None

    # Pre-check 10 km delivery radius BEFORE acquiring any FOR UPDATE locks so external
    # geocoding I/O never blocks hot DB locks or commits mid-transaction.
    # Only enforce 10 km radius for INSTANT (hot pizza) DELIVERY; STANDARD (GHN) serves inter-district/outer HCMC.
    if (
        req.fulfillment_type == FulfillmentType.INSTANT
        and (req.delivery_mode or "DELIVERY").upper() == "DELIVERY"
    ):
        probe_store_id = req.store_id
        if probe_store_id is None:
            probe_cart = session.exec(
                select(Cart).where(Cart.user_id == user.id, Cart.cart_type == cart_type)
            ).first()
            probe_store_id = probe_cart.store_id if probe_cart else None
        if probe_store_id is not None:
            probe_store = session.get(Store, probe_store_id)
            if probe_store is not None and probe_store.status == StoreStatus.APPROVED:
                try:
                    dist_check = evaluate_delivery_distance(
                        session,
                        store=probe_store,
                        address_line=str(shipping_snapshot.get("address_line") or ""),
                        district=str(shipping_snapshot.get("district") or ""),
                        city=str(shipping_snapshot.get("city") or "TP.HCM"),
                    )
                except ValueError as exc:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=str(exc),
                    )
                if not dist_check.is_deliverable:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=(
                            f"{OUT_OF_RANGE_MESSAGE} "
                            f"(Khoảng cách thực tế: {dist_check.distance_km:.2f} km)"
                        ),
                    )

    try:
        # 0. Lock the user's Cart row first so concurrent requests from the same user
        # serialize BEFORE reading CartItems (fixes TOCTOU double-checkout race).
        cart = session.exec(
            select(Cart)
            .where(Cart.user_id == user.id, Cart.cart_type == cart_type)
            .with_for_update()
            .execution_options(populate_existing=True)
        ).first()

        # Check Idempotency-Key under lock so retries return the original Order safely
        if clean_idem_key:
            existing_idem = session.exec(
                select(CheckoutIdempotency).where(
                    CheckoutIdempotency.user_id == user.id,
                    CheckoutIdempotency.idempotency_key == clean_idem_key,
                )
            ).first()
            if existing_idem:
                existing_order = session.get(Order, existing_idem.order_id)
                if existing_order:
                    return existing_order

        if not cart:
            raise HTTPException(status_code=400, detail="Cart is empty")

        cart_items = list(
            session.exec(
                select(CartItem)
                .where(CartItem.cart_id == cart.id)
                .order_by(col(CartItem.created_at).asc())
            ).all()
        )
        if not cart_items:
            raise HTTPException(status_code=400, detail="Cart is empty")

        # 1. Deterministic lock order for products
        all_product_ids: set[uuid.UUID] = set()
        for ci in cart_items:
            all_product_ids.add(ci.product_id)
            if ci.second_half_product_id:
                all_product_ids.add(ci.second_half_product_id)

        sorted_pids = sorted(all_product_ids)
        if req.fulfillment_type == FulfillmentType.STANDARD:
            products_list = list(
                session.exec(
                    select(Product)
                    .where(col(Product.id).in_(sorted_pids))
                    .order_by(col(Product.id).asc())
                    .with_for_update()
                    .execution_options(populate_existing=True)
                ).all()
            )
        else:
            products_list = list(
                session.exec(
                    select(Product).where(col(Product.id).in_(sorted_pids))
                ).all()
            )
        prod_map = {p.id: p for p in products_list}

        required_qty_by_product: dict[uuid.UUID, int] = {}
        for ci in cart_items:
            primary = prod_map.get(ci.product_id)
            if not primary or not primary.is_active:
                raise HTTPException(
                    status_code=400,
                    detail="One or more products are no longer available",
                )
            if primary.fulfillment_type != req.fulfillment_type:
                raise HTTPException(
                    status_code=400,
                    detail="Product fulfillment type mismatch with checkout flow",
                )
            if req.fulfillment_type == FulfillmentType.STANDARD:
                required_qty_by_product[primary.id] = (
                    required_qty_by_product.get(primary.id, 0) + ci.quantity
                )

        if req.fulfillment_type == FulfillmentType.STANDARD:
            for pid, needed in required_qty_by_product.items():
                prod = prod_map[pid]
                if prod.stock_quantity is None or prod.stock_quantity < needed:
                    raise HTTPException(
                        status_code=status.HTTP_409_CONFLICT,
                        detail=f"Insufficient stock for '{prod.name}'",
                    )

        # 2. Validate selected serving branch (chain-store model: mandatory single branch)
        serving_store_id = req.store_id or cart.store_id
        if serving_store_id is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Vui lòng chọn chi nhánh UnoPizza trước khi đặt hàng và thanh toán.",
            )
        store_ids = [serving_store_id]
        stores_list = list(
            session.exec(select(Store).where(col(Store.id).in_(store_ids))).all()
        )
        store_map = {s.id: s for s in stores_list}

        for sid in store_ids:
            store = store_map.get(sid)
            if not store or store.status != StoreStatus.APPROVED:
                raise HTTPException(
                    status_code=400, detail="Chi nhánh đã chọn hiện không khả dụng"
                )
            if req.fulfillment_type == FulfillmentType.INSTANT and not is_store_open_now(
                store
            ):
                raise HTTPException(
                    status_code=400,
                    detail=f"Chi nhánh '{store.name}' hiện đang đóng cửa hoặc tạm ngừng nhận đơn",
                )

        # 2b. Verify per-branch availability & branch BOM ingredients before placing order
        avail_map = evaluate_products_availability_for_store(
            session, serving_store_id, sorted_pids
        )
        for pid in sorted_pids:
            ok, manual_r, bom_r = avail_map.get(pid, (True, None, None))
            if not ok:
                pname = prod_map[pid].name if pid in prod_map else str(pid)
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"'{pname}' hiện không thể phục vụ tại chi nhánh đã chọn: {manual_r or bom_r}",
                )

        # 3. Lock active FlashSales for non-custom single items & compute item snapshots
        flash_qty_by_product: dict[uuid.UUID, int] = {}
        for ci in cart_items:
            if ci.second_half_product_id is None and not (
                ci.custom_config and ci.custom_config.get("is_custom_builder")
            ):
                flash_qty_by_product[ci.product_id] = (
                    flash_qty_by_product.get(ci.product_id, 0) + ci.quantity
                )
        active_flash_map = get_active_flash_sales_map(
            session, list(flash_qty_by_product.keys()), for_update=True
        )
        applied_flash_sales: list[tuple[FlashSale, int]] = []
        flash_price_by_product: dict[uuid.UUID, int] = {}
        has_non_stackable_flash = False
        for pid, qty in flash_qty_by_product.items():
            fs = active_flash_map.get(pid)
            if fs is not None and fs.sold_count + qty <= fs.stock_limit:
                flash_price_by_product[pid] = int(fs.flash_price)
                applied_flash_sales.append((fs, qty))
                if not fs.allow_voucher_stack:
                    has_non_stackable_flash = True

        items_by_store = build_configured_lines_by_store(
            session,
            cart_items,
            store_ids,
            prod_map,
            forced_store_id=serving_store_id,
            flash_price_by_product=flash_price_by_product,
        )

        # 4. Lock all requested vouchers deterministically
        requested_codes: set[str] = set()
        normalized_store_voucher_codes: dict[uuid.UUID, str] = {}
        for store_id_str, code in req.store_voucher_codes.items():
            if code and code.strip():
                try:
                    sid_uuid = uuid.UUID(store_id_str)
                except ValueError:
                    raise HTTPException(
                        status_code=400, detail=f"Invalid store ID: {store_id_str}"
                    )
                if sid_uuid not in store_map:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Store voucher provided for a store not in cart: {store_id_str}",
                    )
                norm_code = code.strip().upper()
                normalized_store_voucher_codes[sid_uuid] = norm_code
                requested_codes.add(norm_code)

        norm_platform_code: str | None = None
        if req.platform_voucher_code and req.platform_voucher_code.strip():
            norm_platform_code = req.platform_voucher_code.strip().upper()
            requested_codes.add(norm_platform_code)

        norm_shipping_code: str | None = None
        if req.shipping_voucher_code and req.shipping_voucher_code.strip():
            norm_shipping_code = req.shipping_voucher_code.strip().upper()
            requested_codes.add(norm_shipping_code)

        voucher_by_code: dict[str, Voucher] = {}
        if requested_codes:
            locked_vouchers = list(
                session.exec(
                    select(Voucher)
                    .where(col(Voucher.code).in_(sorted(requested_codes)))
                    .order_by(col(Voucher.id).asc())
                    .with_for_update()
                    .execution_options(populate_existing=True)
                ).all()
            )
            voucher_by_code = {v.code: v for v in locked_vouchers}

        # 5. Compute sub-order subtotals & store discounts
        sub_calcs: list[dict[str, Any]] = [
            compute_sub_order_calculation(
                session,
                user_id=user.id,
                store=store_map[sid],
                store_lines=items_by_store[sid],
                fulfillment_type=req.fulfillment_type,
                to_district=shipping_snapshot["district"],
                to_city=shipping_snapshot.get("city", "TP.HCM"),
                delivery_mode=req.delivery_mode,
                store_voucher_code=normalized_store_voucher_codes.get(sid),
                voucher_by_code=voucher_by_code,
            )
            for sid in store_ids
        ]

        # Build product & category context for product/category-scoped vouchers
        cart_product_ids = list(all_product_ids)
        cart_categories = list(
            {prod_map[pid].category for pid in all_product_ids if pid in prod_map}
        )
        product_subtotals: dict[str, int] = {}
        category_subtotals: dict[str, int] = {}
        for calc in sub_calcs:
            for ci, primary, second_half, _mods, unit_price in calc["lines"]:
                line_total = unit_price * ci.quantity
                pid_str = str(primary.id)
                product_subtotals[pid_str] = (
                    product_subtotals.get(pid_str, 0) + line_total
                )
                if second_half is not None:
                    sh_str = str(second_half.id)
                    product_subtotals[sh_str] = (
                        product_subtotals.get(sh_str, 0) + line_total
                    )
                cat_key = str(primary.category).upper()
                category_subtotals[cat_key] = (
                    category_subtotals.get(cat_key, 0) + line_total
                )

        # 6. Compute & allocate Order Discount Voucher + Shipping/Freeship Voucher (dual-slot stacking)
        platform_voucher: Voucher | None = None
        shipping_voucher: Voucher | None = None
        total_net_after_store = sum(c["net_after_store"] for c in sub_calcs)
        total_shipping = sum(c["shipping_fee"] for c in sub_calcs)
        platform_allocs = [0] * len(sub_calcs)
        total_plat_discount = 0
        total_ship_discount = 0

        if norm_platform_code is not None:
            platform_voucher = voucher_by_code.get(norm_platform_code)
            if not platform_voucher:
                raise HTTPException(
                    status_code=404,
                    detail=f"Không tìm thấy mã voucher '{norm_platform_code}'",
                )
            if platform_voucher.scope != VoucherScope.PLATFORM:
                raise HTTPException(
                    status_code=400,
                    detail=f"Voucher '{norm_platform_code}' không phải voucher toàn sàn",
                )

        if norm_shipping_code is not None:
            shipping_voucher = voucher_by_code.get(norm_shipping_code)
            if not shipping_voucher:
                raise HTTPException(
                    status_code=404,
                    detail=f"Không tìm thấy mã voucher vận chuyển '{norm_shipping_code}'",
                )
            if shipping_voucher.scope != VoucherScope.PLATFORM:
                raise HTTPException(
                    status_code=400,
                    detail=f"Voucher '{norm_shipping_code}' không phải voucher vận chuyển toàn sàn",
                )

        # Handle backward-compatible case: single FREESHIP passed in platform_voucher_code
        if (
            platform_voucher is not None
            and shipping_voucher is None
            and platform_voucher.discount_type == DiscountType.FREESHIP
        ):
            shipping_voucher = platform_voucher
            platform_voucher = None

        # Enforce dual-slot stacking rules (1 order-discount + 1 freeship, respecting is_stackable across store vouchers too)
        active_store_vouchers = [
            c["store_voucher"] for c in sub_calcs if c["store_voucher"] is not None
        ]
        if platform_voucher is not None or shipping_voucher is not None or active_store_vouchers:
            try:
                validate_voucher_stacking(
                    platform_voucher,
                    shipping_voucher,
                    store_vouchers=active_store_vouchers,
                )
            except ValueError as exc:
                raise HTTPException(status_code=400, detail=str(exc))

        # Enforce Flash Sale allow_voucher_stack policy
        if has_non_stackable_flash and (
            platform_voucher is not None
            or shipping_voucher is not None
            or len(active_store_vouchers) > 0
        ):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Đơn hàng có sản phẩm Flash Sale không hỗ trợ áp dụng kèm voucher giảm giá.",
            )

        if platform_voucher is not None:
            p_ok, p_reason, total_plat_discount = evaluate_voucher_eligibility(
                session,
                platform_voucher,
                subtotal=total_net_after_store,
                shipping_fee=total_shipping,
                user_id=user.id,
                store_id=serving_store_id,
                delivery_mode=req.delivery_mode.value,
                product_ids=cart_product_ids,
                categories=cart_categories,
                product_subtotals=product_subtotals,
                category_subtotals=category_subtotals,
            )
            if not p_ok:
                code_err = (
                    status.HTTP_409_CONFLICT
                    if p_reason and ("hết lượt" in p_reason.lower() or "giới hạn" in p_reason.lower())
                    else status.HTTP_400_BAD_REQUEST
                )
                raise HTTPException(
                    status_code=code_err, detail=p_reason or "Voucher giảm giá không hợp lệ"
                )
            platform_allocs = allocate_platform_discount(
                [c["net_after_store"] for c in sub_calcs], total_plat_discount
            )

        if shipping_voucher is not None:
            s_ok, s_reason, total_ship_discount = evaluate_voucher_eligibility(
                session,
                shipping_voucher,
                subtotal=total_net_after_store,
                shipping_fee=total_shipping,
                user_id=user.id,
                store_id=serving_store_id,
                delivery_mode=req.delivery_mode.value,
                product_ids=cart_product_ids,
                categories=cart_categories,
                product_subtotals=product_subtotals,
                category_subtotals=category_subtotals,
            )
            if not s_ok:
                code_err = (
                    status.HTTP_409_CONFLICT
                    if s_reason and ("hết lượt" in s_reason.lower() or "giới hạn" in s_reason.lower())
                    else status.HTTP_400_BAD_REQUEST
                )
                raise HTTPException(
                    status_code=code_err,
                    detail=s_reason or "Voucher vận chuyển không hợp lệ",
                )
            ship_allocs = allocate_platform_discount(
                [c["shipping_fee"] for c in sub_calcs], total_ship_discount
            )
            for idx, s_disc in enumerate(ship_allocs):
                sub_calcs[idx]["platform_shipping_subsidy"] = (
                    sub_calcs[idx].get("platform_shipping_subsidy", 0) + s_disc
                )
                sub_calcs[idx]["shipping_fee"] = max(
                    0, sub_calcs[idx]["shipping_fee"] - s_disc
                )

        # 7. Finalize customer_paid & grand_total
        grand_total = 0
        for idx, calc in enumerate(sub_calcs):
            p_alloc = platform_allocs[idx]
            calc["platform_discount_allocated"] = p_alloc
            calc["customer_paid"] = (
                max(0, calc["net_after_store"] - p_alloc) + calc["shipping_fee"]
            )
            grand_total += calc["customer_paid"]

        if req.payment_method == PaymentMethod.VNPAY and grand_total <= 0:
            raise HTTPException(
                status_code=400,
                detail="VNPay cannot process 0 VND orders. Please choose COD or adjust vouchers.",
            )
        if (
            req.payment_method == PaymentMethod.COD
            and grand_total > settings.MAX_COD_ORDER_TOTAL_VND
        ):
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Đơn hàng COD vượt quá hạn mức {settings.MAX_COD_ORDER_TOTAL_VND:,}đ. "
                    "Vui lòng thanh toán trực tuyến qua VNPay để xác nhận đơn."
                ),
            )

        # 8. Mutate inventory, Flash Sale quota & voucher usage atomically
        flash_sale_by_product: dict[uuid.UUID, uuid.UUID] = {}
        for fs, fs_qty in applied_flash_sales:
            fs.sold_count += fs_qty
            flash_sale_by_product[fs.product_id] = fs.id
            session.add(fs)

        if req.fulfillment_type == FulfillmentType.STANDARD:
            for pid, needed in required_qty_by_product.items():
                prod = prod_map[pid]
                assert prod.stock_quantity is not None
                prod.stock_quantity -= needed
                session.add(prod)

        for calc in sub_calcs:
            sv = calc["store_voucher"]
            if sv is not None:
                sv.used_count += 1
                session.add(sv)

        # Enforce Flash Sale allow_voucher_stack policy
        if has_non_stackable_flash and (
            platform_voucher is not None
            or shipping_voucher is not None
            or len(active_store_vouchers) > 0
        ):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Đơn hàng có sản phẩm Flash Sale không hỗ trợ áp dụng kèm voucher giảm giá.",
            )

        if platform_voucher is not None:
            platform_voucher.used_count += 1
            session.add(platform_voucher)

        if shipping_voucher is not None:
            shipping_voucher.used_count += 1
            session.add(shipping_voucher)

        # 9. Persist Order, SubOrders, OrderItems, OrderItemModifiers, VoucherUsages & Idempotency
        order = Order(
            customer_id=user.id,
            store_id=serving_store_id,
            fulfillment_type=req.fulfillment_type,
            payment_method=req.payment_method,
            payment_status=PaymentStatus.UNPAID,
            payment_txn_ref=generate_txn_ref(),
            delivery_mode=req.delivery_mode.value,
            scheduled_at=req.scheduled_at,
            customer_note=req.customer_note.strip() if req.customer_note else None,
            platform_voucher_id=platform_voucher.id if platform_voucher else None,
            shipping_voucher_id=shipping_voucher.id if shipping_voucher else None,
            grand_total=grand_total,
            shipping_address_snapshot=shipping_snapshot,
            pii_consent_accepted_at=(
                get_datetime_utc() if req.pii_consent_accepted else None
            ),
        )
        session.add(order)
        session.flush()

        if clean_idem_key:
            session.add(
                CheckoutIdempotency(
                    user_id=user.id,
                    idempotency_key=clean_idem_key,
                    order_id=order.id,
                )
            )

        # Enforce Flash Sale allow_voucher_stack policy
        if has_non_stackable_flash and (
            platform_voucher is not None
            or shipping_voucher is not None
            or len(active_store_vouchers) > 0
        ):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Đơn hàng có sản phẩm Flash Sale không hỗ trợ áp dụng kèm voucher giảm giá.",
            )

        if platform_voucher is not None:
            session.add(
                VoucherUsage(
                    voucher_id=platform_voucher.id,
                    user_id=user.id,
                    order_id=order.id,
                    discount_amount=total_plat_discount,
                )
            )

        if shipping_voucher is not None:
            session.add(
                VoucherUsage(
                    voucher_id=shipping_voucher.id,
                    user_id=user.id,
                    order_id=order.id,
                    discount_amount=total_ship_discount,
                )
            )

        for calc in sub_calcs:
            sub_order = SubOrder(
                order_id=order.id,
                store_id=calc["store"].id,
                status=OrderStatus.PENDING,
                tracker_stage=TrackerStage.PENDING.value,
                store_voucher_id=(
                    calc["store_voucher"].id if calc["store_voucher"] else None
                ),
                subtotal=calc["subtotal"],
                store_discount=calc["store_discount"],
                platform_discount_allocated=calc["platform_discount_allocated"],
                original_shipping_fee=calc["original_shipping_fee"],
                store_shipping_subsidy=calc["store_shipping_subsidy"],
                platform_shipping_subsidy=calc["platform_shipping_subsidy"],
                shipping_fee=calc["shipping_fee"],
                commission_rate_snapshot=calc["commission_rate"],
                customer_paid=calc["customer_paid"],
                platform_fee=calc["platform_fee"],
                merchant_payout=calc["merchant_payout"],
            )
            session.add(sub_order)
            session.flush()

            session.add(
                OrderStatusHistory(
                    sub_order_id=sub_order.id,
                    status=OrderStatus.PENDING.value,
                    tracker_stage=TrackerStage.PENDING.value,
                    note="Đơn hàng đã được tiếp nhận, đang chờ cửa hàng xác nhận",
                    changed_by_id=user.id,
                )
            )

            if calc["store_voucher"] is not None:
                session.add(
                    VoucherUsage(
                        voucher_id=calc["store_voucher"].id,
                        user_id=user.id,
                        order_id=order.id,
                        sub_order_id=sub_order.id,
                        discount_amount=int(
                            calc["store_discount"] + calc["store_shipping_subsidy"]
                        ),
                    )
                )

            for ci, primary, second_half, selected_mods, unit_price in calc["lines"]:
                primary.sold_count = (primary.sold_count or 0) + ci.quantity
                session.add(primary)
                is_custom = bool(
                    ci.custom_config and ci.custom_config.get("is_custom_builder")
                )
                snap_name = (
                    f"{ci.custom_config.get('pizza_name', primary.name)} (Size {ci.custom_config.get('size', 'M')})"
                    if is_custom and ci.custom_config
                    else primary.name
                )
                oi = OrderItem(
                    sub_order_id=sub_order.id,
                    product_id=primary.id,
                    flash_sale_id=flash_sale_by_product.get(primary.id),
                    second_half_product_id=second_half.id if second_half else None,
                    product_name_snapshot=snap_name,
                    second_half_name_snapshot=second_half.name if second_half else None,
                    unit_price_snapshot=unit_price,
                    quantity=ci.quantity,
                    line_total=unit_price * ci.quantity,
                    note=ci.note,
                    custom_config=ci.custom_config if is_custom else None,
                )
                session.add(oi)
                session.flush()

                if is_custom and ci.custom_config:
                    for ing in ci.custom_config.get("ingredients", []):
                        session.add(
                            OrderItemModifier(
                                order_item_id=oi.id,
                                modifier_id=None,
                                modifier_name_snapshot=str(ing.get("name", ""))[:120],
                                price_delta_snapshot=max(0, int(ing.get("price", 0))),
                            )
                        )
                else:
                    for mod in selected_mods:
                        session.add(
                            OrderItemModifier(
                                order_item_id=oi.id,
                                modifier_id=mod.id,
                                modifier_name_snapshot=mod.name,
                                price_delta_snapshot=mod.price_delta,
                            )
                        )

        # 10. Clear checked-out cart items & create in-app notification
        session.execute(delete(CartItem).where(col(CartItem.cart_id) == cart.id))
        session.add(
            Notification(
                user_id=user.id,
                title=f"Đặt hàng thành công · {order.payment_txn_ref}",
                message=f"Đơn hàng trị giá {order.grand_total:,}đ đã được gửi tới bếp. Theo dõi tiến trình trực tiếp tại Pizza Tracker!",
                notif_type="ORDER",
                link_url=f"/track?code={order.payment_txn_ref}",
            )
        )
        session.commit()
        session.refresh(order)

        logger.info(
            "Order %s created (%s, grand_total=%d VND, dest=%s)",
            order.id,
            str(order.fulfillment_type),
            order.grand_total,
            redact_shipping_snapshot(shipping_snapshot),
        )
        return order
    except Exception:
        session.rollback()
        raise
