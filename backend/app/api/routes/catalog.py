import io
import uuid
from pathlib import Path
from typing import Any

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    HTTPException,
    Query,
    UploadFile,
    status,
)
from PIL import Image, UnidentifiedImageError
from sqlalchemy import or_
from sqlalchemy.exc import IntegrityError
from sqlmodel import col, select

from app.api.deps import (
    ApprovedMerchantStoreDep,
    CurrentUser,
    MerchantStoreDep,
    SessionDep,
    require_roles,
    resolve_scoped_store_id,
)
from app.models.catalog import (
    FulfillmentType,
    Modifier,
    ModifierCreate,
    ModifierGroup,
    ModifierGroupCreate,
    ModifierGroupPublic,
    ModifierGroupWithModifiers,
    ModifierPublic,
    ModifierUpdate,
    Product,
    ProductCreate,
    ProductDetailPublic,
    ProductPublic,
    ProductsPublic,
    ProductUpdate,
    UserFavorite,
)
from app.models.order import OrderItem
from app.models.store import Store, StoreStatus
from app.models.store_availability import (
    BranchProductStatusesPublic,
    BranchProductStatusPublic,
    StoreProductAvailability,
    StoreProductAvailabilityUpdate,
)
from app.models.user import Message, UserRole, get_datetime_utc
from app.services.branch_availability_service import (
    evaluate_products_availability_for_store,
)
from app.services.embedding_service import reindex_product_embedding

router = APIRouter(tags=["catalog"])
PRODUCT_UPLOADS_DIR = Path(__file__).resolve().parents[3] / "uploads" / "products"


def _to_product_public(
    product: Product,
    *,
    store_name: str | None = None,
    store_district: str | None = None,
    branch_available: bool = True,
    branch_unavailable_reason: str | None = None,
) -> ProductPublic:
    return ProductPublic(
        id=product.id,
        store_id=product.store_id,
        store_name=store_name,
        store_district=store_district,
        name=product.name,
        description=product.description,
        image_url=product.image_url,
        category=product.category,
        fulfillment_type=product.fulfillment_type,
        base_price=product.base_price,
        compare_at_price=product.compare_at_price,
        stock_quantity=product.stock_quantity,
        weight_grams=product.weight_grams,
        is_half_eligible=product.is_half_eligible,
        is_featured=product.is_featured,
        is_new=product.is_new,
        is_combo=product.is_combo,
        is_sponsored=product.is_sponsored,
        image_verified=product.image_verified,
        spicy_level=product.spicy_level,
        allergens=product.allergens,
        sold_count=product.sold_count,
        is_active=product.is_active,
        branch_available=branch_available,
        branch_unavailable_reason=branch_unavailable_reason,
        created_at=product.created_at,
    )


def _load_product_detail(session: SessionDep, product: Product) -> ProductDetailPublic:
    groups = session.exec(
        select(ModifierGroup).where(ModifierGroup.product_id == product.id)
    ).all()
    group_ids = [g.id for g in groups]
    modifiers = (
        session.exec(
            select(Modifier).where(col(Modifier.group_id).in_(group_ids))
        ).all()
        if group_ids
        else []
    )
    mods_by_group: dict[uuid.UUID, list[ModifierPublic]] = {g.id: [] for g in groups}
    for m in modifiers:
        mods_by_group[m.group_id].append(ModifierPublic.model_validate(m))

    groups_with_mods = [
        ModifierGroupWithModifiers(
            id=g.id,
            product_id=g.product_id,
            name=g.name,
            is_required=g.is_required,
            min_select=g.min_select,
            max_select=g.max_select,
            modifiers=mods_by_group[g.id],
        )
        for g in groups
    ]
    return ProductDetailPublic(
        **_to_product_public(product).model_dump(),
        modifier_groups=groups_with_mods,
    )


