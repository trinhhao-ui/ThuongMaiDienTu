"""Marketing, Flash Sale, Short Video, and Product Media Governance API routes."""

import re
import secrets
import unicodedata
import uuid
from pathlib import Path
from typing import Any

from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    UploadFile,
    status,
)
from sqlmodel import col, select

from app.api.deps import SessionDep, require_roles
from app.models.catalog import Product
from app.models.enterprise import (
    FlashSale,
    FlashSaleCreate,
    FlashSalePublic,
    FlashSalesPublic,
    MarketingCampaign,
    MarketingCampaignCreate,
    MarketingCampaignsPublic,
    MarketingCampaignUpdate,
    ProductMedia,
    ProductMediaCreate,
    ProductMediaPublic,
    ProductMediaUpdate,
    ProductVideo,
    ProductVideoCreate,
    ProductVideoPublic,
    ProductVideosPublic,
)
from app.models.user import UserRole, get_datetime_utc

router = APIRouter(tags=["marketing"])
PRODUCT_MEDIA_DIR = Path(__file__).resolve().parents[3] / "uploads" / "products"
PRODUCT_MEDIA_DIR.mkdir(parents=True, exist_ok=True)
ALLOWED_IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp"}
MAX_IMAGE_BYTES = 5 * 1024 * 1024


def _slugify_filename(text: str) -> str:
    norm = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^a-zA-Z0-9]+", "-", norm.lower()).strip("-")
    return slug[:48] or "product"


def _is_valid_image_bytes(data: bytes) -> bool:
    if len(data) < 12:
        return False
    if data[:3] == b"\xff\xd8\xff":  # JPEG
        return True
    if data[:8] == b"\x89PNG\r\n\x1a\n":  # PNG
        return True
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":  # WEBP
        return True
    return False


# --- Public Campaigns & Banners ---
@router.get("/marketing/campaigns", response_model=MarketingCampaignsPublic)
def list_active_campaigns(
    session: SessionDep,
    placement: str | None = Query(default=None),
) -> Any:
    now = get_datetime_utc()
    stmt = select(MarketingCampaign).where(
        MarketingCampaign.is_active == True,  # noqa: E712
        col(MarketingCampaign.starts_at) <= now,
        col(MarketingCampaign.ends_at) >= now,
    )
    if placement:
        stmt = stmt.where(MarketingCampaign.placement == placement.upper())
    items = list(session.exec(stmt.order_by(col(MarketingCampaign.created_at).desc())).all())
    return MarketingCampaignsPublic(data=items, count=len(items))


@router.get(
    "/admin/campaigns",
    response_model=MarketingCampaignsPublic,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.STORE_MANAGER))],
)
def admin_list_campaigns(session: SessionDep) -> Any:
    items = list(
        session.exec(
            select(MarketingCampaign).order_by(col(MarketingCampaign.created_at).desc())
        ).all()
    )
    return MarketingCampaignsPublic(data=items, count=len(items))


