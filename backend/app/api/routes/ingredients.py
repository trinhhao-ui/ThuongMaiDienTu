import io
import math
import uuid
from collections import deque
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from PIL import Image, ImageDraw, ImageFilter, UnidentifiedImageError
from sqlmodel import col, select

from app.api.deps import SessionDep, require_roles
from app.models.ingredient import (
    Ingredient,
    IngredientCategory,
    IngredientCreate,
    IngredientImageUploadResponse,
    IngredientPublic,
    IngredientsPublic,
    IngredientUpdate,
)
from app.models.user import Message, UserRole

router = APIRouter(prefix="/ingredients", tags=["ingredients"])

UPLOADS_ROOT = Path(__file__).resolve().parents[2] / "uploads" / "ingredients"
THUMBS_DIR = UPLOADS_ROOT / "thumbs"
LAYERS_DIR = UPLOADS_ROOT / "layers"

ALLOWED_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}
ALLOWED_PIL_FORMATS = {"JPEG", "PNG", "WEBP"}
MAX_FILE_BYTES = 5 * 1024 * 1024  # 5 MB
MIN_DIM = 80
MAX_DIM = 4096


def _center_crop_square(im: Image.Image, size: int) -> Image.Image:
    w, h = im.size
    m = min(w, h)
    left = (w - m) // 2
    top = (h - m) // 2
    return im.crop((left, top, left + m, top + m)).resize(
        (size, size), Image.Resampling.LANCZOS
    )


def _has_real_transparency(im: Image.Image) -> bool:
    if im.mode not in ("RGBA", "LA") and "transparency" not in im.info:
        return False
    rgba = im.convert("RGBA")
    alpha = rgba.getchannel("A")
    transparent_pixels = sum(1 for px in alpha.tobytes() if px < 25)
    total = rgba.width * rgba.height
    return total > 0 and (transparent_pixels / total) > 0.08


def _flood_remove_light_bg(rgba: Image.Image, threshold: int = 232) -> Image.Image:
    """Remove border-connected near-white background cleanly via BFS flood fill."""
    im = rgba.copy()
    w, h = im.size
    px: Any = im.load()
    if px is None:
        return im

    visited = [[False] * w for _ in range(h)]
    q: deque[tuple[int, int]] = deque()

    def _is_bg(r: int, g: int, b: int) -> bool:
        return r >= threshold and g >= threshold and b >= threshold

    for x in range(w):
        for y in (0, h - 1):
            r, g, b, _ = px[x, y]
            if _is_bg(r, g, b):
                visited[y][x] = True
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if not visited[y][x]:
                r, g, b, _ = px[x, y]
                if _is_bg(r, g, b):
                    visited[y][x] = True
                    q.append((x, y))

    removed = 0
    while q:
        cx, cy = q.popleft()
        r, g, b, _ = px[cx, cy]
        px[cx, cy] = (r, g, b, 0)
        removed += 1
        for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
            if 0 <= nx < w and 0 <= ny < h and not visited[ny][nx]:
                nr, ng, nb, _ = px[nx, ny]
                if _is_bg(nr, ng, nb):
                    visited[ny][nx] = True
                    q.append((nx, ny))

    if removed > (w * h) * 0.05:
        alpha = im.getchannel("A").filter(ImageFilter.GaussianBlur(radius=1.2))
        im.putalpha(alpha)
    return im


