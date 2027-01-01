import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any

import jwt
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from jwt.exceptions import InvalidTokenError
from pydantic import ValidationError
from sqlmodel import col, or_, select

from app.api.deps import (
    ApprovedMerchantStoreDep,
    CurrentUser,
    MerchantStoreDep,
    SessionDep,
    require_roles,
)
from app.core import security
from app.core.config import settings
from app.models.enterprise import Notification
from app.models.store import Store
from app.models.user import TokenPayload, User, UserRole, get_datetime_utc
from app.models.voucher import (
    CheckoutVoucherOption,
    CheckoutVoucherOptionsRequest,
    CheckoutVoucherOptionsResponse,
    DiscountType,
    Voucher,
    VoucherCreate,
    VoucherPreviewRequest,
    VoucherPreviewResponse,
    VoucherPublic,
    VoucherScope,
    VouchersPublic,
    VoucherUpdate,
    VoucherUsage,
    VoucherWalletPublic,
    WalletVoucherItem,
)
from app.services.voucher_service import (
    evaluate_voucher_eligibility,
    recommend_best_voucher_combo,
    validate_voucher_stacking,
)

router = APIRouter(tags=["vouchers"])

_optional_oauth2 = OAuth2PasswordBearer(
    tokenUrl=f"{settings.API_V1_STR}/login/access-token",
    auto_error=False,
)


def _get_optional_user(
    session: SessionDep,
    token: Annotated[str | None, Depends(_optional_oauth2)] = None,
) -> User | None:
    if not token:
        return None
    try:
        payload = jwt.decode(
            token, settings.SECRET_KEY, algorithms=[security.ALGORITHM]
        )
        td = TokenPayload(**payload)
    except (InvalidTokenError, ValidationError):
        return None
    if not td.sub:
        return None
    try:
        uid = uuid.UUID(td.sub)
    except ValueError:
        return None
    user = session.get(User, uid)
    return user if (user and user.is_active) else None


OptionalUser = Annotated[User | None, Depends(_get_optional_user)]


@router.get("/vouchers", response_model=VouchersPublic)
def list_active_vouchers(
    session: SessionDep,
    scope: VoucherScope | None = None,
    current_user: OptionalUser = None,
) -> Any:
    """Return currently active, non-expired, non-exhausted vouchers visible to this user."""
    now = datetime.now(UTC)
    stmt = select(Voucher).where(
        Voucher.is_active == True,  # noqa: E712
        col(Voucher.valid_from) <= now,
        or_(Voucher.no_expiry == True, col(Voucher.valid_to) >= now),  # noqa: E712
        or_(Voucher.unlimited_usage == True, col(Voucher.used_count) < col(Voucher.usage_limit)),  # noqa: E712
    )
    if scope is not None:
        stmt = stmt.where(Voucher.scope == scope)
    if current_user is not None:
        stmt = stmt.where(
            or_(
                col(Voucher.assigned_user_id).is_(None),
                Voucher.assigned_user_id == current_user.id,
            )
        )
    else:
        stmt = stmt.where(col(Voucher.assigned_user_id).is_(None))
    stmt = stmt.order_by(col(Voucher.created_at).desc())
    vouchers = session.exec(stmt).all()
    data = [VoucherPublic.model_validate(v) for v in vouchers]
    return VouchersPublic(data=data, count=len(data))


