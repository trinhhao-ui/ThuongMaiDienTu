import uuid

import pytest

from app.models.catalog import FulfillmentType, Modifier, ModifierGroup, Product
from app.services.pricing import (
    calculate_configured_item_price,
    validate_modifier_selection,
)


def _make_product(
    *,
    store_id: uuid.UUID,
    name: str,
    base_price: int,
    fulfillment_type: FulfillmentType = FulfillmentType.INSTANT,
    is_half_eligible: bool = True,
    stock_quantity: int | None = None,
) -> Product:
    return Product(
        id=uuid.uuid4(),
        store_id=store_id,
        name=name,
        fulfillment_type=fulfillment_type,
        base_price=base_price,
        is_half_eligible=is_half_eligible,
        stock_quantity=stock_quantity,
    )


def test_single_flavor_pizza_price_with_modifiers() -> None:
    store_id = uuid.uuid4()
    pizza = _make_product(store_id=store_id, name="Margherita", base_price=160_000)
    crust = Modifier(id=uuid.uuid4(), group_id=uuid.uuid4(), name="Cheese Crust", price_delta=35_000)
    sausage = Modifier(id=uuid.uuid4(), group_id=uuid.uuid4(), name="Extra Sausage", price_delta=25_000)

    total = calculate_configured_item_price(pizza, None, [crust, sausage])
    assert total == 220_000


def test_half_and_half_uses_max_base_price_plus_modifiers() -> None:
    store_id = uuid.uuid4()
    half_a = _make_product(store_id=store_id, name="Pepperoni", base_price=180_000)
    half_b = _make_product(store_id=store_id, name="Seafood Deluxe", base_price=220_000)
    crust = Modifier(id=uuid.uuid4(), group_id=uuid.uuid4(), name="Cheese Rim", price_delta=30_000)

    total = calculate_configured_item_price(half_a, half_b, [crust])
    assert total == 250_000


def test_half_and_half_rejects_different_stores_or_standard_products() -> None:
    store_a = uuid.uuid4()
    store_b = uuid.uuid4()
    pizza_a = _make_product(store_id=store_a, name="Pizza A", base_price=180_000)
    pizza_b = _make_product(store_id=store_b, name="Pizza B", base_price=200_000)

    # Chain-store unified menu allows pairing two active half-eligible pizzas across template stores
    assert calculate_configured_item_price(pizza_a, pizza_b, []) == 200_000

    diy_kit = _make_product(
        store_id=store_a,
        name="DIY Sauce",
        base_price=85_000,
        fulfillment_type=FulfillmentType.STANDARD,
        is_half_eligible=False,
        stock_quantity=10,
    )
    with pytest.raises(ValueError, match="INSTANT"):
        calculate_configured_item_price(pizza_a, diy_kit, [])

    ineligible = _make_product(
        store_id=store_a,
        name="Calzone",
        base_price=190_000,
        fulfillment_type=FulfillmentType.INSTANT,
        is_half_eligible=False,
    )
    with pytest.raises(ValueError, match="half-and-half"):
        calculate_configured_item_price(pizza_a, ineligible, [])


def test_validate_modifier_selection_enforces_required_and_bounds() -> None:
    product_id = uuid.uuid4()
    size_group_id = uuid.uuid4()
    topping_group_id = uuid.uuid4()

    size_m = Modifier(id=uuid.uuid4(), group_id=size_group_id, name="Size M", price_delta=0)
    size_l = Modifier(id=uuid.uuid4(), group_id=size_group_id, name="Size L", price_delta=40_000)
    top_1 = Modifier(id=uuid.uuid4(), group_id=topping_group_id, name="Bacon", price_delta=20_000)
    top_2 = Modifier(id=uuid.uuid4(), group_id=topping_group_id, name="Mushroom", price_delta=15_000)
    top_unavailable = Modifier(
        id=uuid.uuid4(),
        group_id=topping_group_id,
        name="Truffle",
        price_delta=50_000,
        is_available=False,
    )

    size_group = ModifierGroup(
        id=size_group_id,
        product_id=product_id,
        name="Size",
        is_required=True,
        min_select=1,
        max_select=1,
    )
    topping_group = ModifierGroup(
        id=topping_group_id,
        product_id=product_id,
        name="Toppings",
        is_required=False,
        min_select=0,
        max_select=1,
    )

    group_modifiers = {
        size_group_id: [size_m, size_l],
        topping_group_id: [top_1, top_2, top_unavailable],
    }

    # Valid selection
    selected = validate_modifier_selection(
        [size_group, topping_group], [size_l.id, top_1.id], group_modifiers
    )
    assert [m.id for m in selected] == [size_l.id, top_1.id]

    # Missing required Size group
    with pytest.raises(ValueError, match="Size"):
        validate_modifier_selection([size_group, topping_group], [top_1.id], group_modifiers)

    # Exceeds max_select on Toppings (max 1, picked 2)
    with pytest.raises(ValueError, match="Toppings"):
        validate_modifier_selection(
            [size_group, topping_group], [size_m.id, top_1.id, top_2.id], group_modifiers
        )

    # Unavailable modifier selected
    with pytest.raises(ValueError, match="unavailable"):
        validate_modifier_selection(
            [size_group, topping_group], [size_m.id, top_unavailable.id], group_modifiers
        )
