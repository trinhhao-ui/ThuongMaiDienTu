import uuid
from typing import Any

from fastapi import APIRouter, HTTPException, status
from sqlmodel import col, select

from app.api.deps import CurrentUser, SessionDep
from app.models.user import (
    Message,
    UserAddress,
    UserAddressCreate,
    UserAddressesPublic,
    UserAddressPublic,
    UserAddressUpdate,
)

router = APIRouter(prefix="/addresses", tags=["addresses"])


@router.get("", response_model=UserAddressesPublic)
def list_my_addresses(session: SessionDep, current_user: CurrentUser) -> Any:
    addresses = session.exec(
        select(UserAddress)
        .where(UserAddress.user_id == current_user.id)
        .order_by(col(UserAddress.is_default).desc(), col(UserAddress.created_at).desc())
    ).all()
    data = [UserAddressPublic.model_validate(a) for a in addresses]
    return UserAddressesPublic(data=data, count=len(data))


@router.post("", response_model=UserAddressPublic, status_code=status.HTTP_201_CREATED)
def create_my_address(
    session: SessionDep,
    current_user: CurrentUser,
    body: UserAddressCreate,
) -> Any:
    if body.is_default:
        existing = session.exec(
            select(UserAddress).where(
                UserAddress.user_id == current_user.id,
                UserAddress.is_default == True,  # noqa: E712
            )
        ).all()
        for addr in existing:
            addr.is_default = False
            session.add(addr)

    address = UserAddress.model_validate(body, update={"user_id": current_user.id})
    session.add(address)
    session.commit()
    session.refresh(address)
    return address


@router.patch("/{address_id}", response_model=UserAddressPublic)
def update_my_address(
    address_id: uuid.UUID,
    session: SessionDep,
    current_user: CurrentUser,
    body: UserAddressUpdate,
) -> Any:
    address = session.get(UserAddress, address_id)
    if not address or address.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Address not found")

    update_data = body.model_dump(exclude_unset=True)
    if update_data.get("is_default") is True:
        existing = session.exec(
            select(UserAddress).where(
                UserAddress.user_id == current_user.id,
                UserAddress.id != address_id,
                UserAddress.is_default == True,  # noqa: E712
            )
        ).all()
        for addr in existing:
            addr.is_default = False
            session.add(addr)

    address.sqlmodel_update(update_data)
    session.add(address)
    session.commit()
    session.refresh(address)
    return address


@router.delete("/{address_id}", response_model=Message)
def delete_my_address(
    address_id: uuid.UUID,
    session: SessionDep,
    current_user: CurrentUser,
) -> Message:
    address = session.get(UserAddress, address_id)
    if not address or address.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Address not found")
    session.delete(address)
    session.commit()
    return Message(message="Address deleted successfully")