@router.get("/vouchers/wallet", response_model=VoucherWalletPublic)
def get_voucher_wallet(
    session: SessionDep,
    current_user: OptionalUser = None,
) -> Any:
    """Return full customer Voucher Wallet categorized into AVAILABLE, EXPIRING_SOON, USED, EXPIRED."""
    now = datetime.now(UTC)
    stmt = select(Voucher)
    if current_user is not None:
        stmt = stmt.where(
            or_(
                col(Voucher.assigned_user_id).is_(None),
                Voucher.assigned_user_id == current_user.id,
            )
        )
    else:
        stmt = stmt.where(col(Voucher.assigned_user_id).is_(None))

    vouchers = list(session.exec(stmt.order_by(col(Voucher.created_at).desc())).all())
    stores = {str(s.id): s.name for s in session.exec(select(Store)).all()}

    used_by_me_map: dict[uuid.UUID, int] = {}
    if current_user is not None:
        usages = session.exec(
            select(VoucherUsage).where(
                VoucherUsage.user_id == current_user.id,
                VoucherUsage.is_restored == False,  # noqa: E712
            )
        ).all()
        for u in usages:
            used_by_me_map[u.voucher_id] = used_by_me_map.get(u.voucher_id, 0) + 1

    items: list[WalletVoucherItem] = []
    counts = {
        "ALL": 0,
        "DISCOUNT": 0,
        "FREESHIP": 0,
        "EXPIRING_SOON": 0,
        "USED": 0,
        "EXPIRED": 0,
    }

    for v in vouchers:
        used_me = used_by_me_map.get(v.id, 0)
        valid_to_utc = v.valid_to.replace(tzinfo=UTC) if v.valid_to.tzinfo is None else v.valid_to.astimezone(UTC)
        is_expired = (not v.is_active) or (not v.no_expiry and valid_to_utc < now)
        is_exhausted = (not v.unlimited_usage) and (v.used_count >= v.usage_limit)
        reached_my_limit = v.max_uses_per_user is not None and used_me >= v.max_uses_per_user

        expires_in_hours: int | None = None
        if not v.no_expiry:
            diff = valid_to_utc - now
            expires_in_hours = max(0, int(diff.total_seconds() // 3600))

        if reached_my_limit or (used_me > 0 and is_exhausted):
            bucket: Any = "USED"
        elif is_expired or is_exhausted:
            bucket = "EXPIRED"
        elif expires_in_hours is not None and expires_in_hours <= 72:
            bucket = "EXPIRING_SOON"
        else:
            bucket = "AVAILABLE"

        remaining = None if v.unlimited_usage else max(0, v.usage_limit - v.used_count)
        store_names: list[str] = []
        if v.applicable_store_ids:
            store_names = [stores[sid] for sid in v.applicable_store_ids if sid in stores]
        elif v.store_id and str(v.store_id) in stores:
            store_names = [stores[str(v.store_id)]]

        items.append(
            WalletVoucherItem(
                voucher=VoucherPublic.model_validate(v),
                status_bucket=bucket,
                used_by_me=used_me,
                remaining_uses=remaining,
                expires_in_hours=expires_in_hours,
                applicable_store_names=store_names,
            )
        )
        counts["ALL"] += 1
        if bucket in {"AVAILABLE", "EXPIRING_SOON"}:
            if v.discount_type == DiscountType.FREESHIP:
                counts["FREESHIP"] += 1
            else:
                counts["DISCOUNT"] += 1
        if bucket == "EXPIRING_SOON":
            counts["EXPIRING_SOON"] += 1
        elif bucket == "USED":
            counts["USED"] += 1
        elif bucket == "EXPIRED":
            counts["EXPIRED"] += 1

    return VoucherWalletPublic(data=items, counts=counts)


@router.post("/vouchers/checkout-options", response_model=CheckoutVoucherOptionsResponse)
def get_checkout_voucher_options(
    body: CheckoutVoucherOptionsRequest,
    session: SessionDep,
    current_user: OptionalUser = None,
) -> Any:
    """Return separate Order-Discount & Shipping voucher lists with eligibility reasons + Auto-Best combo."""
    stmt = select(Voucher).where(Voucher.is_active == True)  # noqa: E712
    if current_user is not None:
        stmt = stmt.where(
            or_(
                col(Voucher.assigned_user_id).is_(None),
                Voucher.assigned_user_id == current_user.id,
            )
        )
    else:
        stmt = stmt.where(col(Voucher.assigned_user_id).is_(None))
    vouchers = list(session.exec(stmt.order_by(col(Voucher.created_at).desc())).all())

    discount_opts: list[CheckoutVoucherOption] = []
    shipping_opts: list[CheckoutVoucherOption] = []

    for v in vouchers:
        eligible, reason, est_disc = evaluate_voucher_eligibility(
            session,
            v,
            subtotal=body.subtotal,
            shipping_fee=body.shipping_fee,
            user_id=current_user.id if current_user else None,
            store_id=body.store_id,
            delivery_mode=body.delivery_mode,
            product_ids=body.product_ids,
            categories=body.categories,
            product_subtotals=body.product_subtotals,
        )
        opt = CheckoutVoucherOption(
            voucher=VoucherPublic.model_validate(v),
            eligible=eligible,
            ineligible_reason=reason,
            estimated_discount=est_disc,
        )
        if v.discount_type == DiscountType.FREESHIP:
            shipping_opts.append(opt)
        else:
            discount_opts.append(opt)

    # Sort: eligible first, highest savings first
    discount_opts.sort(key=lambda o: (not o.eligible, -o.estimated_discount))
    shipping_opts.sort(key=lambda o: (not o.eligible, -o.estimated_discount))
    best = recommend_best_voucher_combo(discount_opts, shipping_opts)

    return CheckoutVoucherOptionsResponse(
        discount_vouchers=discount_opts,
        shipping_vouchers=shipping_opts,
        best_combo=best,
    )


@router.post("/vouchers/preview", response_model=VoucherPreviewResponse)
def preview_voucher(
    session: SessionDep,
    body: VoucherPreviewRequest,
    current_user: OptionalUser = None,
) -> Any:
    voucher = session.exec(
        select(Voucher).where(Voucher.code == body.code.strip().upper())
    ).first()
    if not voucher:
        raise HTTPException(status_code=404, detail="Không tìm thấy mã voucher này")

    eligible, reason, discount = evaluate_voucher_eligibility(
        session,
        voucher,
        subtotal=body.subtotal,
        shipping_fee=body.shipping_fee,
        user_id=current_user.id if current_user else None,
        store_id=body.store_id,
        delivery_mode=body.delivery_mode,
        product_ids=body.product_ids,
        categories=body.categories,
        product_subtotals=body.product_subtotals,
    )
    if not eligible:
        raise HTTPException(status_code=400, detail=reason or "Voucher không hợp lệ")

    ship_discount = 0
    ship_code: str | None = None
    if body.shipping_voucher_code and body.shipping_voucher_code.strip():
        ship_v = session.exec(
            select(Voucher).where(
                Voucher.code == body.shipping_voucher_code.strip().upper()
            )
        ).first()
        if not ship_v:
            raise HTTPException(status_code=404, detail="Không tìm thấy mã voucher vận chuyển")
        try:
            validate_voucher_stacking(voucher, ship_v)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))
        s_ok, s_reason, ship_discount = evaluate_voucher_eligibility(
            session,
            ship_v,
            subtotal=body.subtotal,
            shipping_fee=body.shipping_fee,
            user_id=current_user.id if current_user else None,
            store_id=body.store_id,
            delivery_mode=body.delivery_mode,
            product_ids=body.product_ids,
            categories=body.categories,
            product_subtotals=body.product_subtotals,
        )
        if not s_ok:
            raise HTTPException(
                status_code=400, detail=s_reason or "Voucher vận chuyển không hợp lệ"
            )
        ship_code = ship_v.code

    return VoucherPreviewResponse(
        code=voucher.code,
        scope=voucher.scope,
        discount_type=voucher.discount_type,
        discount_amount=discount,
        shipping_voucher_code=ship_code,
        shipping_discount_amount=ship_discount,
        total_discount=discount + ship_discount,
    )