def _create_product_for_store(
    session: SessionDep,
    store_id: uuid.UUID,
    body: ProductCreate,
    background_tasks: BackgroundTasks,
) -> Product:
    if body.fulfillment_type == FulfillmentType.STANDARD and body.stock_quantity is None:
        raise HTTPException(
            status_code=400,
            detail="STANDARD products require a non-negative stock_quantity",
        )
    if body.fulfillment_type == FulfillmentType.STANDARD and body.is_half_eligible:
        raise HTTPException(
            status_code=400,
            detail="STANDARD products cannot be half-and-half eligible",
        )
    product = Product.model_validate(body, update={"store_id": store_id})
    session.add(product)
    session.commit()
    session.refresh(product)
    background_tasks.add_task(reindex_product_embedding, product.id)
    return product


def _update_product_record(
    session: SessionDep,
    product: Product,
    body: ProductUpdate,
    background_tasks: BackgroundTasks,
) -> Product:
    update_data = body.model_dump(exclude_unset=True)
    if (
        product.fulfillment_type == FulfillmentType.STANDARD
        and "stock_quantity" in update_data
        and update_data["stock_quantity"] is None
    ):
        raise HTTPException(
            status_code=400,
            detail="STANDARD products require a non-negative stock_quantity",
        )
    if (
        product.fulfillment_type == FulfillmentType.STANDARD
        and update_data.get("is_half_eligible") is True
    ):
        raise HTTPException(
            status_code=400,
            detail="STANDARD products cannot be half-and-half eligible",
        )
    product.sqlmodel_update(update_data)
    session.add(product)
    session.commit()
    session.refresh(product)
    background_tasks.add_task(reindex_product_embedding, product.id)
    return product


def _delete_product_record(
    session: SessionDep,
    product: Product,
    *,
    soft_disable_if_referenced: bool,
) -> Message:
    referenced = session.exec(
        select(OrderItem.id).where(OrderItem.product_id == product.id)
    ).first()
    if referenced is not None:
        if soft_disable_if_referenced:
            product.is_active = False
            session.add(product)
            session.commit()
            return Message(
                message="Sản phẩm đã có trong đơn hàng nên đã chuyển sang tạm ẩn."
            )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete a product referenced by existing orders. Deactivate it instead.",
        )
    try:
        session.delete(product)
        session.commit()
    except IntegrityError:
        session.rollback()
        if soft_disable_if_referenced:
            product.is_active = False
            session.add(product)
            session.commit()
            return Message(
                message="Sản phẩm đã có trong đơn hàng nên đã chuyển sang tạm ẩn."
            )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete a product referenced by existing orders. Deactivate it instead.",
        )
    return Message(message="Product deleted successfully")


