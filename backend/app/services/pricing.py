import uuid
from collections.abc import Mapping, Sequence

from app.models.catalog import FulfillmentType, Modifier, ModifierGroup, Product


def calculate_configured_item_price(
    primary: Product,
    second_half: Product | None,
    modifiers: Sequence[Modifier],
) -> int:
    """Compute configured item unit price in integer VND.

    Half-and-Half rule: base price = max(primary.base_price, second_half.base_price).
    Unit price = base price + sum(modifier.price_delta).
    """
    if not primary.is_active:
        raise ValueError(f"Product '{primary.name}' is not active")

    base_price = int(primary.base_price)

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
        if primary.store_id != second_half.store_id:
            raise ValueError("Half-and-Half flavors must belong to the same store")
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
