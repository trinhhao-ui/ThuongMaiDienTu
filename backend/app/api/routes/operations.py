"""Operations APIs: Pizza Kitchen Ingredient Inventory & Internal Delivery Drivers Management."""

import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from sqlmodel import col, select

from app.api.deps import (
    CurrentUser,
    SessionDep,
    require_roles,
    resolve_scoped_store_id,
)
from app.models.bom import (
    BomConsumptionReportItem,
    BomConsumptionReportPublic,
    OrderIngredientDeduction,
    ProductRecipe,
    ProductRecipeCreate,
    ProductRecipePublic,
    ProductRecipesPublic,
)
from app.models.catalog import Product
from app.models.enterprise import (
    Driver,
    DriverAssignRequest,
    DriverCreate,
    DriversPublic,
    Ingredient,
    IngredientAdjustRequest,
    IngredientCreate,
    IngredientLog,
    IngredientsPublic,
)
from app.models.user import UserRole, get_datetime_utc

router = APIRouter(tags=["operations"])


# --- Kitchen Ingredients Inventory ---
@router.get(
    "/admin/ingredients",
    response_model=IngredientsPublic,
    dependencies=[
        Depends(
            require_roles(
                UserRole.ADMIN,
                UserRole.STORE_MANAGER,
                UserRole.STAFF,
            )
        )
    ],
)
def list_ingredients(session: SessionDep, current_user: CurrentUser) -> Any:
    scoped_store_id = resolve_scoped_store_id(current_user)
    stmt = select(Ingredient)
    if scoped_store_id is not None:
        stmt = stmt.where(Ingredient.store_id == scoped_store_id)
    items = list(session.exec(stmt.order_by(col(Ingredient.name).asc())).all())
    low_count = sum(1 for ing in items if ing.stock_qty <= ing.min_threshold)
    return IngredientsPublic(data=items, low_stock_count=low_count, count=len(items))


@router.post(
    "/admin/ingredients",
    response_model=Ingredient,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.STORE_MANAGER))],
)
def create_ingredient(
    body: IngredientCreate, session: SessionDep, current_user: CurrentUser
) -> Any:
    scoped_store_id = resolve_scoped_store_id(current_user)
    ing = Ingredient.model_validate(body)
    if scoped_store_id is not None:
        # Never trust frontend store_id for STORE_MANAGER
        ing.store_id = scoped_store_id
    session.add(ing)
    session.commit()
    session.refresh(ing)
    return ing


@router.post(
    "/admin/ingredients/{ingredient_id}/adjust",
    response_model=Ingredient,
    dependencies=[
        Depends(
            require_roles(
                UserRole.ADMIN,
                UserRole.STORE_MANAGER,
                UserRole.STAFF,
            )
        )
    ],
)
def adjust_ingredient_stock(
    ingredient_id: uuid.UUID,
    body: IngredientAdjustRequest,
    session: SessionDep,
    current_user: CurrentUser,
) -> Any:
    """Atomic IN/OUT/ADJUST stock mutation preventing negative inventory."""
    scoped_store_id = resolve_scoped_store_id(current_user)
    ing = session.exec(
        select(Ingredient)
        .where(Ingredient.id == ingredient_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).first()
    if not ing:
        raise HTTPException(status_code=404, detail="Ingredient not found")
    if scoped_store_id is not None and ing.store_id != scoped_store_id:
        raise HTTPException(
            status_code=403,
            detail="Bạn chỉ được phép điều chỉnh tồn kho thuộc chi nhánh mình phụ trách.",
        )

    if current_user.role == UserRole.STAFF and body.action != "OUT":
        raise HTTPException(
            status_code=403,
            detail="Nhân viên bếp chỉ có quyền xuất kho (OUT). Nhập kho / kiểm kê do Quản lý chi nhánh hoặc Admin thực hiện.",
        )

    if body.action == "IN":
        delta = body.qty
        new_qty = round(ing.stock_qty + body.qty, 3)
    elif body.action == "OUT":
        if ing.stock_qty < body.qty:
            raise HTTPException(
                status_code=400,
                detail=f"Không đủ tồn kho '{ing.name}' (còn {ing.stock_qty} {ing.unit}, yêu cầu xuất {body.qty})",
            )
        delta = -body.qty
        new_qty = round(ing.stock_qty - body.qty, 3)
    else:
        delta = round(body.qty - ing.stock_qty, 3)
        new_qty = round(body.qty, 3)

    ing.stock_qty = new_qty
    ing.updated_at = get_datetime_utc()
    session.add(ing)
    session.add(
        IngredientLog(
            ingredient_id=ing.id,
            action=body.action,
            qty_delta=delta,
            resulting_qty=new_qty,
            note=body.note,
            actor_id=current_user.id,
        )
    )
    session.commit()
    session.refresh(ing)
    return ing


# --- Internal Delivery Drivers ---
@router.get(
    "/admin/drivers",
    response_model=DriversPublic,
    dependencies=[
        Depends(
            require_roles(
                UserRole.ADMIN,
                UserRole.STORE_MANAGER,
                UserRole.STAFF,
            )
        )
    ],
)
def list_drivers(session: SessionDep, current_user: CurrentUser) -> Any:
    scoped_store_id = resolve_scoped_store_id(current_user)
    stmt = select(Driver)
    if scoped_store_id is not None:
        stmt = stmt.where(Driver.store_id == scoped_store_id)
    items = list(session.exec(stmt.order_by(col(Driver.created_at).desc())).all())
    return DriversPublic(data=items, count=len(items))


@router.post(
    "/admin/drivers",
    response_model=Driver,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.STORE_MANAGER))],
)
def create_driver(
    body: DriverCreate, session: SessionDep, current_user: CurrentUser
) -> Any:
    scoped_store_id = resolve_scoped_store_id(current_user)
    if scoped_store_id is not None:
        if body.store_id is not None and body.store_id != scoped_store_id:
            raise HTTPException(
                status_code=403,
                detail="STORE_MANAGER chỉ được tạo tài xế thuộc chi nhánh mình quản lý.",
            )
        drv = Driver.model_validate(body, update={"store_id": scoped_store_id})
    else:
        drv = Driver.model_validate(body)
    session.add(drv)
    session.commit()
    session.refresh(drv)
    return drv