# --- Public Unified Chain Menu ---
@router.get("/products", response_model=ProductsPublic)
def list_public_products(
    session: SessionDep,
    q: str | None = Query(default=None, description="Search by product name or description"),
    category: str | None = Query(default=None),
    fulfillment_type: FulfillmentType | None = None,
    store_id: uuid.UUID | None = Query(default=None, description="Optional branch ID to evaluate branch availability"),
    min_price: int | None = Query(default=None, ge=0),
    max_price: int | None = Query(default=None, ge=0),
    is_featured: bool | None = None,
    is_new: bool | None = None,
    is_combo: bool | None = None,
    sort: str = Query(default="featured", pattern="^(featured|bestseller|price_asc|price_desc|newest)$"),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=60, ge=1, le=200),
) -> Any:
    selected_store = session.get(Store, store_id) if store_id else None
    stmt = (
        select(Product, Store)
        .join(Store, col(Product.store_id) == col(Store.id))
        .where(
            Product.is_active == True,  # noqa: E712
            Store.status == StoreStatus.APPROVED,
        )
    )
    if q and q.strip():
        pat = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                col(Product.name).ilike(pat),
                col(Product.description).ilike(pat),
            )
        )
    if category and category.strip():
        stmt = stmt.where(Product.category == category.strip().upper())
    if fulfillment_type is not None:
        stmt = stmt.where(Product.fulfillment_type == fulfillment_type)
    if min_price is not None:
        stmt = stmt.where(col(Product.base_price) >= min_price)
    if max_price is not None:
        stmt = stmt.where(col(Product.base_price) <= max_price)
    if is_featured is not None:
        stmt = stmt.where(Product.is_featured == is_featured)
    if is_new is not None:
        stmt = stmt.where(Product.is_new == is_new)
    if is_combo is not None:
        stmt = stmt.where(Product.is_combo == is_combo)

    if sort == "bestseller":
        stmt = stmt.order_by(col(Product.sold_count).desc(), col(Product.created_at).desc())
    elif sort == "price_asc":
        stmt = stmt.order_by(col(Product.base_price).asc())
    elif sort == "price_desc":
        stmt = stmt.order_by(col(Product.base_price).desc())
    elif sort == "newest":
        stmt = stmt.order_by(col(Product.is_new).desc(), col(Product.created_at).desc())
    else:
        stmt = stmt.order_by(
            col(Product.is_featured).desc(),
            col(Product.sold_count).desc(),
            col(Product.created_at).desc(),
        )

    rows = session.exec(stmt).all()
    avail_map: dict[uuid.UUID, tuple[bool, str | None, str | None]] = {}
    if selected_store is not None:
        avail_map = evaluate_products_availability_for_store(
            session, selected_store.id, [p.id for p, _ in rows]
        )

    public_items = []
    for p, _s in rows:
        eff_avail = True
        unavail_reason = None
        if selected_store is not None and p.id in avail_map:
            eff_avail, manual_r, bom_r = avail_map[p.id]
            unavail_reason = manual_r or bom_r
        public_items.append(
            _to_product_public(
                p,
                store_name=selected_store.name if selected_store else "Hệ thống UnoPizza",
                store_district=selected_store.district if selected_store else "Toàn hệ thống",
                branch_available=eff_avail,
                branch_unavailable_reason=unavail_reason,
            )
        )
    return ProductsPublic(
        data=public_items[skip : skip + limit],
        count=len(public_items),
    )


# --- User Favorites (Wishlist) ---
@router.get("/favorites", response_model=ProductsPublic)
def list_my_favorites(session: SessionDep, current_user: CurrentUser) -> Any:
    rows = session.exec(
        select(Product, Store)
        .join(UserFavorite, col(UserFavorite.product_id) == col(Product.id))
        .join(Store, col(Product.store_id) == col(Store.id))
        .where(
            UserFavorite.user_id == current_user.id,
            Product.is_active == True,  # noqa: E712
            Store.status == StoreStatus.APPROVED,
        )
        .order_by(col(UserFavorite.created_at).desc())
    ).all()
    items = [
        _to_product_public(p, store_name=s.name, store_district=s.district)
        for p, s in rows
    ]
    return ProductsPublic(data=items, count=len(items))


@router.post("/favorites/{product_id}")
def toggle_favorite(
    product_id: uuid.UUID,
    session: SessionDep,
    current_user: CurrentUser,
) -> dict[str, bool]:
    product = session.get(Product, product_id)
    if not product or not product.is_active:
        raise HTTPException(status_code=404, detail="Product not found")
    owner_store = session.get(Store, product.store_id)
    if not owner_store or owner_store.status != StoreStatus.APPROVED:
        raise HTTPException(status_code=404, detail="Product not found")
    existing = session.exec(
        select(UserFavorite).where(
            UserFavorite.user_id == current_user.id,
            UserFavorite.product_id == product_id,
        )
    ).first()
    if existing:
        session.delete(existing)
        session.commit()
        return {"favorited": False}
    session.add(UserFavorite(user_id=current_user.id, product_id=product_id))
    session.commit()
    return {"favorited": True}