@router.get(
    "/admin/vouchers",
    response_model=VouchersPublic,
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
def admin_list_platform_vouchers(session: SessionDep) -> Any:
    vouchers = session.exec(
        select(Voucher).order_by(col(Voucher.created_at).desc())
    ).all()
    data = [VoucherPublic.model_validate(v) for v in vouchers]
    return VouchersPublic(data=data, count=len(data))


@router.post(
    "/admin/vouchers",
    response_model=VoucherPublic,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
def admin_create_platform_voucher(
    session: SessionDep,
    body: VoucherCreate,
    current_user: CurrentUser,
) -> Any:
    code = body.code.strip().upper()
    existing = session.exec(select(Voucher).where(Voucher.code == code)).first()
    if existing:
        raise HTTPException(status_code=409, detail="Mã voucher đã tồn tại trong hệ thống")

    valid_to = body.valid_to
    if body.no_expiry and valid_to <= body.valid_from:
        valid_to = body.valid_from + timedelta(days=3650)

    voucher = Voucher.model_validate(
        body,
        update={
            "code": code,
            "name": (body.name or f"Ưu đãi {code}").strip()[:160],
            "scope": VoucherScope.PLATFORM,
            "store_id": None,
            "valid_to": valid_to,
            "created_by_id": current_user.id,
            "updated_at": get_datetime_utc(),
        },
    )
    session.add(voucher)

    # Notify assigned user when creating a personal/apology/appreciation voucher
    if voucher.assigned_user_id is not None:
        session.add(
            Notification(
                user_id=voucher.assigned_user_id,
                title=f"Bạn nhận được Voucher riêng: {voucher.code}",
                message=(
                    f"{voucher.name or voucher.code}: "
                    f"{voucher.description or 'Áp dụng ngay tại bước thanh toán UnoPizza!'}"
                ),
                notif_type="VOUCHER",
                link_url="/vouchers",
            )
        )

    session.commit()
    session.refresh(voucher)
    return voucher


@router.patch(
    "/admin/vouchers/{voucher_id}",
    response_model=VoucherPublic,
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
def admin_update_platform_voucher(
    voucher_id: uuid.UUID,
    session: SessionDep,
    body: VoucherUpdate,
) -> Any:
    voucher = session.get(Voucher, voucher_id)
    if not voucher:
        raise HTTPException(status_code=404, detail="Không tìm thấy voucher")
    update_data = body.model_dump(exclude_unset=True)
    if (
        "usage_limit" in update_data
        and update_data["usage_limit"] is not None
        and not (update_data.get("unlimited_usage", voucher.unlimited_usage))
        and update_data["usage_limit"] < voucher.used_count
    ):
        raise HTTPException(
            status_code=400, detail="Tổng lượt dùng không được nhỏ hơn số lượt đã sử dụng"
        )
    update_data["updated_at"] = get_datetime_utc()
    voucher.sqlmodel_update(update_data)
    session.add(voucher)
    session.commit()
    session.refresh(voucher)
    return voucher


@router.delete(
    "/admin/vouchers/{voucher_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
def admin_delete_platform_voucher(
    voucher_id: uuid.UUID,
    session: SessionDep,
) -> None:
    voucher = session.get(Voucher, voucher_id)
    if not voucher:
        raise HTTPException(status_code=404, detail="Không tìm thấy voucher")
    if voucher.used_count > 0:
        # Soft-disable if already used on historical orders to preserve accounting integrity
        voucher.is_active = False
        voucher.updated_at = get_datetime_utc()
        session.add(voucher)
    else:
        session.delete(voucher)
    session.commit()


@router.get("/merchant/vouchers", response_model=VouchersPublic)
def merchant_list_store_vouchers(
    session: SessionDep,
    store: MerchantStoreDep,
) -> Any:
    vouchers = session.exec(
        select(Voucher)
        .where(Voucher.scope == VoucherScope.STORE, Voucher.store_id == store.id)
        .order_by(col(Voucher.created_at).desc())
    ).all()
    data = [VoucherPublic.model_validate(v) for v in vouchers]
    return VouchersPublic(data=data, count=len(data))


@router.post(
    "/merchant/vouchers",
    response_model=VoucherPublic,
    status_code=status.HTTP_201_CREATED,
)
def merchant_create_store_voucher(
    session: SessionDep,
    store: ApprovedMerchantStoreDep,
    body: VoucherCreate,
) -> Any:
    code = body.code.strip().upper()
    existing = session.exec(select(Voucher).where(Voucher.code == code)).first()
    if existing:
        raise HTTPException(status_code=409, detail="Voucher code already exists")
    voucher = Voucher.model_validate(
        body,
        update={"code": code, "scope": VoucherScope.STORE, "store_id": store.id},
    )
    session.add(voucher)
    session.commit()
    session.refresh(voucher)
    return voucher


@router.patch("/merchant/vouchers/{voucher_id}", response_model=VoucherPublic)
def merchant_update_store_voucher(
    voucher_id: uuid.UUID,
    session: SessionDep,
    store: ApprovedMerchantStoreDep,
    body: VoucherUpdate,
) -> Any:
    voucher = session.get(Voucher, voucher_id)
    if (
        not voucher
        or voucher.scope != VoucherScope.STORE
        or voucher.store_id != store.id
    ):
        raise HTTPException(status_code=404, detail="Store voucher not found")
    update_data = body.model_dump(exclude_unset=True)
    if "usage_limit" in update_data and update_data["usage_limit"] < voucher.used_count:
        raise HTTPException(
            status_code=400, detail="usage_limit cannot be less than used_count"
        )
    voucher.sqlmodel_update(update_data)
    session.add(voucher)
    session.commit()
    session.refresh(voucher)
    return voucher