# --- Bill of Materials (BOM) Recipes & Consumption Report ---
@router.get(
    "/admin/bom/recipes",
    response_model=ProductRecipesPublic,
    dependencies=[
        Depends(
            require_roles(
                UserRole.ADMIN,
                UserRole.STORE_MANAGER,
                UserRole.STAFF,
            )
        )
    ],
)
def list_bom_recipes(
    session: SessionDep,
    current_user: CurrentUser,
    product_id: uuid.UUID | None = None,
) -> Any:
    # Enforce valid branch assignment for STORE_MANAGER, while allowing read-only view of unified chain recipes
    resolve_scoped_store_id(current_user)
    stmt = select(ProductRecipe)
    if product_id is not None:
        stmt = stmt.where(ProductRecipe.product_id == product_id)
    recipes = list(session.exec(stmt.order_by(col(ProductRecipe.created_at).desc())).all())

    out: list[ProductRecipePublic] = []
    for r in recipes:
        prod = session.get(Product, r.product_id)
        ing = session.get(Ingredient, r.ingredient_id)
        out.append(
            ProductRecipePublic(
                id=r.id,
                product_id=r.product_id,
                product_name=prod.name if prod else None,
                ingredient_id=r.ingredient_id,
                ingredient_name=ing.name if ing else None,
                ingredient_unit=ing.unit if ing else None,
                size_code=r.size_code,
                crust_code=r.crust_code,
                qty_per_unit=r.qty_per_unit,
                wastage_pct=r.wastage_pct,
                note=r.note,
                created_at=r.created_at,
            )
        )
    return ProductRecipesPublic(data=out, count=len(out))


@router.post(
    "/admin/bom/recipes",
    response_model=ProductRecipePublic,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
def create_bom_recipe(
    body: ProductRecipeCreate,
    session: SessionDep,
) -> Any:
    prod = session.get(Product, body.product_id)
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found")
    ing = session.get(Ingredient, body.ingredient_id)
    if not ing:
        raise HTTPException(status_code=404, detail="Ingredient not found")

    rec = ProductRecipe(
        product_id=body.product_id,
        ingredient_id=body.ingredient_id,
        size_code=body.size_code.upper() if body.size_code else None,
        crust_code=body.crust_code.lower() if body.crust_code else None,
        qty_per_unit=body.qty_per_unit,
        wastage_pct=body.wastage_pct,
        note=body.note.strip() if body.note else None,
    )
    session.add(rec)
    session.commit()
    session.refresh(rec)
    return ProductRecipePublic(
        id=rec.id,
        product_id=rec.product_id,
        product_name=prod.name,
        ingredient_id=rec.ingredient_id,
        ingredient_name=ing.name,
        ingredient_unit=ing.unit,
        size_code=rec.size_code,
        crust_code=rec.crust_code,
        qty_per_unit=rec.qty_per_unit,
        wastage_pct=rec.wastage_pct,
        note=rec.note,
        created_at=rec.created_at,
    )


@router.delete(
    "/admin/bom/recipes/{recipe_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
def delete_bom_recipe(
    recipe_id: uuid.UUID,
    session: SessionDep,
) -> None:
    rec = session.get(ProductRecipe, recipe_id)
    if not rec:
        raise HTTPException(status_code=404, detail="BOM recipe not found")
    session.delete(rec)
    session.commit()


@router.get(
    "/admin/bom/consumption",
    response_model=BomConsumptionReportPublic,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.STORE_MANAGER))],
)
def bom_consumption_report(
    session: SessionDep,
    current_user: CurrentUser,
) -> Any:
    scoped_store_id = resolve_scoped_store_id(current_user)
    ing_stmt = select(Ingredient)
    if scoped_store_id is not None:
        ing_stmt = ing_stmt.where(Ingredient.store_id == scoped_store_id)
    ingredients = list(session.exec(ing_stmt.order_by(col(Ingredient.name).asc())).all())
    deductions = list(session.exec(select(OrderIngredientDeduction)).all())

    ded_map: dict[uuid.UUID, float] = {}
    waste_map: dict[uuid.UUID, float] = {}
    for d in deductions:
        if d.status == "WASTED":
            waste_map[d.ingredient_id] = round(
                waste_map.get(d.ingredient_id, 0.0) + d.qty_deducted, 4
            )
        elif d.status == "DEDUCTED":
            ded_map[d.ingredient_id] = round(
                ded_map.get(d.ingredient_id, 0.0) + d.qty_deducted, 4
            )

    rows = [
        BomConsumptionReportItem(
            ingredient_id=ing.id,
            ingredient_name=ing.name,
            unit=ing.unit,
            total_deducted=ded_map.get(ing.id, 0.0),
            total_wasted=waste_map.get(ing.id, 0.0),
            current_stock=ing.stock_qty,
            min_threshold=ing.min_threshold,
        )
        for ing in ingredients
    ]
    return BomConsumptionReportPublic(data=rows, count=len(rows))