# --- Admin Product Management ---
@router.get(
    "/admin/products",
    response_model=ProductsPublic,
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
def admin_list_products(
    session: SessionDep,
    q: str | None = Query(default=None),
    category: str | None = Query(default=None),
    store_id: uuid.UUID | None = Query(default=None),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=100, ge=1, le=200),
) -> Any:
    stmt = select(Product, Store).join(Store, col(Product.store_id) == col(Store.id))
    if store_id is not None:
        stmt = stmt.where(Product.store_id == store_id)
    if q and q.strip():
        stmt = stmt.where(col(Product.name).ilike(f"%{q.strip()}%"))
    if category and category.strip():
        stmt = stmt.where(Product.category == category.strip().upper())
    rows = session.exec(stmt.order_by(col(Product.created_at).desc())).all()
    items = [
        _to_product_public(p, store_name=s.name, store_district=s.district)
        for p, s in rows
    ]
    return ProductsPublic(data=items[skip : skip + limit], count=len(items))


@router.patch(
    "/admin/products/{product_id}",
    response_model=ProductPublic,
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
def admin_update_product(
    product_id: uuid.UUID,
    body: ProductUpdate,
    session: SessionDep,
    background_tasks: BackgroundTasks,
) -> Any:
    product = session.get(Product, product_id)
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")
    product = _update_product_record(session, product, body, background_tasks)
    store = session.get(Store, product.store_id)
    return _to_product_public(
        product,
        store_name=store.name if store else None,
        store_district=store.district if store else None,
    )


# --- Public Storefront Catalog (Unified Chain Menu per Branch) ---
@router.get("/stores/{store_id}/products", response_model=ProductsPublic)
def list_store_products(
    store_id: uuid.UUID,
    session: SessionDep,
    fulfillment_type: FulfillmentType | None = None,
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=100, ge=1, le=200),
) -> Any:
    store = session.get(Store, store_id)
    if not store or store.status != StoreStatus.APPROVED:
        raise HTTPException(status_code=404, detail="Store not found")

    # Unified chain catalog: every approved UnoPizza branch serves active products from approved stores
    stmt = (
        select(Product)
        .join(Store, col(Product.store_id) == col(Store.id))
        .where(
            Product.is_active == True,  # noqa: E712
            Store.status == StoreStatus.APPROVED,
        )
    )
    if fulfillment_type is not None:
        stmt = stmt.where(Product.fulfillment_type == fulfillment_type)
    stmt = stmt.order_by(col(Product.is_featured).desc(), col(Product.sold_count).desc())

    products = list(session.exec(stmt).all())
    avail_map = evaluate_products_availability_for_store(
        session, store.id, [p.id for p in products]
    )
    public_items = []
    for p in products:
        eff_avail, manual_r, bom_r = avail_map.get(p.id, (True, None, None))
        public_items.append(
            _to_product_public(
                p,
                store_name=store.name,
                store_district=store.district,
                branch_available=eff_avail,
                branch_unavailable_reason=manual_r or bom_r,
            )
        )
    return ProductsPublic(
        data=public_items[skip : skip + limit],
        count=len(public_items),
    )


@router.get("/products/{product_id}", response_model=ProductDetailPublic)
def get_product_detail(
    product_id: uuid.UUID,
    session: SessionDep,
    store_id: uuid.UUID | None = Query(default=None),
) -> Any:
    product = session.get(Product, product_id)
    if not product or not product.is_active:
        raise HTTPException(status_code=404, detail="Product not found")
    owner_store = session.get(Store, product.store_id)
    if not owner_store or owner_store.status != StoreStatus.APPROVED:
        raise HTTPException(status_code=404, detail="Product not found")
    selected_store = session.get(Store, store_id) if store_id else None
    detail = _load_product_detail(session, product)
    if selected_store and selected_store.status == StoreStatus.APPROVED:
        avail_map = evaluate_products_availability_for_store(
            session, selected_store.id, [product.id]
        )
        eff_avail, manual_r, bom_r = avail_map.get(product.id, (True, None, None))
        detail.store_name = selected_store.name
        detail.store_district = selected_store.district
        detail.branch_available = eff_avail
        detail.branch_unavailable_reason = manual_r or bom_r
    else:
        detail.store_name = "Hệ thống UnoPizza"
        detail.store_district = "Toàn hệ thống"
    return detail


