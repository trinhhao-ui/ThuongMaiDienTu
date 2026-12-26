from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from sqlmodel import col, select

from app.api.deps import MerchantStoreDep, SessionDep, require_roles
from app.models.user import UserRole
from app.models.voucher import (
    Voucher,
    VoucherCreate,
    VoucherPreviewRequest,
    VoucherPreviewResponse,
    VoucherPublic,
    VoucherScope,
    VouchersPublic,
)
from app.services.voucher_service import calculate_discount

router = APIRouter(tags=["vouchers"])


@router.get("/vouchers", response_model=VouchersPublic)
def list_active_vouchers(
    session: SessionDep,
    scope: VoucherScope | None = None,
) -> Any:
    stmt = select(Voucher).where(Voucher.is_active == True)  # noqa: E712
    if scope is not None:
        stmt = stmt.where(Voucher.scope == scope)
    stmt = stmt.order_by(col(Voucher.created_at).desc())
    vouchers = session.exec(stmt).all()
    data = [VoucherPublic.model_validate(v) for v in vouchers]
    return VouchersPublic(data=data, count=len(data))


@router.post("/vouchers/preview", response_model=VoucherPreviewResponse)
def preview_voucher(
    session: SessionDep,
    body: VoucherPreviewRequest,
) -> Any:
    voucher = session.exec(
        select(Voucher).where(Voucher.code == body.code.strip().upper())
    ).first()
    if not voucher:
        raise HTTPException(status_code=404, detail="Voucher not found")
    if voucher.scope == VoucherScope.STORE and voucher.store_id != body.store_id:
        raise HTTPException(
            status_code=400, detail="Store voucher does not apply to this store"
        )
    if body.store_id is not None and voucher.scope != VoucherScope.STORE:
        raise HTTPException(
            status_code=400, detail="Platform voucher cannot be used as a store voucher"
        )
    try:
        discount = calculate_discount(
            voucher,
            subtotal=body.subtotal,
            shipping_fee=body.shipping_fee,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    return VoucherPreviewResponse(
        code=voucher.code,
        scope=voucher.scope,
        discount_type=voucher.discount_type,
        discount_amount=discount,
    )


@router.post(
    "/admin/vouchers",
    response_model=VoucherPublic,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
def admin_create_platform_voucher(
    session: SessionDep,
    body: VoucherCreate,
) -> Any:
    code = body.code.strip().upper()
    existing = session.exec(select(Voucher).where(Voucher.code == code)).first()
    if existing:
        raise HTTPException(status_code=409, detail="Voucher code already exists")
    voucher = Voucher.model_validate(
        body,
        update={"code": code, "scope": VoucherScope.PLATFORM, "store_id": None},
    )
    session.add(voucher)
    session.commit()
    session.refresh(voucher)
    return voucher


@router.post(
    "/merchant/vouchers",
    response_model=VoucherPublic,
    status_code=status.HTTP_201_CREATED,
)
def merchant_create_store_voucher(
    session: SessionDep,
    store: MerchantStoreDep,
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
