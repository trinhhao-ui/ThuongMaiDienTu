"""Transactional Bill of Materials (BOM) ingredient deduction & wastage service."""

from __future__ import annotations

import uuid
from collections import defaultdict

from fastapi import HTTPException
from sqlmodel import Session, select

from app.models.bom import OrderIngredientDeduction, ProductRecipe
from app.models.enterprise import Ingredient, IngredientLog
from app.models.ingredient import Ingredient as BuilderIngredient
from app.models.order import OrderItem, OrderItemModifier, SubOrder
from app.models.user import get_datetime_utc


def _extract_item_size_and_crust(
    session: Session, order_item_id: uuid.UUID
) -> tuple[str | None, str | None]:
    mods = session.exec(
        select(OrderItemModifier).where(
            OrderItemModifier.order_item_id == order_item_id
        )
    ).all()
    size_code: str | None = None
    crust_code: str | None = None
    for m in mods:
        name = (m.modifier_name_snapshot or "").lower()
        if "size s" in name or "20cm" in name:
            size_code = "S"
        elif "size l" in name or "32cm" in name or "30cm" in name:
            size_code = "L"
        elif "size m" in name or "26cm" in name or "25cm" in name:
            size_code = "M"

        if "viền xúc xích" in name:
            crust_code = "sausage"
        elif "viền phô mai" in name:
            crust_code = "cheese"
        elif "đế dày" in name or "truyền thống" in name:
            crust_code = "thick"
        elif "đế mỏng" in name:
            crust_code = "thin"
    return size_code, crust_code


def _accumulate_product_recipes(
    session: Session,
    product_id: uuid.UUID,
    item_size: str | None,
    item_crust: str | None,
    quantity: int,
    weight: float,
    required: dict[uuid.UUID, float],
) -> None:
    recipes = session.exec(
        select(ProductRecipe).where(ProductRecipe.product_id == product_id)
    ).all()
    if not recipes:
        return

    # If item_size is None, avoid summing S+M+L simultaneously: pick default "M" (or first size present)
    effective_size = item_size
    if effective_size is None:
        available_sizes = {r.size_code.upper() for r in recipes if r.size_code}
        if available_sizes:
            effective_size = "M" if "M" in available_sizes else sorted(available_sizes)[0]

    for rec in recipes:
        if rec.size_code and effective_size and rec.size_code.upper() != effective_size:
            continue
        if rec.crust_code and item_crust and rec.crust_code.lower() != item_crust:
            continue
        effective_qty = (
            rec.qty_per_unit * (1.0 + (rec.wastage_pct / 100.0)) * quantity * weight
        )
        required[rec.ingredient_id] = round(
            required[rec.ingredient_id] + effective_qty, 4
        )


def compute_sub_order_bom_requirements(
    session: Session, sub_order: SubOrder
) -> dict[uuid.UUID, float]:
    """Compute exact required ingredient quantities for a SubOrder (including Half-and-Half & Custom Pizza Builder)."""
    items = session.exec(
        select(OrderItem).where(OrderItem.sub_order_id == sub_order.id)
    ).all()
    required: dict[uuid.UUID, float] = defaultdict(float)

    for item in items:
        if item.product_id is None:
            continue
        item_size, item_crust = _extract_item_size_and_crust(session, item.id)
        cfg = item.custom_config if isinstance(item.custom_config, dict) else None
        if item_size is None and cfg and cfg.get("size"):
            item_size = str(cfg["size"]).strip().upper()

        if item.second_half_product_id is not None:
            _accumulate_product_recipes(
                session, item.product_id, item_size, item_crust, item.quantity, 0.5, required
            )
            _accumulate_product_recipes(
                session,
                item.second_half_product_id,
                item_size,
                item_crust,
                item.quantity,
                0.5,
                required,
            )
        else:
            _accumulate_product_recipes(
                session, item.product_id, item_size, item_crust, item.quantity, 1.0, required
            )

        # Deduct linked BOM ingredients for Custom Pizza Builder toppings
        if cfg and isinstance(cfg.get("ingredients"), list):
            raw_ids: list[uuid.UUID] = []
            for entry in cfg["ingredients"]:
                raw_id = entry.get("id") if isinstance(entry, dict) else entry
                if raw_id:
                    try:
                        raw_ids.append(uuid.UUID(str(raw_id)))
                    except ValueError:
                        continue
            if raw_ids:
                builder_ings = session.exec(
                    select(BuilderIngredient).where(
                        BuilderIngredient.id.in_(raw_ids)  # type: ignore[attr-defined]
                    )
                ).all()
                for bi in builder_ings:
                    if bi.ingredient_id is not None and bi.bom_qty_per_unit > 0:
                        required[bi.ingredient_id] = round(
                            required[bi.ingredient_id]
                            + (bi.bom_qty_per_unit * item.quantity),
                            4,
                        )

    return dict(required)


