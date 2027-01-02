"""Per-branch product availability & BOM ingredient stock verification."""

from __future__ import annotations

import uuid
from collections import defaultdict

from sqlmodel import Session, col, select

from app.models.bom import ProductRecipe
from app.models.enterprise import Ingredient
from app.models.store_availability import StoreProductAvailability


def resolve_branch_ingredient(
    session: Session,
    store_id: uuid.UUID | None,
    template_ingredient: Ingredient,
) -> Ingredient:
    """Return the branch-specific Ingredient matching template_ingredient.name, or template fallback."""
    if store_id is None or template_ingredient.store_id == store_id:
        return template_ingredient
    branch_ing = session.exec(
        select(Ingredient).where(
            Ingredient.store_id == store_id,
            Ingredient.name == template_ingredient.name,
        )
    ).first()
    return branch_ing or template_ingredient


def evaluate_products_availability_for_store(
    session: Session,
    store_id: uuid.UUID,
    product_ids: list[uuid.UUID],
) -> dict[uuid.UUID, tuple[bool, str | None, str | None]]:
    """Evaluate (effective_available, manual_reason, bom_shortage_reason) for products at a branch."""
    if not product_ids:
        return {}

    # 1. Manual per-branch overrides
    overrides = session.exec(
        select(StoreProductAvailability).where(
            StoreProductAvailability.store_id == store_id,
            col(StoreProductAvailability.product_id).in_(product_ids),
        )
    ).all()
    override_by_pid = {ov.product_id: ov for ov in overrides}

    # 2. BOM recipes for these products
    recipes = session.exec(
        select(ProductRecipe).where(col(ProductRecipe.product_id).in_(product_ids))
    ).all()
    recipes_by_pid: dict[uuid.UUID, list[ProductRecipe]] = defaultdict(list)
    template_ing_ids: set[uuid.UUID] = set()
    for r in recipes:
        recipes_by_pid[r.product_id].append(r)
        template_ing_ids.add(r.ingredient_id)

    template_ing_map: dict[uuid.UUID, Ingredient] = {}
    branch_ing_by_name: dict[str, Ingredient] = {}
    if template_ing_ids:
        tpl_ings = session.exec(
            select(Ingredient).where(col(Ingredient.id).in_(list(template_ing_ids)))
        ).all()
        template_ing_map = {ing.id: ing for ing in tpl_ings}
        names = list({ing.name for ing in tpl_ings})
        if names:
            b_ings = session.exec(
                select(Ingredient).where(
                    Ingredient.store_id == store_id,
                    col(Ingredient.name).in_(names),
                )
            ).all()
            branch_ing_by_name = {ing.name: ing for ing in b_ings}

    result: dict[uuid.UUID, tuple[bool, str | None, str | None]] = {}
    for pid in product_ids:
        ov = override_by_pid.get(pid)
        manual_unavailable = ov is not None and not ov.is_available
        manual_reason = (
            (ov.unavailable_reason or "Tạm hết hàng tại chi nhánh này")
            if (ov is not None and not ov.is_available)
            else None
        )

        bom_reason: str | None = None
        for rec in recipes_by_pid.get(pid, []):
            tpl = template_ing_map.get(rec.ingredient_id)
            if not tpl:
                continue
            target_ing = branch_ing_by_name.get(tpl.name, tpl)
            min_needed = rec.qty_per_unit * (1.0 + (rec.wastage_pct / 100.0))
            if target_ing.stock_qty < min_needed:
                bom_reason = (
                    f"Chi nhánh tạm hết nguyên liệu: {target_ing.name} "
                    f"(còn {target_ing.stock_qty} {target_ing.unit})"
                )
                break

        effective = (not manual_unavailable) and (bom_reason is None)
        result[pid] = (effective, manual_reason, bom_reason)

    return result