# --- Admin & Store Manager Per-Branch Product Availability ---
@router.get(
    "/admin/branch-availability",
    response_model=BranchProductStatusesPublic,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.STORE_MANAGER))],
)
def list_branch_product_availability(
    session: SessionDep,
    current_user: CurrentUser,
    store_id: uuid.UUID | None = Query(default=None),
    q: str | None = Query(default=None),
    category: str | None = Query(default=None),
) -> Any:
    enforced_store_id = resolve_scoped_store_id(current_user)
    if enforced_store_id is not None and store_id is not None and store_id != enforced_store_id:
        raise HTTPException(
            status_code=403,
            detail="Bạn chỉ có quyền xem trạng thái món tại chi nhánh được phân công",
        )
    scoped_store_id = enforced_store_id or store_id
    if scoped_store_id is None:
        first_store = session.exec(
            select(Store).where(Store.status == StoreStatus.APPROVED).order_by(col(Store.created_at).asc())
        ).first()
        if not first_store:
            raise HTTPException(status_code=404, detail="Chưa có chi nhánh nào đang hoạt động")
        scoped_store_id = first_store.id

    store = session.get(Store, scoped_store_id)
    if not store:
        raise HTTPException(status_code=404, detail="Không tìm thấy chi nhánh")

    stmt = select(Product)
    if q and q.strip():
        stmt = stmt.where(col(Product.name).ilike(f"%{q.strip()}%"))
    if category and category.strip():
        stmt = stmt.where(Product.category == category.strip().upper())
    products = list(session.exec(stmt.order_by(col(Product.name).asc())).all())
    pids = [p.id for p in products]

    overrides = (
        session.exec(
            select(StoreProductAvailability).where(
                StoreProductAvailability.store_id == store.id,
                col(StoreProductAvailability.product_id).in_(pids),
            )
        ).all()
        if pids
        else []
    )
    ov_by_pid = {ov.product_id: ov for ov in overrides}
    avail_map = evaluate_products_availability_for_store(session, store.id, pids)

    rows = []
    for p in products:
        ov = ov_by_pid.get(p.id)
        eff_avail, _manual_r, bom_r = avail_map.get(p.id, (True, None, None))
        rows.append(
            BranchProductStatusPublic(
                product_id=p.id,
                product_name=p.name,
                category=p.category,
                base_price=p.base_price,
                image_url=p.image_url,
                is_active_global=p.is_active,
                store_id=store.id,
                store_name=store.name,
                is_available=ov.is_available if ov is not None else True,
                unavailable_reason=ov.unavailable_reason if ov is not None else None,
                bom_shortage_reason=bom_r,
                effective_available=bool(p.is_active and eff_avail),
                stock_override=ov.stock_override if ov is not None else None,
            )
        )
    return BranchProductStatusesPublic(
        store_id=store.id,
        store_name=store.name,
        data=rows,
        count=len(rows),
    )


