import uuid
from typing import Any

from fastapi import APIRouter, HTTPException
from sqlmodel import col, delete, select

from app.api.deps import CurrentUser, SessionDep
from app.models.cart import (
    Cart,
    CartItem,
    CartItemAdd,
    CartItemUpdate,
    CartPublic,
    CartType,
    CustomPizzaCartRequest,
)
from app.models.catalog import FulfillmentType, Product
from app.services.cart_service import (
    add_custom_pizza_to_cart,
    add_item_to_cart,
    build_cart_public,
    get_or_create_cart,
    update_custom_pizza_in_cart,
)

router = APIRouter(prefix="/carts", tags=["carts"])


@router.get("/{cart_type}", response_model=CartPublic)
def get_my_cart(
    cart_type: CartType,
    session: SessionDep,
    current_user: CurrentUser,
) -> Any:
    cart = get_or_create_cart(session, current_user.id, cart_type)
    return build_cart_public(session, cart)


@router.post("/items", response_model=CartPublic)
def add_cart_item(
    payload: CartItemAdd,
    session: SessionDep,
    current_user: CurrentUser,
) -> Any:
    return add_item_to_cart(session, current_user.id, payload)


@router.post("/custom-pizza", response_model=CartPublic)
def add_custom_pizza_item(
    payload: CustomPizzaCartRequest,
    session: SessionDep,
    current_user: CurrentUser,
) -> Any:
    return add_custom_pizza_to_cart(session, current_user.id, payload)


@router.put("/custom-pizza/{item_id}", response_model=CartPublic)
def edit_custom_pizza_item(
    item_id: uuid.UUID,
    payload: CustomPizzaCartRequest,
    session: SessionDep,
    current_user: CurrentUser,
) -> Any:
    return update_custom_pizza_in_cart(session, current_user.id, item_id, payload)


@router.patch("/items/{item_id}", response_model=CartPublic)
def update_cart_item(
    item_id: uuid.UUID,
    payload: CartItemUpdate,
    session: SessionDep,
    current_user: CurrentUser,
) -> Any:
    item = session.get(CartItem, item_id)
    if not item:
        raise HTTPException(status_code=404, detail="Cart item not found")
    cart = session.get(Cart, item.cart_id)
    if not cart or cart.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Cart item not found")

    product = session.get(Product, item.product_id)
    if not product or not product.is_active:
        raise HTTPException(status_code=400, detail="Product is no longer available")
    if product.fulfillment_type == FulfillmentType.STANDARD:
        sibling_qty = sum(
            ci.quantity
            for ci in session.exec(
                select(CartItem).where(
                    CartItem.cart_id == cart.id,
                    CartItem.product_id == item.product_id,
                    CartItem.id != item.id,
                )
            ).all()
        )
        if (
            product.stock_quantity is None
            or payload.quantity + sibling_qty > product.stock_quantity
        ):
            raise HTTPException(status_code=400, detail="Insufficient stock")

    item.quantity = payload.quantity
    session.add(item)
    session.commit()
    return build_cart_public(session, cart)


@router.delete("/items/{item_id}", response_model=CartPublic)
def remove_cart_item(
    item_id: uuid.UUID,
    session: SessionDep,
    current_user: CurrentUser,
) -> Any:
    item = session.get(CartItem, item_id)
    if not item:
        raise HTTPException(status_code=404, detail="Cart item not found")
    cart = session.get(Cart, item.cart_id)
    if not cart or cart.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Cart item not found")
    session.delete(item)
    session.commit()
    return build_cart_public(session, cart)


@router.delete("/{cart_type}", response_model=CartPublic)
def clear_my_cart(
    cart_type: CartType,
    session: SessionDep,
    current_user: CurrentUser,
) -> Any:
    cart = get_or_create_cart(session, current_user.id, cart_type)
    session.execute(delete(CartItem).where(col(CartItem.cart_id) == cart.id))
    session.commit()
    return build_cart_public(session, cart)