@router.post(
    "/admin/campaigns",
    response_model=MarketingCampaign,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
def admin_create_campaign(body: MarketingCampaignCreate, session: SessionDep) -> Any:
    if body.ends_at <= body.starts_at:
        raise HTTPException(status_code=400, detail="ends_at must be after starts_at")
    camp = MarketingCampaign.model_validate(body)
    session.add(camp)
    session.commit()
    session.refresh(camp)
    return camp


@router.patch(
    "/admin/campaigns/{campaign_id}",
    response_model=MarketingCampaign,
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
def admin_update_campaign(
    campaign_id: uuid.UUID,
    body: MarketingCampaignUpdate,
    session: SessionDep,
) -> Any:
    camp = session.get(MarketingCampaign, campaign_id)
    if not camp:
        raise HTTPException(status_code=404, detail="Campaign not found")
    camp.sqlmodel_update(body.model_dump(exclude_unset=True))
    session.add(camp)
    session.commit()
    session.refresh(camp)
    return camp


# --- Flash Sales (Server-side countdown & stock limits) ---
def _to_flash_public(fs: FlashSale, prod: Product) -> FlashSalePublic:
    orig = int(prod.base_price)
    disc_pct = max(0, round(((orig - fs.flash_price) / orig) * 100)) if orig > 0 else 0
    return FlashSalePublic(
        id=fs.id,
        title=fs.title,
        product_id=fs.product_id,
        product_name=prod.name,
        product_image_url=prod.image_url,
        original_price=orig,
        flash_price=int(fs.flash_price),
        discount_percent=disc_pct,
        stock_limit=fs.stock_limit,
        sold_count=fs.sold_count,
        remaining_qty=max(0, fs.stock_limit - fs.sold_count),
        allow_voucher_stack=fs.allow_voucher_stack,
        starts_at=fs.starts_at,
        ends_at=fs.ends_at,
        server_now=get_datetime_utc(),
        is_active=fs.is_active,
    )


@router.get("/marketing/flash-sales", response_model=FlashSalesPublic)
def list_active_flash_sales(session: SessionDep) -> Any:
    now = get_datetime_utc()
    rows = session.exec(
        select(FlashSale, Product)
        .join(Product, col(FlashSale.product_id) == col(Product.id))
        .where(
            FlashSale.is_active == True,  # noqa: E712
            Product.is_active == True,  # noqa: E712
            col(FlashSale.starts_at) <= now,
            col(FlashSale.ends_at) >= now,
        )
        .order_by(col(FlashSale.ends_at).asc())
    ).all()
    data = [_to_flash_public(fs, p) for fs, p in rows]
    return FlashSalesPublic(data=data, count=len(data))


@router.get(
    "/admin/flash-sales",
    response_model=FlashSalesPublic,
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
def admin_list_flash_sales(session: SessionDep) -> Any:
    rows = session.exec(
        select(FlashSale, Product)
        .join(Product, col(FlashSale.product_id) == col(Product.id))
        .order_by(col(FlashSale.created_at).desc())
    ).all()
    data = [_to_flash_public(fs, p) for fs, p in rows]
    return FlashSalesPublic(data=data, count=len(data))


@router.post(
    "/admin/flash-sales",
    response_model=FlashSalePublic,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
def admin_create_flash_sale(body: FlashSaleCreate, session: SessionDep) -> Any:
    prod = session.get(Product, body.product_id)
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found")
    if body.ends_at <= body.starts_at:
        raise HTTPException(status_code=400, detail="ends_at must be after starts_at")
    if body.flash_price >= prod.base_price:
        raise HTTPException(status_code=400, detail="flash_price must be lower than base_price")
    min_legal_flash_price = int(prod.base_price * 0.5)
    if body.flash_price < min_legal_flash_price:
        raise HTTPException(
            status_code=400,
            detail=(
                f"flash_price ({body.flash_price:,}đ) không được giảm quá 50% giá gốc "
                f"(tối thiểu {min_legal_flash_price:,}đ theo NĐ 81/2018/NĐ-CP)"
            ),
        )
    fs = FlashSale.model_validate(body)
    session.add(fs)
    session.commit()
    session.refresh(fs)
    return _to_flash_public(fs, prod)


@router.patch(
    "/admin/flash-sales/{flash_sale_id}/toggle",
    response_model=FlashSalePublic,
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
def admin_toggle_flash_sale(flash_sale_id: uuid.UUID, session: SessionDep) -> Any:
    fs = session.get(FlashSale, flash_sale_id)
    if not fs:
        raise HTTPException(status_code=404, detail="Flash sale not found")
    prod = session.get(Product, fs.product_id)
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found")
    fs.is_active = not fs.is_active
    session.add(fs)
    session.commit()
    session.refresh(fs)
    return _to_flash_public(fs, prod)


# --- Short Product Videos (TikTok-style Pizza Showcase) ---
@router.get("/marketing/videos", response_model=ProductVideosPublic)
def list_product_videos(session: SessionDep) -> Any:
    rows = session.exec(
        select(ProductVideo, Product)
        .join(Product, col(ProductVideo.product_id) == col(Product.id))
        .where(
            ProductVideo.is_active == True,  # noqa: E712
            Product.is_active == True,  # noqa: E712
        )
        .order_by(col(ProductVideo.created_at).desc())
    ).all()
    data = [
        ProductVideoPublic(
            id=v.id,
            title=v.title,
            caption=v.caption,
            video_url=v.video_url,
            thumbnail_url=v.thumbnail_url,
            product_id=v.product_id,
            product_name=p.name,
            product_price=int(p.base_price),
            category=v.category,
            view_count=v.view_count,
            is_active=v.is_active,
        )
        for v, p in rows
    ]
    return ProductVideosPublic(data=data, count=len(data))


@router.get(
    "/admin/videos",
    response_model=ProductVideosPublic,
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
def admin_list_product_videos(session: SessionDep) -> Any:
    rows = session.exec(
        select(ProductVideo, Product)
        .join(Product, col(ProductVideo.product_id) == col(Product.id))
        .order_by(col(ProductVideo.created_at).desc())
    ).all()
    data = [
        ProductVideoPublic(
            id=v.id,
            title=v.title,
            caption=v.caption,
            video_url=v.video_url,
            thumbnail_url=v.thumbnail_url,
            product_id=v.product_id,
            product_name=p.name,
            product_price=int(p.base_price),
            category=v.category,
            view_count=v.view_count,
            is_active=v.is_active,
        )
        for v, p in rows
    ]
    return ProductVideosPublic(data=data, count=len(data))


@router.post(
    "/admin/videos",
    response_model=ProductVideoPublic,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
def admin_create_video(body: ProductVideoCreate, session: SessionDep) -> Any:
    prod = session.get(Product, body.product_id)
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found")
    vid = ProductVideo.model_validate(body)
    session.add(vid)
    session.commit()
    session.refresh(vid)
    return ProductVideoPublic(
        id=vid.id,
        title=vid.title,
        caption=vid.caption,
        video_url=vid.video_url,
        thumbnail_url=vid.thumbnail_url,
        product_id=vid.product_id,
        product_name=prod.name,
        product_price=int(prod.base_price),
        category=vid.category,
        view_count=vid.view_count,
        is_active=vid.is_active,
    )


# --- Product Media Governance ---
@router.get(
    "/admin/media",
    response_model=ProductMediaPublic,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.STORE_MANAGER))],
)
def admin_list_media(session: SessionDep, product_id: uuid.UUID | None = None) -> Any:
    stmt = select(ProductMedia)
    if product_id:
        stmt = stmt.where(ProductMedia.product_id == product_id)
    items = list(session.exec(stmt.order_by(col(ProductMedia.created_at).desc())).all())
    return ProductMediaPublic(data=items, count=len(items))


@router.post(
    "/admin/media",
    response_model=ProductMedia,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
def admin_add_media(body: ProductMediaCreate, session: SessionDep) -> Any:
    prod = session.get(Product, body.product_id)
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found")
    media = ProductMedia.model_validate(body)
    session.add(media)
    if body.media_type == "PRIMARY" and body.is_approved:
        prod.image_url = body.url
        prod.image_verified = body.verification_status == "VERIFIED_REAL"
        session.add(prod)
    session.commit()
    session.refresh(media)
    return media


@router.post(
    "/admin/media/upload",
    response_model=ProductMedia,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
async def admin_upload_media(
    session: SessionDep,
    product_id: uuid.UUID = Form(...),
    file: UploadFile = File(...),
    media_type: str = Form("PRIMARY"),
    source: str = Form("UnoPizza Studio"),
    license_info: str = Form("Owned by UnoPizza"),
    verification_status: str = Form("VERIFIED_REAL"),
) -> Any:
    prod = session.get(Product, product_id)
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found")
    ext = Path(file.filename or "").suffix.lower()
    if ext not in ALLOWED_IMAGE_EXTS:
        raise HTTPException(
            status_code=400,
            detail="Chỉ chấp nhận ảnh định dạng JPG, JPEG, PNG hoặc WEBP.",
        )
    content = await file.read()
    if len(content) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=400, detail="Dung lượng ảnh tối đa 5MB.")
    if not _is_valid_image_bytes(content):
        raise HTTPException(
            status_code=400,
            detail="Tệp tải lên không phải ảnh JPG/PNG/WEBP hợp lệ.",
        )

    slug = _slugify_filename(prod.name)
    fname = f"{slug}_{secrets.token_hex(4)}{ext}"
    dest = PRODUCT_MEDIA_DIR / fname
    dest.write_bytes(content)
    public_url = f"/uploads/products/{fname}"

    norm_media_type = "GALLERY" if media_type.upper() == "GALLERY" else "PRIMARY"
    norm_status = verification_status.upper()
    if norm_status not in {"VERIFIED_REAL", "UNVERIFIED_LICENSE", "NEEDS_REAL_IMAGE"}:
        norm_status = "UNVERIFIED_LICENSE"

    if norm_media_type == "PRIMARY":
        existing_primaries = session.exec(
            select(ProductMedia).where(
                ProductMedia.product_id == prod.id,
                ProductMedia.media_type == "PRIMARY",
            )
        ).all()
        for prev in existing_primaries:
            prev.media_type = "GALLERY"
            session.add(prev)

    media = ProductMedia(
        product_id=prod.id,
        url=public_url,
        media_type=norm_media_type,
        source=source.strip()[:120],
        license_info=license_info.strip()[:160],
        verification_status=norm_status,
        is_approved=norm_status == "VERIFIED_REAL",
    )
    session.add(media)
    if norm_media_type == "PRIMARY":
        prod.image_url = public_url
        prod.image_verified = norm_status == "VERIFIED_REAL"
        session.add(prod)
    session.commit()
    session.refresh(media)
    return media


@router.patch(
    "/admin/media/{media_id}",
    response_model=ProductMedia,
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
def admin_update_media(
    media_id: uuid.UUID, body: ProductMediaUpdate, session: SessionDep
) -> Any:
    media = session.get(ProductMedia, media_id)
    if not media:
        raise HTTPException(status_code=404, detail="Media record not found")
    updates = body.model_dump(exclude_unset=True)
    if "verification_status" in updates and updates["verification_status"] is not None:
        st = str(updates["verification_status"]).upper()
        if st not in {"VERIFIED_REAL", "UNVERIFIED_LICENSE", "NEEDS_REAL_IMAGE"}:
            st = "UNVERIFIED_LICENSE"
        updates["verification_status"] = st
        updates["is_approved"] = st == "VERIFIED_REAL"
    for k, v in updates.items():
        setattr(media, k, v)
    session.add(media)
    if media.media_type == "PRIMARY":
        other_primaries = session.exec(
            select(ProductMedia).where(
                ProductMedia.product_id == media.product_id,
                ProductMedia.media_type == "PRIMARY",
                ProductMedia.id != media.id,
            )
        ).all()
        for prev in other_primaries:
            prev.media_type = "GALLERY"
            session.add(prev)
        prod = session.get(Product, media.product_id)
        if prod:
            prod.image_url = media.url
            prod.image_verified = (
                media.verification_status == "VERIFIED_REAL" and media.is_approved
            )
            session.add(prod)
    session.commit()
    session.refresh(media)
    return media


@router.delete(
    "/admin/media/{media_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
def admin_delete_media(media_id: uuid.UUID, session: SessionDep) -> None:
    media = session.get(ProductMedia, media_id)
    if not media:
        raise HTTPException(status_code=404, detail="Media record not found")
    session.delete(media)
    session.commit()