def deduct_bom_for_sub_order(
    session: Session,
    sub_order: SubOrder,
    actor_id: uuid.UUID,
) -> list[OrderIngredientDeduction]:
    """Atomically deduct BOM ingredients when a SubOrder enters PREPARING.

    Idempotent: if deductions already exist for this sub_order_id, returns existing rows
    without double-deducting. Uses SELECT ... FOR UPDATE to prevent negative stock under concurrency.
    """
    existing = list(
        session.exec(
            select(OrderIngredientDeduction).where(
                OrderIngredientDeduction.sub_order_id == sub_order.id
            )
        ).all()
    )
    if existing:
        # Already deducted for this sub-order -> strict idempotency guard!
        return existing

    required = compute_sub_order_bom_requirements(session, sub_order)
    if not required:
        return []

    # Resolve template ingredient IDs -> branch-specific ingredient IDs for sub_order.store_id
    branch_required: dict[uuid.UUID, float] = defaultdict(float)
    for tpl_ing_id, need_qty in required.items():
        tpl_ing = session.get(Ingredient, tpl_ing_id)
        if not tpl_ing:
            raise HTTPException(
                status_code=404,
                detail=f"Nguyên liệu BOM không tồn tại (id={tpl_ing_id})",
            )
        target_id = tpl_ing.id
        if sub_order.store_id is not None and tpl_ing.store_id != sub_order.store_id:
            branch_match = session.exec(
                select(Ingredient).where(
                    Ingredient.store_id == sub_order.store_id,
                    Ingredient.name == tpl_ing.name,
                )
            ).first()
            if branch_match:
                target_id = branch_match.id
        branch_required[target_id] = round(branch_required[target_id] + need_qty, 4)

    now = get_datetime_utc()
    locked_ingredients: dict[uuid.UUID, Ingredient] = {}

    # Lock branch ingredients in deterministic UUID order to avoid deadlocks
    for ing_id in sorted(branch_required.keys()):
        ing = session.exec(
            select(Ingredient)
            .where(Ingredient.id == ing_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        ).first()
        if not ing:
            raise HTTPException(
                status_code=404,
                detail=f"Nguyên liệu BOM không tồn tại (id={ing_id})",
            )
        need_qty = branch_required[ing_id]
        if ing.stock_qty < need_qty:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Không đủ tồn kho nguyên liệu '{ing.name}' tại chi nhánh để chế biến đơn "
                    f"(còn {ing.stock_qty} {ing.unit}, cần {need_qty} {ing.unit})."
                ),
            )
        locked_ingredients[ing_id] = ing

    deductions: list[OrderIngredientDeduction] = []
    for ing_id, need_qty in branch_required.items():
        ing = locked_ingredients[ing_id]
        new_qty = round(ing.stock_qty - need_qty, 4)
        ing.stock_qty = new_qty
        ing.updated_at = now
        session.add(ing)

        ded = OrderIngredientDeduction(
            sub_order_id=sub_order.id,
            ingredient_id=ing_id,
            qty_deducted=need_qty,
            status="DEDUCTED",
            created_at=now,
            updated_at=now,
        )
        session.add(ded)
        session.add(
            IngredientLog(
                ingredient_id=ing_id,
                action="OUT",
                qty_delta=-need_qty,
                resulting_qty=new_qty,
                note=f"BOM auto-deduct for sub_order {sub_order.id}",
                actor_id=actor_id,
                created_at=now,
            )
        )
        deductions.append(ded)

    return deductions


def handle_bom_on_cancel(
    session: Session,
    sub_order: SubOrder,
    actor_id: uuid.UUID | None,
    was_already_preparing: bool,
) -> None:
    """When a SubOrder is cancelled:
    - If cancelled AFTER preparation started (deductions already exist), mark as WASTED
      and log wastage instead of blindly returning spoiled ingredients to stock.
    - If cancelled BEFORE preparation, no stock was deducted (or any RESERVED rows are RELEASED).
    """
    deductions = list(
        session.exec(
            select(OrderIngredientDeduction).where(
                OrderIngredientDeduction.sub_order_id == sub_order.id
            )
        ).all()
    )
    if not deductions:
        return

    now = get_datetime_utc()
    for ded in deductions:
        if ded.status != "DEDUCTED":
            continue
        if was_already_preparing:
            ded.status = "WASTED"
            ded.updated_at = now
            session.add(ded)
            ing = session.get(Ingredient, ded.ingredient_id)
            if ing:
                session.add(
                    IngredientLog(
                        ingredient_id=ded.ingredient_id,
                        action="ADJUST",
                        qty_delta=0.0,
                        resulting_qty=ing.stock_qty,
                        note=f"BOM wastage recorded (cancelled after prep) sub_order {sub_order.id}",
                        actor_id=actor_id,
                        created_at=now,
                    )
                )
