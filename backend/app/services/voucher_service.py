"""Comprehensive Voucher Eligibility, Stacking, Auto-Best Combo & Allocation Engine."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from decimal import ROUND_HALF_UP, Decimal

from sqlmodel import Session, col, func, select

from app.models.order import Order, OrderStatus, SubOrder
from app.models.voucher import (
    BestVoucherCombo,
    CheckoutVoucherOption,
    DiscountType,
    Voucher,
    VoucherUsage,
)


def _as_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def validate_voucher(
    voucher: Voucher,
    *,
    subtotal: int,
    now: datetime | None = None,
) -> None:
    ref_now = _as_utc(now) if now is not None else datetime.now(UTC)
    if not voucher.is_active:
        raise ValueError(f"Voucher '{voucher.code}' hiện đang tạm tắt")
    if ref_now < _as_utc(voucher.valid_from):
        raise ValueError(f"Voucher '{voucher.code}' chưa đến thời gian áp dụng")
    if not voucher.no_expiry and ref_now > _as_utc(voucher.valid_to):
        raise ValueError(f"Voucher '{voucher.code}' đã hết hạn sử dụng")
    if not voucher.unlimited_usage and voucher.used_count >= voucher.usage_limit:
        raise ValueError(f"Voucher '{voucher.code}' đã hết lượt sử dụng")
    if subtotal < voucher.min_order_amount:
        missing = voucher.min_order_amount - subtotal
        raise ValueError(
            f"Đơn hàng chưa đạt giá trị tối thiểu {voucher.min_order_amount:,}đ "
            f"(cần thêm {missing:,}đ)"
        )


def calculate_discount(
    voucher: Voucher,
    *,
    subtotal: int,
    shipping_fee: int = 0,
    now: datetime | None = None,
) -> int:
    """Validate basic voucher constraints and compute integer VND discount."""
    validate_voucher(voucher, subtotal=subtotal, now=now)

    if voucher.discount_type == DiscountType.FIXED:
        discount = min(int(voucher.discount_value), int(subtotal))
    elif voucher.discount_type == DiscountType.PERCENT:
        raw = int(
            (Decimal(subtotal) * Decimal(voucher.discount_value) / Decimal(100)).quantize(
                Decimal("1"), rounding=ROUND_HALF_UP
            )
        )
        if voucher.max_discount is not None:
            raw = min(raw, int(voucher.max_discount))
        discount = min(raw, int(subtotal))
    elif voucher.discount_type == DiscountType.FREESHIP:
        cap = int(voucher.discount_value)
        if voucher.max_discount is not None:
            cap = min(cap, int(voucher.max_discount))
        discount = min(cap, int(shipping_fee))
    else:
        raise ValueError(f"Loại voucher không hỗ trợ: {voucher.discount_type}")

    return max(0, int(discount))


def evaluate_voucher_eligibility(
    session: Session,
    voucher: Voucher,
    *,
    subtotal: int,
    shipping_fee: int = 0,
    user_id: uuid.UUID | None = None,
    store_id: uuid.UUID | None = None,
    delivery_mode: str = "DELIVERY",
    product_ids: list[uuid.UUID] | None = None,
    categories: list[str] | None = None,
    product_subtotals: dict[str, int] | None = None,
    category_subtotals: dict[str, int] | None = None,
    now: datetime | None = None,
) -> tuple[bool, str | None, int]:
    """Evaluate ALL business rules for a voucher and return (eligible, reason, discount_amount)."""
    ref_now = _as_utc(now) if now is not None else datetime.now(UTC)

    # 1. Active & Time checks
    if not voucher.is_active:
        return False, "Voucher hiện đang tạm ngưng áp dụng", 0
    if ref_now < _as_utc(voucher.valid_from):
        return False, "Voucher chưa đến ngày bắt đầu áp dụng", 0
    if not voucher.no_expiry and ref_now > _as_utc(voucher.valid_to):
        return False, "Voucher đã hết hạn sử dụng", 0

    # 2. Global usage limit
    if not voucher.unlimited_usage and voucher.used_count >= voucher.usage_limit:
        return False, "Voucher đã hết lượt sử dụng", 0

    # 3. Assigned personal user check
    if voucher.assigned_user_id is not None:
        if user_id is None or voucher.assigned_user_id != user_id:
            return False, "Voucher chỉ dành riêng cho tài khoản được chỉ định", 0

    # 4. Audience & per-user limit checks (when user is known)
    if user_id is not None:
        if voucher.max_uses_per_user is not None:
            used_by_user = int(
                session.exec(
                    select(func.count())
                    .select_from(VoucherUsage)
                    .where(
                        VoucherUsage.voucher_id == voucher.id,
                        VoucherUsage.user_id == user_id,
                        VoucherUsage.is_restored == False,  # noqa: E712
                    )
                ).one()
            )
            if used_by_user >= voucher.max_uses_per_user:
                return (
                    False,
                    f"Bạn đã sử dụng hết {voucher.max_uses_per_user} lượt cho mã này",
                    0,
                )

        if voucher.first_order_only or voucher.target_audience == "NEW_CUSTOMER":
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
                return False, "Voucher chỉ áp dụng cho khách hàng mới (đơn đầu tiên)", 0

        if voucher.target_audience == "LOYAL":
            completed_orders = int(
                session.exec(
                    select(func.count())
                    .select_from(SubOrder)
                    .join(Order, col(SubOrder.order_id) == col(Order.id))
                    .where(
                        Order.customer_id == user_id,
                        col(SubOrder.status) == OrderStatus.COMPLETED.value,
                    )
                ).one()
            )
            if completed_orders < 1:
                return False, "Voucher chỉ dành cho khách hàng thân thiết (đã có đơn hoàn thành)", 0
    elif voucher.first_order_only or voucher.target_audience in {"NEW_CUSTOMER", "LOYAL", "SPECIFIC_USER"}:
        return False, "Vui lòng đăng nhập để sử dụng voucher này", 0

    # 5. Delivery mode check
    if voucher.applicable_delivery_modes:
        allowed_modes = {m.upper() for m in voucher.applicable_delivery_modes}
        if delivery_mode.upper() not in allowed_modes:
            return (
                False,
                "Voucher không áp dụng cho phương thức nhận hàng đang chọn",
                0,
            )
    if voucher.discount_type == DiscountType.FREESHIP and delivery_mode.upper() == "PICKUP":
        return False, "Đơn đến quán lấy đã miễn phí giao hàng (0đ)", 0

    # 6. Branch / Store scope check
    if voucher.applicable_store_ids:
        allowed_stores = {str(s) for s in voucher.applicable_store_ids}
        if store_id is None or str(store_id) not in allowed_stores:
            return False, "Voucher không áp dụng tại chi nhánh bạn đang chọn", 0
    elif voucher.store_id is not None and (
        store_id is None or voucher.store_id != store_id
    ):
        return False, "Voucher chỉ áp dụng tại chi nhánh phát hành", 0

    # 7. Product & Category scope check
    eligible_subtotal = subtotal
    if voucher.applicable_product_ids:
        allowed_pids = {str(p) for p in voucher.applicable_product_ids}
        cart_pid_strs = {str(p) for p in (product_ids or [])}
        matched_pids = cart_pid_strs.intersection(allowed_pids)
        if not matched_pids:
            return False, "Voucher chỉ áp dụng cho sản phẩm cụ thể chưa có trong giỏ", 0
        if product_subtotals:
            eligible_subtotal = sum(
                int(product_subtotals.get(pid, 0)) for pid in matched_pids
            )

    if voucher.applicable_categories:
        allowed_cats = {c.upper() for c in voucher.applicable_categories}
        cart_cats = {c.upper() for c in (categories or [])}
        matched_cats = cart_cats.intersection(allowed_cats)
        if not matched_cats:
            return False, "Voucher chỉ áp dụng cho danh mục món cụ thể chưa có trong giỏ", 0
        if category_subtotals:
            cat_eligible = sum(
                int(category_subtotals.get(cat, 0)) for cat in matched_cats
            )
            eligible_subtotal = min(eligible_subtotal, cat_eligible)

    # 8. Min order amount check (use eligible_subtotal when scoped to products/categories)
    min_order_base = (
        eligible_subtotal
        if (voucher.applicable_product_ids or voucher.applicable_categories)
        else subtotal
    )
    if min_order_base < voucher.min_order_amount:
        missing = voucher.min_order_amount - min_order_base
        return (
            False,
            f"Đơn chưa đạt tối thiểu {voucher.min_order_amount:,}đ (cần thêm {missing:,}đ)",
            0,
        )

    # 9. Compute exact discount
    if voucher.discount_type == DiscountType.FIXED:
        discount = min(int(voucher.discount_value), int(eligible_subtotal))
    elif voucher.discount_type == DiscountType.PERCENT:
        raw = int(
            (
                Decimal(eligible_subtotal)
                * Decimal(voucher.discount_value)
                / Decimal(100)
            ).quantize(Decimal("1"), rounding=ROUND_HALF_UP)
        )
        if voucher.max_discount is not None:
            raw = min(raw, int(voucher.max_discount))
        discount = min(raw, int(eligible_subtotal))
    elif voucher.discount_type == DiscountType.FREESHIP:
        cap = int(voucher.discount_value)
        if voucher.max_discount is not None:
            cap = min(cap, int(voucher.max_discount))
        discount = min(cap, int(shipping_fee))
    else:
        return False, "Loại voucher không hợp lệ", 0

    return True, None, max(0, int(discount))


def validate_voucher_stacking(
    discount_voucher: Voucher | None,
    shipping_voucher: Voucher | None,
    *,
    store_vouchers: list[Voucher] | None = None,
) -> None:
    """Enforce dual-slot stacking rules: max 1 order-discount + 1 freeship, respecting is_stackable."""
    if discount_voucher is not None and discount_voucher.discount_type == DiscountType.FREESHIP:
        raise ValueError(
            f"Mã '{discount_voucher.code}' là voucher Freeship — vui lòng chọn vào mục Voucher vận chuyển."
        )
    if shipping_voucher is not None and shipping_voucher.discount_type != DiscountType.FREESHIP:
        raise ValueError(
            f"Không thể kết hợp 2 voucher giảm giá cùng nhóm ('{shipping_voucher.code}' không phải voucher Freeship)."
        )
    if discount_voucher is not None and shipping_voucher is not None:
        if discount_voucher.id == shipping_voucher.id:
            raise ValueError("Không thể áp dụng cùng một mã voucher hai lần.")
        if not discount_voucher.is_stackable:
            raise ValueError(
                f"Voucher '{discount_voucher.code}' không được phép kết hợp với voucher khác."
            )
        if not shipping_voucher.is_stackable:
            raise ValueError(
                f"Voucher vận chuyển '{shipping_voucher.code}' không được phép kết hợp với voucher khác."
            )
    if store_vouchers:
        other_vouchers = [v for v in (discount_voucher, shipping_voucher) if v is not None]
        if other_vouchers:
            for sv in store_vouchers:
                if not sv.is_stackable:
                    raise ValueError(
                        f"Voucher chi nhánh '{sv.code}' không được phép kết hợp với voucher toàn sàn."
                    )
                for ov in other_vouchers:
                    if not ov.is_stackable:
                        raise ValueError(
                            f"Voucher '{ov.code}' không được phép kết hợp với voucher chi nhánh."
                        )


def recommend_best_voucher_combo(
    discount_options: list[CheckoutVoucherOption],
    shipping_options: list[CheckoutVoucherOption],
) -> BestVoucherCombo:
    """Pick the single best eligible combination (order discount + freeship) respecting is_stackable."""
    best = BestVoucherCombo()

    elig_disc = [o for o in discount_options if o.eligible and o.estimated_discount > 0]
    elig_ship = [o for o in shipping_options if o.eligible and o.estimated_discount > 0]

    # Single discount only
    for d in elig_disc:
        if d.estimated_discount > best.total_savings:
            best = BestVoucherCombo(
                discount_voucher_code=d.voucher.code,
                shipping_voucher_code=None,
                discount_amount=d.estimated_discount,
                shipping_discount_amount=0,
                total_savings=d.estimated_discount,
            )

    # Single freeship only
    for s in elig_ship:
        if s.estimated_discount > best.total_savings:
            best = BestVoucherCombo(
                discount_voucher_code=None,
                shipping_voucher_code=s.voucher.code,
                discount_amount=0,
                shipping_discount_amount=s.estimated_discount,
                total_savings=s.estimated_discount,
            )

    # Stacked pairs (both must have is_stackable=True)
    for d in elig_disc:
        if not d.voucher.is_stackable:
            continue
        for s in elig_ship:
            if not s.voucher.is_stackable:
                continue
            total = d.estimated_discount + s.estimated_discount
            if total > best.total_savings:
                best = BestVoucherCombo(
                    discount_voucher_code=d.voucher.code,
                    shipping_voucher_code=s.voucher.code,
                    discount_amount=d.estimated_discount,
                    shipping_discount_amount=s.estimated_discount,
                    total_savings=total,
                )

    return best


def allocate_platform_discount(
    sub_net_amounts: list[int],
    total_platform_discount: int,
) -> list[int]:
    """Pro-rata allocate platform discount across sub-orders with zero rounding drift."""
    n = len(sub_net_amounts)
    if n == 0:
        return []
    total_net = sum(max(0, x) for x in sub_net_amounts)
    target = min(max(0, int(total_platform_discount)), total_net)
    if target == 0 or total_net == 0:
        return [0] * n

    allocations: list[int] = [0] * n
    allocated_so_far = 0
    for i in range(n - 1):
        share = (target * max(0, sub_net_amounts[i])) // total_net
        share = min(share, max(0, sub_net_amounts[i]))
        allocations[i] = share
        allocated_so_far += share

    remainder = target - allocated_so_far
    last_cap = max(0, sub_net_amounts[n - 1])
    allocations[n - 1] = min(remainder, last_cap)
    leftover = remainder - allocations[n - 1]

    idx = n - 2
    while leftover > 0 and idx >= 0:
        room = max(0, sub_net_amounts[idx]) - allocations[idx]
        add = min(room, leftover)
        allocations[idx] += add
        leftover -= add
        idx -= 1

    return allocations