def _build_layer_png(
    im: Image.Image, category: IngredientCategory, remove_bg: bool
) -> Image.Image:
    target_size = 600 if category in (
        IngredientCategory.CRUST,
        IngredientCategory.SAUCE,
        IngredientCategory.CHEESE,
    ) else 220

    # If the uploaded image already has native transparency (PNG/WebP cutout), preserve it!
    if _has_real_transparency(im):
        rgba = im.convert("RGBA")
        rgba.thumbnail((target_size, target_size), Image.Resampling.LANCZOS)
        canvas = Image.new("RGBA", (target_size, target_size), (0, 0, 0, 0))
        canvas.paste(
            rgba,
            ((target_size - rgba.width) // 2, (target_size - rgba.height) // 2),
            rgba,
        )
        return canvas

    sq = _center_crop_square(im.convert("RGBA"), target_size)

    if remove_bg:
        flooded = _flood_remove_light_bg(sq)
        if _has_real_transparency(flooded):
            return flooded

    # Otherwise apply category-appropriate soft circular/organic feathered cutout
    mask = Image.new("L", (target_size, target_size), 0)
    draw = ImageDraw.Draw(mask)
    c = target_size / 2

    if category == IngredientCategory.CRUST:
        margin = int(target_size * 0.03)
        draw.ellipse((margin, margin, target_size - margin, target_size - margin), fill=255)
        mask = mask.filter(ImageFilter.GaussianBlur(radius=4))
    elif category == IngredientCategory.SAUCE:
        pts = []
        base_r = target_size * 0.38
        for i in range(64):
            ang = 2 * math.pi * i / 64
            r = base_r + 6 * math.sin(ang * 5) + 4 * math.cos(ang * 9)
            pts.append((c + r * math.cos(ang), c + r * math.sin(ang)))
        draw.polygon(pts, fill=242)
        mask = mask.filter(ImageFilter.GaussianBlur(radius=8))
    elif category == IngredientCategory.CHEESE:
        for ring_r, count, pr in [(0, 1, 52), (88, 6, 42), (160, 10, 38)]:
            for i in range(count):
                ang = math.radians((360 / count) * i)
                x = c + ring_r * math.cos(ang)
                y = c + ring_r * math.sin(ang)
                draw.ellipse((x - pr, y - pr * 0.88, x + pr, y + pr * 0.88), fill=232)
        mask = mask.filter(ImageFilter.GaussianBlur(radius=10))
    else:
        margin = int(target_size * 0.12)
        draw.ellipse((margin, margin, target_size - margin, target_size - margin), fill=255)
        mask = mask.filter(ImageFilter.GaussianBlur(radius=3))

    sq.putalpha(mask)
    return sq


@router.get("/", response_model=IngredientsPublic)
def list_ingredients(
    session: SessionDep,
    category: IngredientCategory | None = Query(default=None),
    include_unavailable: bool = Query(default=False),
) -> Any:
    stmt = select(Ingredient)
    if category is not None:
        stmt = stmt.where(Ingredient.category == category)
    if not include_unavailable:
        stmt = stmt.where(Ingredient.is_available == True)  # noqa: E712
    stmt = stmt.order_by(
        col(Ingredient.sort_order).asc(),
        col(Ingredient.created_at).asc(),
    )
    rows = list(session.exec(stmt).all())
    return IngredientsPublic(
        data=[IngredientPublic.model_validate(r) for r in rows],
        count=len(rows),
    )


@router.post(
    "/upload-image",
    response_model=IngredientImageUploadResponse,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.STORE_MANAGER))],
)
async def upload_ingredient_image(
    file: UploadFile = File(...),
    category: IngredientCategory = Form(default=IngredientCategory.MEAT),
    remove_bg: bool = Form(default=True),
) -> Any:
    filename = (file.filename or "").strip()
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail="Định dạng ảnh không hợp lệ. Chỉ chấp nhận JPG, JPEG, PNG hoặc WebP.",
        )

    raw = await file.read()
    size_bytes = len(raw)
    if size_bytes == 0:
        raise HTTPException(status_code=400, detail="File ảnh rỗng.")
    if size_bytes > MAX_FILE_BYTES:
        raise HTTPException(
            status_code=400,
            detail="Dung lượng ảnh vượt quá giới hạn 5 MB. Vui lòng chọn ảnh nhỏ hơn.",
        )

    try:
        im = Image.open(io.BytesIO(raw))
        im.load()
    except (UnidentifiedImageError, OSError):
        raise HTTPException(
            status_code=400,
            detail="File tải lên không phải hình ảnh hợp lệ hoặc đã bị hỏng.",
        )

    fmt = (im.format or "").upper()
    if fmt not in ALLOWED_PIL_FORMATS:
        raise HTTPException(
            status_code=400,
            detail="Nội dung ảnh không đúng định dạng JPG, PNG hoặc WebP.",
        )

    width, height = im.size
    if width < MIN_DIM or height < MIN_DIM:
        raise HTTPException(
            status_code=400,
            detail=f"Kích thước ảnh quá nhỏ ({width}×{height}px). Tối thiểu {MIN_DIM}×{MIN_DIM}px.",
        )
    if width > MAX_DIM or height > MAX_DIM:
        raise HTTPException(
            status_code=400,
            detail=f"Kích thước ảnh quá lớn ({width}×{height}px). Tối đa {MAX_DIM}×{MAX_DIM}px.",
        )

    THUMBS_DIR.mkdir(parents=True, exist_ok=True)
    LAYERS_DIR.mkdir(parents=True, exist_ok=True)

    asset_id = uuid.uuid4().hex[:16]

    # 1. Save 256x256 JPEG thumbnail for ingredient list
    thumb_rgb = _center_crop_square(im.convert("RGB"), 256)
    thumb_path = THUMBS_DIR / f"{asset_id}.jpg"
    thumb_rgb.save(thumb_path, format="JPEG", quality=88)

    # 2. Save transparent PNG cutout layer for Live Pizza Builder
    layer_png = _build_layer_png(im, category, remove_bg)
    layer_path = LAYERS_DIR / f"{asset_id}.png"
    layer_png.save(layer_path, format="PNG")

    return IngredientImageUploadResponse(
        image_url=f"/uploads/ingredients/thumbs/{asset_id}.jpg",
        layer_image_url=f"/uploads/ingredients/layers/{asset_id}.png",
        width=width,
        height=height,
        size_bytes=size_bytes,
        format=fmt,
    )


@router.post(
    "/",
    response_model=IngredientPublic,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.STORE_MANAGER))],
)
def create_ingredient(
    payload: IngredientCreate,
    session: SessionDep,
) -> Any:
    ing = Ingredient.model_validate(payload)
    session.add(ing)
    session.commit()
    session.refresh(ing)
    return IngredientPublic.model_validate(ing)


@router.patch(
    "/{ingredient_id}",
    response_model=IngredientPublic,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.STORE_MANAGER))],
)
def update_ingredient(
    ingredient_id: uuid.UUID,
    payload: IngredientUpdate,
    session: SessionDep,
) -> Any:
    ing = session.get(Ingredient, ingredient_id)
    if not ing:
        raise HTTPException(status_code=404, detail="Ingredient not found")
    update_data = payload.model_dump(exclude_unset=True)
    ing.sqlmodel_update(update_data)
    session.add(ing)
    session.commit()
    session.refresh(ing)
    return IngredientPublic.model_validate(ing)


@router.delete(
    "/{ingredient_id}",
    response_model=Message,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.STORE_MANAGER))],
)
def delete_ingredient(
    ingredient_id: uuid.UUID,
    session: SessionDep,
) -> Any:
    ing = session.get(Ingredient, ingredient_id)
    if not ing:
        raise HTTPException(status_code=404, detail="Ingredient not found")
    session.delete(ing)
    session.commit()
    return Message(message="Ingredient deleted")
