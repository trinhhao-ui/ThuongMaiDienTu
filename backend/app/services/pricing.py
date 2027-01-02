import uuid
from collections.abc import Mapping, Sequence

from sqlmodel import Session, col, select

from app.models.catalog import FulfillmentType, Modifier, ModifierGroup, Product
from app.models.enterprise import FlashSale
from app.models.user import get_datetime_utc


def get_active_flash_sales_map(
    session: Session,
    product_ids: Sequence[uuid.UUID],
    *,
    for_update: bool = False,
) -> dict[uuid.UUID, FlashSale]:
    """Return active in-window FlashSales with remaining quota keyed by product_id."""
    unique_ids = sorted(set(product_ids))
    if not unique_ids:
        return {}
    now = get_datetime_utc()
    stmt = (
        select(FlashSale)
        .where(
            col(FlashSale.product_id).in_(unique_ids),
            FlashSale.is_active == True,  # noqa: E712
            col(FlashSale.starts_at) <= now,
            col(FlashSale.ends_at) >= now,
            col(FlashSale.sold_count) < col(FlashSale.stock_limit),
        )
        .order_by(col(FlashSale.id).asc())
    )
    if for_update:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    rows = list(session.exec(stmt).all())
    best_by_pid: dict[uuid.UUID, FlashSale] = {}
    for fs in rows:
        prev = best_by_pid.get(fs.product_id)
        if prev is None or fs.flash_price < prev.flash_price:
            best_by_pid[fs.product_id] = fs
    return best_by_pid


def calculate_configured_item_price(
    primary: Product,
    second_half: Product | None,
    modifiers: Sequence[Modifier],
    *,
    flash_price_override: int | None = None,
) -> int:
    """Compute configured item unit price in integer VND.

    Half-and-Half rule: base price = max(primary.base_price, second_half.base_price).
    Single-item Flash Sale: uses min(primary.base_price, flash_price_override).
    Unit price = base price + sum(modifier.price_delta).
    """
    if not primary.is_active:
        raise ValueError(f"Product '{primary.name}' is not active")

    base_price = int(primary.base_price)
    if second_half is None and flash_price_override is not None:
        base_price = min(base_price, int(flash_price_override))

    if second_half is not None:
        if primary.id == second_half.id:
            raise ValueError("Half-and-Half flavors must be two different products")
        if (
            primary.fulfillment_type != FulfillmentType.INSTANT
            or second_half.fulfillment_type != FulfillmentType.INSTANT
        ):
            raise ValueError("Half-and-Half is only allowed for INSTANT products")
        if not primary.is_half_eligible or not second_half.is_half_eligible:
            raise ValueError("Both products must be eligible for half-and-half")
        if not second_half.is_active:
            raise ValueError(f"Second half product '{second_half.name}' is not active")
        base_price = max(base_price, int(second_half.base_price))

    modifier_total = 0
    for mod in modifiers:
        if not mod.is_available:
            raise ValueError(f"Modifier '{mod.name}' is unavailable")
        modifier_total += int(mod.price_delta)

    return base_price + modifier_total


def validate_modifier_selection(
    groups: Sequence[ModifierGroup],
    selected_ids: Sequence[uuid.UUID],
    group_modifiers: Mapping[uuid.UUID, Sequence[Modifier]],
) -> list[Modifier]:
    """Validate selected modifier IDs against product's modifier group constraints."""
    unique_selected_ids = list(dict.fromkeys(selected_ids))
    modifier_by_id: dict[uuid.UUID, tuple[Modifier, uuid.UUID]] = {}

    for group in groups:
        for mod in group_modifiers.get(group.id, []):
            modifier_by_id[mod.id] = (mod, group.id)

    selected_by_group: dict[uuid.UUID, list[Modifier]] = {g.id: [] for g in groups}
    ordered_selected: list[Modifier] = []

    for mod_id in unique_selected_ids:
        entry = modifier_by_id.get(mod_id)
        if entry is None:
            raise ValueError(f"Modifier {mod_id} does not belong to this product")
        mod, group_id = entry
        if not mod.is_available:
            raise ValueError(f"Modifier '{mod.name}' is unavailable")
        selected_by_group[group_id].append(mod)
        ordered_selected.append(mod)

    for group in groups:
        count = len(selected_by_group[group.id])
        effective_min = max(1, group.min_select) if group.is_required else group.min_select
        if count < effective_min:
            raise ValueError(
                f"Modifier group '{group.name}' requires at least {effective_min} selection(s)"
            )
        if count > group.max_select:
            raise ValueError(
                f"Modifier group '{group.name}' allows at most {group.max_select} selection(s)"
            )

    return ordered_selected