@router.patch(
    "/admin/drivers/{driver_id}/assign",
    response_model=Driver,
    dependencies=[
        Depends(
            require_roles(
                UserRole.ADMIN,
                UserRole.STORE_MANAGER,
                UserRole.STAFF,
            )
        )
    ],
)
def assign_driver_order(
    driver_id: uuid.UUID,
    body: DriverAssignRequest,
    session: SessionDep,
    current_user: CurrentUser,
) -> Any:
    from app.models.order import (
        DeliveryMode,
        Order,
        OrderStatus,
        OrderStatusHistory,
        SubOrder,
        TrackerStage,
    )
    from app.models.shipping import Shipment
    from app.services.state_machine import ensure_order_paid_for_fulfillment

    scoped_store_id = resolve_scoped_store_id(current_user)
    drv = session.get(Driver, driver_id)
    if not drv:
        raise HTTPException(status_code=404, detail="Driver not found")
    if scoped_store_id is not None and drv.store_id != scoped_store_id:
        raise HTTPException(
            status_code=403,
            detail="Bạn chỉ được điều phối tài xế thuộc chi nhánh mình phụ trách.",
        )

    now = get_datetime_utc()
    if body.sub_order_id is not None:
        so = session.get(SubOrder, body.sub_order_id)
        if not so:
            raise HTTPException(status_code=404, detail="Sub-order not found")
        if scoped_store_id is not None and so.store_id != scoped_store_id:
            raise HTTPException(
                status_code=403,
                detail="Không thể gán đơn hàng của chi nhánh khác cho tài xế này.",
            )
        if drv.store_id is not None and so.store_id != drv.store_id:
            raise HTTPException(
                status_code=400,
                detail="Tài xế không thuộc cùng chi nhánh với đơn hàng này.",
            )
        order = session.get(Order, so.order_id)
        if not order:
            raise HTTPException(status_code=404, detail="Parent order not found")
        if str(order.delivery_mode).upper() == DeliveryMode.PICKUP.value:
            raise HTTPException(
                status_code=400,
                detail="Không thể gán tài xế cho đơn khách đến quán lấy (PICKUP).",
            )
        ensure_order_paid_for_fulfillment(order)
        existing_shipment = session.exec(
            select(Shipment).where(Shipment.sub_order_id == so.id)
        ).first()
        if existing_shipment is not None:
            raise HTTPException(
                status_code=409,
                detail="Đơn hàng đã được điều phối qua đối tác 3PL, không thể gán thêm tài xế nội bộ.",
            )
        if OrderStatus(so.status) not in {OrderStatus.PREPARING, OrderStatus.PACKING}:
            raise HTTPException(
                status_code=422,
                detail=f"Chỉ có thể gán tài xế khi đơn đang PREPARING hoặc PACKING (hiện tại: {so.status}).",
            )
        so.status = OrderStatus.DELIVERING
        so.tracker_stage = TrackerStage.DELIVERING.value
        so.updated_at = now
        session.add(so)
        session.add(
            OrderStatusHistory(
                sub_order_id=so.id,
                status=OrderStatus.DELIVERING.value,
                tracker_stage=TrackerStage.DELIVERING.value,
                note=f"Tài xế nội bộ {drv.full_name} ({drv.phone}) đã nhận đơn và đang giao hàng",
                changed_by_id=current_user.id,
                created_at=now,
            )
        )
        drv.active_sub_order_id = so.id
        drv.status = "BUSY"
    else:
        if body.status == "AVAILABLE" and drv.active_sub_order_id is not None:
            prev_so = session.get(SubOrder, drv.active_sub_order_id)
            if prev_so is not None and OrderStatus(prev_so.status) == OrderStatus.COMPLETED:
                drv.completed_deliveries = (drv.completed_deliveries or 0) + 1
        drv.active_sub_order_id = None
        drv.status = body.status

    session.add(drv)
    session.commit()
    session.refresh(drv)
    return drv

