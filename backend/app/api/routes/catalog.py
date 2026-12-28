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
from sqlalchemy.exc import IntegrityError
from sqlmodel import col, select

from app.api.deps import (
    ApprovedMerchantStoreDep,
    MerchantStoreDep,
    SessionDep,
    require_roles,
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
)
from app.models.order import OrderItem
from app.models.store import Store, StoreStatus
from app.models.user import Message, UserRole
from app.services.embedding_service import reindex_product_embedding

router = APIRouter(tags=["catalog"])
PRODUCT_UPLOADS_DIR = Path(__file__).resolve().parents[2] / "uploads" / "products"


def _to_product_public(product: Product) -> ProductPublic:
    return ProductPublic(
        id=product.id,
        store_id=product.store_id,
        name=product.name,
        description=product.description,
        image_url=product.image_url,
        fulfillment_type=product.fulfillment_type,
        base_price=product.base_price,
        stock_quantity=product.stock_quantity,
        weight_grams=product.weight_grams,
        is_half_eligible=product.is_half_eligible,
        is_active=product.is_active,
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


# --- Public Storefront Catalog ---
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

    stmt = select(Product).where(
        Product.store_id == store_id,
        Product.is_active == True,  # noqa: E712
    )
    if fulfillment_type is not None:
        stmt = stmt.where(Product.fulfillment_type == fulfillment_type)
    stmt = stmt.order_by(col(Product.created_at).desc())

    products = session.exec(stmt).all()
    public_items = [_to_product_public(p) for p in products]
    return ProductsPublic(
        data=public_items[skip : skip + limit],
        count=len(public_items),
    )


@router.get("/products/{product_id}", response_model=ProductDetailPublic)
def get_product_detail(product_id: uuid.UUID, session: SessionDep) -> Any:
    product = session.get(Product, product_id)
    if not product or not product.is_active:
        raise HTTPException(status_code=404, detail="Product not found")
    store = session.get(Store, product.store_id)
    if not store or store.status != StoreStatus.APPROVED:
        raise HTTPException(status_code=404, detail="Product not found")
    return _load_product_detail(session, product)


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

    product = Product.model_validate(body, update={"store_id": store.id})
    session.add(product)
    session.commit()
    session.refresh(product)
    background_tasks.add_task(reindex_product_embedding, product.id)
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
    referenced = session.exec(
        select(OrderItem.id).where(OrderItem.product_id == product.id)
    ).first()
    if referenced is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete a product referenced by existing orders. Deactivate it instead.",
        )
    try:
        session.delete(product)
        session.commit()
    except IntegrityError:
        session.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete a product referenced by existing orders. Deactivate it instead.",
        )
    return Message(message="Product deleted successfully")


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
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.MERCHANT))],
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


# --- Admin Full Menu & Product Management ---
@router.get(
    "/admin/products",
    response_model=ProductsPublic,
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
def admin_list_all_products(
    session: SessionDep,
    store_id: uuid.UUID | None = Query(default=None),
) -> Any:
    stmt = select(Product)
    if store_id is not None:
        stmt = stmt.where(Product.store_id == store_id)
    stmt = stmt.order_by(col(Product.created_at).desc())
    rows = list(session.exec(stmt).all())
    return ProductsPublic(
        data=[_to_product_public(p) for p in rows],
        count=len(rows),
    )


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
    if payload.fulfillment_type == FulfillmentType.STANDARD and payload.stock_quantity is None:
        raise HTTPException(
            status_code=400,
            detail="Sản phẩm DIY/Nguyên liệu cần nhập số lượng tồn kho.",
        )
    product = Product.model_validate(payload, update={"store_id": store.id})
    session.add(product)
    session.commit()
    session.refresh(product)
    background_tasks.add_task(reindex_product_embedding, product.id)
    return _to_product_public(product)


@router.patch(
    "/admin/products/{product_id}",
    response_model=ProductPublic,
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
def admin_update_product(
    product_id: uuid.UUID,
    payload: ProductUpdate,
    session: SessionDep,
    background_tasks: BackgroundTasks,
) -> Any:
    product = session.get(Product, product_id)
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")
    update_data = payload.model_dump(exclude_unset=True)
    product.sqlmodel_update(update_data)
    session.add(product)
    session.commit()
    session.refresh(product)
    background_tasks.add_task(reindex_product_embedding, product.id)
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
    referenced = session.exec(
        select(OrderItem.id).where(OrderItem.product_id == product.id)
    ).first()
    if referenced:
        product.is_active = False
        session.add(product)
        session.commit()
        return Message(message="Sản phẩm đã có trong đơn hàng nên đã chuyển sang tạm ẩn.")
    session.delete(product)
    session.commit()
    return Message(message="Đã xóa món ăn thành công.")