@router.put(
    "/admin/branch-availability/{product_id}",
    response_model=BranchProductStatusPublic,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.STORE_MANAGER))],
)
def upsert_branch_product_availability(
    product_id: uuid.UUID,
    body: StoreProductAvailabilityUpdate,
    session: SessionDep,
    current_user: CurrentUser,
) -> Any:
    enforced_store_id = resolve_scoped_store_id(current_user)
    if (
        enforced_store_id is not None
        and body.store_id is not None
        and body.store_id != enforced_store_id
    ):
        raise HTTPException(
            status_code=403,
            detail="Bạn chỉ có quyền cập nhật trạng thái món tại chi nhánh được phân công",
        )
    scoped_store_id = enforced_store_id or body.store_id
    if scoped_store_id is None:
        raise HTTPException(
            status_code=400, detail="Vui lòng chỉ định store_id của chi nhánh cần cập nhật"
        )
    store = session.get(Store, scoped_store_id)
    if not store:
        raise HTTPException(status_code=404, detail="Không tìm thấy chi nhánh")
    product = session.get(Product, product_id)
    if not product:
        raise HTTPException(status_code=404, detail="Không tìm thấy sản phẩm")

    ov = session.exec(
        select(StoreProductAvailability).where(
            StoreProductAvailability.store_id == store.id,
            StoreProductAvailability.product_id == product.id,
        )
    ).first()
    if ov is None:
        ov = StoreProductAvailability(
            store_id=store.id,
            product_id=product.id,
        )
    ov.is_available = body.is_available
    ov.unavailable_reason = (
        body.unavailable_reason.strip()
        if (not body.is_available and body.unavailable_reason)
        else (None if body.is_available else "Tạm hết hàng tại chi nhánh")
    )
    ov.stock_override = body.stock_override
    ov.updated_by_id = current_user.id
    ov.updated_at = get_datetime_utc()
    session.add(ov)
    session.commit()
    session.refresh(ov)

    avail_map = evaluate_products_availability_for_store(session, store.id, [product.id])
    eff_avail, _manual_r, bom_r = avail_map.get(product.id, (True, None, None))
    return BranchProductStatusPublic(
        product_id=product.id,
        product_name=product.name,
        category=product.category,
        base_price=product.base_price,
        image_url=product.image_url,
        is_active_global=product.is_active,
        store_id=store.id,
        store_name=store.name,
        is_available=ov.is_available,
        unavailable_reason=ov.unavailable_reason,
        bom_shortage_reason=bom_r,
        effective_available=bool(product.is_active and eff_avail),
        stock_override=ov.stock_override,
    )


# --- Merchant Catalog CRUD ---
@router.get("/merchant/products", response_model=ProductsPublic)
def merchant_list_products(
    session: SessionDep,
    store: MerchantStoreDep,
    fulfillment_type: FulfillmentType | None = None,
) -> Any:
    stmt = select(Product).where(Product.store_id == store.id)
    if fulfillment_type is not None:
        stmt = stmt.where(Product.fulfillment_type == fulfillment_type)
    stmt = stmt.order_by(col(Product.created_at).desc())
    products = session.exec(stmt).all()
    data = [_to_product_public(p) for p in products]
    return ProductsPublic(data=data, count=len(data))


@router.post(
    "/merchant/products",
    response_model=ProductPublic,
    status_code=status.HTTP_201_CREATED,
)
def merchant_create_product(
    session: SessionDep,
    store: ApprovedMerchantStoreDep,
    body: ProductCreate,
    background_tasks: BackgroundTasks,
) -> Any:
    product = _create_product_for_store(session, store.id, body, background_tasks)
    return _to_product_public(product)


@router.patch("/merchant/products/{product_id}", response_model=ProductPublic)
def merchant_update_product(
    product_id: uuid.UUID,
    session: SessionDep,
    store: ApprovedMerchantStoreDep,
    body: ProductUpdate,
    background_tasks: BackgroundTasks,
) -> Any:
    product = session.get(Product, product_id)
    if not product or product.store_id != store.id:
        raise HTTPException(status_code=404, detail="Product not found")
    product = _update_product_record(session, product, body, background_tasks)
    return _to_product_public(product)


