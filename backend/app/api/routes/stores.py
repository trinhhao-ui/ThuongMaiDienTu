import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlmodel import col, select

from app.api.deps import (
    ApprovedMerchantStoreDep,
    MerchantStoreDep,
    SessionDep,
    require_roles,
)
from app.core.logging_utils import normalize_vietnamese_text
from app.models.store import (
    Store,
    StoreCreate,
    StorePublic,
    StoresPublic,
    StoreStatus,
    StoreStatusUpdate,
    StoreUpdate,
)
from app.models.user import User, UserRole
from app.services.store_service import is_store_open_now

router = APIRouter(tags=["stores"])


def _to_store_public(
    store: Store, *, include_commission_rate: bool = False
) -> StorePublic:
    assert store.owner_id is not None
    return StorePublic(
        id=store.id,
        owner_id=store.owner_id,
        name=store.name,
        description=store.description,
        address=store.address,
        district=store.district,
        district_code=store.district_code,
        ward_code=store.ward_code,
        phone=store.phone,
        cover_image_url=store.cover_image_url,
        open_time=store.open_time,
        close_time=store.close_time,
        latitude=store.latitude,
        longitude=store.longitude,
        seating_capacity=store.seating_capacity,
        is_accepting_orders=store.is_accepting_orders,
        status=store.status,
        commission_rate=store.commission_rate if include_commission_rate else None,
        is_open_now=is_store_open_now(store),
        created_at=store.created_at,
    )


# --- Public Customer Storefront ---
@router.get("/stores", response_model=StoresPublic)
def list_public_stores(
    session: SessionDep,
    district: str | None = None,
    is_open_now: bool | None = None,
    search: str | None = None,
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=200),
) -> Any:
    stmt = (
        select(Store)
        .where(Store.status == StoreStatus.APPROVED)
        .order_by(col(Store.created_at).desc())
    )
    stores = session.exec(stmt).all()

    norm_district = normalize_vietnamese_text(district) if district else ""
    norm_search = normalize_vietnamese_text(search) if search else ""

    filtered: list[StorePublic] = []
    for s in stores:
        if norm_district and norm_district not in normalize_vietnamese_text(s.district):
            continue
        if norm_search and norm_search not in normalize_vietnamese_text(
            f"{s.name} {s.description or ''}"
        ):
            continue
        pub = _to_store_public(s, include_commission_rate=False)
        if is_open_now is not None and pub.is_open_now is not is_open_now:
            continue
        filtered.append(pub)

    total = len(filtered)
    return StoresPublic(data=filtered[skip : skip + limit], count=total)


@router.get("/stores/{store_id}", response_model=StorePublic)
def get_public_store(store_id: uuid.UUID, session: SessionDep) -> Any:
    store = session.get(Store, store_id)
    if not store or store.status != StoreStatus.APPROVED:
        raise HTTPException(status_code=404, detail="Store not found")
    return _to_store_public(store, include_commission_rate=False)


# --- Merchant Store Management ---
@router.post(
    "/merchant/store",
    response_model=StorePublic,
    status_code=status.HTTP_201_CREATED,
)
def register_merchant_store(
    session: SessionDep,
    body: StoreCreate,
    current_user: Annotated[User, Depends(require_roles(UserRole.STORE_MANAGER, UserRole.ADMIN))],
) -> Any:
    existing = session.exec(select(Store).where(Store.owner_id == current_user.id)).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Merchant already has a registered store",
        )
    store = Store.model_validate(
        body,
        update={"owner_id": current_user.id, "status": StoreStatus.PENDING},
    )
    session.add(store)
    session.commit()
    session.refresh(store)
    return _to_store_public(store, include_commission_rate=True)


@router.get("/merchant/store", response_model=StorePublic)
def get_merchant_store(store: MerchantStoreDep) -> Any:
    return _to_store_public(store, include_commission_rate=True)


@router.patch("/merchant/store", response_model=StorePublic)
def update_merchant_store(
    session: SessionDep,
    store: ApprovedMerchantStoreDep,
    body: StoreUpdate,
) -> Any:
    update_data = body.model_dump(exclude_unset=True)
    store.sqlmodel_update(update_data)
    session.add(store)
    session.commit()
    session.refresh(store)
    return _to_store_public(store, include_commission_rate=True)


# --- Admin Store Moderation ---
@router.get(
    "/admin/stores",
    response_model=StoresPublic,
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
def admin_list_stores(
    session: SessionDep,
    status_filter: StoreStatus | None = Query(default=None, alias="status"),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=100, ge=1, le=200),
) -> Any:
    stmt = select(Store)
    if status_filter is not None:
        stmt = stmt.where(Store.status == status_filter)
    stmt = stmt.order_by(col(Store.created_at).desc())
    stores = session.exec(stmt).all()
    public_stores = [_to_store_public(s, include_commission_rate=True) for s in stores]
    return StoresPublic(
        data=public_stores[skip : skip + limit],
        count=len(public_stores),
    )


@router.patch(
    "/admin/stores/{store_id}/status",
    response_model=StorePublic,
    dependencies=[Depends(require_roles(UserRole.ADMIN))],
)
def admin_update_store_status(
    store_id: uuid.UUID,
    session: SessionDep,
    body: StoreStatusUpdate,
) -> Any:
    store = session.get(Store, store_id)
    if not store:
        raise HTTPException(status_code=404, detail="Store not found")
    store.status = body.status
    if body.commission_rate is not None:
        store.commission_rate = body.commission_rate
    session.add(store)
    session.commit()
    session.refresh(store)
    return _to_store_public(store, include_commission_rate=True)
