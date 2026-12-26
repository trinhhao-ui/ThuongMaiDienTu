from datetime import UTC, datetime
from decimal import ROUND_HALF_UP, Decimal

from app.models.voucher import DiscountType, Voucher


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
        raise ValueError(f"Voucher '{voucher.code}' is inactive")
    if ref_now < _as_utc(voucher.valid_from) or ref_now > _as_utc(voucher.valid_to):
        raise ValueError(f"Voucher '{voucher.code}' is expired or not yet active")
    if voucher.used_count >= voucher.usage_limit:
        raise ValueError(f"Voucher '{voucher.code}' has reached its usage limit")
    if subtotal < voucher.min_order_amount:
        raise ValueError(
            f"Voucher '{voucher.code}' requires minimum order amount of {voucher.min_order_amount} VND"
        )


def calculate_discount(
    voucher: Voucher,
    *,
    subtotal: int,
    shipping_fee: int = 0,
    now: datetime | None = None,
) -> int:
    """Validate voucher and compute integer VND discount."""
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
        raise ValueError(f"Unsupported discount type: {voucher.discount_type}")

    return max(0, int(discount))


def allocate_platform_discount(
    sub_net_amounts: list[int],
    total_platform_discount: int,
) -> list[int]:
    """Pro-rata allocate platform discount across sub-orders with zero rounding drift.

    Guarantees:
    - 0 <= allocated[i] <= sub_net_amounts[i]
    - sum(allocated) == min(total_platform_discount, sum(sub_net_amounts))
    """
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
    # Place remainder in the last sub-order, spilling back if capped by its net amount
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