@router.get("/merchant/products/{product_id}", response_model=ProductDetailPublic)
def merchant_get_product_detail(
    product_id: uuid.UUID,
    session: SessionDep,
    store: MerchantStoreDep,
) -> Any:
    product = session.get(Product, product_id)
    if not product or product.store_id != store.id:
        raise HTTPException(status_code=404, detail="Product not found")
    return _load_product_detail(session, product)


@router.delete("/merchant/products/{product_id}", response_model=Message)
def merchant_delete_product(
    product_id: uuid.UUID,
    session: SessionDep,
    store: ApprovedMerchantStoreDep,
) -> Message:
    product = session.get(Product, product_id)
    if not product or product.store_id != store.id:
        raise HTTPException(status_code=404, detail="Product not found")
    return _delete_product_record(session, product, soft_disable_if_referenced=False)


@router.post(
    "/merchant/products/{product_id}/modifier-groups",
    response_model=ModifierGroupPublic,
    status_code=status.HTTP_201_CREATED,
)
def merchant_create_modifier_group(
    product_id: uuid.UUID,
    session: SessionDep,
    store: ApprovedMerchantStoreDep,
    body: ModifierGroupCreate,
) -> Any:
    product = session.get(Product, product_id)
    if not product or product.store_id != store.id:
        raise HTTPException(status_code=404, detail="Product not found")
    if body.min_select > body.max_select:
        raise HTTPException(
            status_code=400, detail="min_select cannot exceed max_select"
        )
    group = ModifierGroup.model_validate(body, update={"product_id": product.id})
    session.add(group)
    session.commit()
    session.refresh(group)
    return group


@router.post(
    "/merchant/modifier-groups/{group_id}/modifiers",
    response_model=ModifierPublic,
    status_code=status.HTTP_201_CREATED,
)
def merchant_create_modifier(
    group_id: uuid.UUID,
    session: SessionDep,
    store: ApprovedMerchantStoreDep,
    body: ModifierCreate,
) -> Any:
    group = session.get(ModifierGroup, group_id)
    if not group:
        raise HTTPException(status_code=404, detail="Modifier group not found")
    product = session.get(Product, group.product_id)
    if not product or product.store_id != store.id:
        raise HTTPException(status_code=404, detail="Modifier group not found")

    modifier = Modifier.model_validate(body, update={"group_id": group.id})
    session.add(modifier)
    session.commit()
    session.refresh(modifier)
    return modifier


@router.patch("/merchant/modifiers/{modifier_id}", response_model=ModifierPublic)
def merchant_update_modifier(
    modifier_id: uuid.UUID,
    session: SessionDep,
    store: ApprovedMerchantStoreDep,
    body: ModifierUpdate,
) -> Any:
    modifier = session.get(Modifier, modifier_id)
    if not modifier:
        raise HTTPException(status_code=404, detail="Modifier not found")
    group = session.get(ModifierGroup, modifier.group_id)
    if not group:
        raise HTTPException(status_code=404, detail="Modifier not found")
    product = session.get(Product, group.product_id)
    if not product or product.store_id != store.id:
        raise HTTPException(status_code=404, detail="Modifier not found")

    modifier.sqlmodel_update(body.model_dump(exclude_unset=True))
    session.add(modifier)
    session.commit()
    session.refresh(modifier)
    return modifier


@router.delete("/merchant/modifier-groups/{group_id}", response_model=Message)
def merchant_delete_modifier_group(
    group_id: uuid.UUID,
    session: SessionDep,
    store: ApprovedMerchantStoreDep,
) -> Message:
    group = session.get(ModifierGroup, group_id)
    if not group:
        raise HTTPException(status_code=404, detail="Modifier group not found")
    product = session.get(Product, group.product_id)
    if not product or product.store_id != store.id:
        raise HTTPException(status_code=404, detail="Modifier group not found")
    session.delete(group)
    session.commit()
    return Message(message="Modifier group deleted successfully")


@router.delete("/merchant/modifiers/{modifier_id}", response_model=Message)
def merchant_delete_modifier(
    modifier_id: uuid.UUID,
    session: SessionDep,
    store: ApprovedMerchantStoreDep,
) -> Message:
    modifier = session.get(Modifier, modifier_id)
    if not modifier:
        raise HTTPException(status_code=404, detail="Modifier not found")
    group = session.get(ModifierGroup, modifier.group_id)
    if not group:
        raise HTTPException(status_code=404, detail="Modifier not found")
    product = session.get(Product, group.product_id)
    if not product or product.store_id != store.id:
        raise HTTPException(status_code=404, detail="Modifier not found")
    session.delete(modifier)
    session.commit()
    return Message(message="Modifier deleted successfully")


# --- Product Photo Upload (Admin & Staff/Merchant ONLY) ---
@router.post(
    "/catalog/upload-product-image",
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.STORE_MANAGER))],
)
async def upload_product_image(file: UploadFile = File(...)) -> dict[str, Any]:
    ext = Path((file.filename or "").strip()).suffix.lower()
    if ext not in {".jpg", ".jpeg", ".png", ".webp"}:
        raise HTTPException(
            status_code=400,
            detail="Định dạng ảnh không hợp lệ. Chỉ chấp nhận JPG, JPEG, PNG hoặc WebP.",
        )
    raw = await file.read()
    if not raw or len(raw) > 5 * 1024 * 1024:
        raise HTTPException(
            status_code=400,
            detail="Ảnh rỗng hoặc vượt quá dung lượng tối đa 5 MB.",
        )
    try:
        im = Image.open(io.BytesIO(raw))
        im.load()
    except (UnidentifiedImageError, OSError):
        raise HTTPException(status_code=400, detail="File ảnh không hợp lệ.")
    if (im.format or "").upper() not in {"JPEG", "PNG", "WEBP"}:
        raise HTTPException(status_code=400, detail="Nội dung ảnh không đúng định dạng.")
    w, h = im.size
    if w < 80 or h < 80 or w > 4096 or h > 4096:
        raise HTTPException(status_code=400, detail="Kích thước ảnh phải từ 80px đến 4096px.")

    # Crop nicely to 16:10 restaurant menu ratio (640x420)
    rgb = im.convert("RGB")
    target_ratio = 640 / 420
    cur_ratio = rgb.width / rgb.height
    if cur_ratio > target_ratio:
        new_w = int(rgb.height * target_ratio)
        left = (rgb.width - new_w) // 2
        rgb = rgb.crop((left, 0, left + new_w, rgb.height))
    else:
        new_h = int(rgb.width / target_ratio)
        top = (rgb.height - new_h) // 2
        rgb = rgb.crop((0, top, rgb.width, top + new_h))
    rgb = rgb.resize((640, 420), Image.Resampling.LANCZOS)

    PRODUCT_UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    fname = f"{uuid.uuid4().hex[:16]}.jpg"
    rgb.save(PRODUCT_UPLOADS_DIR / fname, format="JPEG", quality=90)
    return {
        "image_url": f"/uploads/products/{fname}",
        "width": 640,
        "height": 420,
        "size_bytes": len(raw),
    }


@router.post(
    "/admin/stores/{store_id}/products",
    response_model=ProductPublic,
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
def admin_create_product(
    store_id: uuid.UUID,
    payload: ProductCreate,
    session: SessionDep,
    background_tasks: BackgroundTasks,
) -> Any:
    store = session.get(Store, store_id)
    if not store:
        raise HTTPException(status_code=404, detail="Store not found")
    product = _create_product_for_store(session, store.id, payload, background_tasks)
    return _to_product_public(product)


@router.delete(
    "/admin/products/{product_id}",
    response_model=Message,
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
def admin_delete_product(
    product_id: uuid.UUID,
    session: SessionDep,
) -> Message:
    product = session.get(Product, product_id)
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")
    return _delete_product_record(session, product, soft_disable_if_referenced=True)
