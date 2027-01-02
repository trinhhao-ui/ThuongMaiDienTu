import json
import uuid
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from sqlmodel import select

from app.api.deps import (
    ApprovedMerchantStoreDep,
    CurrentUser,
    SessionDep,
    require_roles,
    resolve_scoped_store_id,
)
from app.api.routes.orders import _build_sub_order_public
from app.core.config import settings
from app.models.order import SubOrder, SubOrderPublic
from app.models.shipping import (
    DeliveryDistanceCheckRequest,
    DeliveryDistanceCheckResponse,
    NearestBranchRequest,
    NearestBranchResponse,
    Shipment,
    ShippingCarrier,
    ShippingConfigPublic,
    ShippingQuoteRequest,
    ShippingQuoteResponse,
    WebhookAckResponse,
    WebhookSimulateRequest,
)
from app.models.store import Store, StoreStatus
from app.models.user import UserRole
from app.services.geo_service import (
    distance_result_to_dict,
    evaluate_delivery_distance,
    find_nearest_branch,
)
from app.services.shipping_service import (
    dispatch_sub_order_to_carrier,
    process_carrier_webhook,
    quote_shipping_fee,
)

router = APIRouter(tags=["shipping"])


@router.get("/shipping/config", response_model=ShippingConfigPublic)
def get_shipping_config() -> ShippingConfigPublic:
    return ShippingConfigPublic(enable_mock_shipping=settings.ENABLE_MOCK_SHIPPING)


@router.post("/shipping/quote", response_model=ShippingQuoteResponse)
def get_shipping_quote(
    body: ShippingQuoteRequest,
    session: SessionDep,
) -> ShippingQuoteResponse:
    store = session.get(Store, body.store_id)
    if not store or store.status != StoreStatus.APPROVED:
        raise HTTPException(status_code=404, detail="Store not found")
    return quote_shipping_fee(
        store=store,
        to_district=body.to_district,
        fulfillment_type=body.fulfillment_type,
        weight_grams=body.weight_grams,
        to_city=body.to_city,
    )


@router.post("/shipping/check-distance", response_model=DeliveryDistanceCheckResponse)
def check_delivery_distance(
    body: DeliveryDistanceCheckRequest,
    session: SessionDep,
) -> Any:
    """Geocode customer address and validate Haversine distance against UnoPizza's 10 km radius."""
    store = session.get(Store, body.store_id)
    if not store or store.status != StoreStatus.APPROVED:
        raise HTTPException(status_code=404, detail="Không tìm thấy chi nhánh UnoPizza")
    try:
        result = evaluate_delivery_distance(
            session,
            store=store,
            address_line=body.address_line,
            district=body.district,
            city=body.city,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return DeliveryDistanceCheckResponse(**distance_result_to_dict(result))


@router.post("/shipping/nearest-branch", response_model=NearestBranchResponse)
def resolve_nearest_branch(
    body: NearestBranchRequest,
    session: SessionDep,
) -> Any:
    """Auto-select the nearest open UnoPizza branch for a customer delivery address."""
    try:
        result = find_nearest_branch(
            session,
            address_line=body.address_line,
            district=body.district,
            city=body.city,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return NearestBranchResponse(**result)


@router.post(
    "/admin/sub-orders/{sub_order_id}/dispatch",
    response_model=SubOrderPublic,
    dependencies=[Depends(require_roles(UserRole.ADMIN, UserRole.STORE_MANAGER))],
)
def admin_dispatch_sub_order(
    sub_order_id: uuid.UUID,
    session: SessionDep,
    current_user: CurrentUser,
) -> Any:
    """Dispatch a PREPARING/PACKING sub-order to 3PL carrier (AhaMove/GHN) from Admin/Branch console."""
    scoped_store_id = resolve_scoped_store_id(current_user)
    sub_order = session.get(SubOrder, sub_order_id)
    if not sub_order:
        raise HTTPException(status_code=404, detail="Sub-order not found")
    if scoped_store_id is not None and sub_order.store_id != scoped_store_id:
        raise HTTPException(
            status_code=403,
            detail="STORE_MANAGER chỉ được điều phối vận chuyển đơn hàng thuộc chi nhánh mình quản lý.",
        )
    updated_sub, _shipment = dispatch_sub_order_to_carrier(
        session, sub_order_id, current_user
    )
    return _build_sub_order_public(session, updated_sub)


@router.post(
    "/merchant/sub-orders/{sub_order_id}/dispatch",
    response_model=SubOrderPublic,
)
def merchant_dispatch_sub_order(
    sub_order_id: uuid.UUID,
    session: SessionDep,
    store: ApprovedMerchantStoreDep,
    current_user: CurrentUser,
) -> Any:
    sub_order = session.get(SubOrder, sub_order_id)
    if not sub_order or sub_order.store_id != store.id:
        raise HTTPException(status_code=404, detail="Sub-order not found")
    updated_sub, _shipment = dispatch_sub_order_to_carrier(
        session, sub_order_id, current_user
    )
    return _build_sub_order_public(session, updated_sub)


async def _parse_webhook_json(request: Request) -> tuple[bytes, dict[str, Any]]:
    raw_body = await request.body()
    try:
        parsed = json.loads(raw_body.decode("utf-8"))
        if not isinstance(parsed, dict):
            raise ValueError("Payload must be a JSON object")
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid JSON webhook payload",
        )
    return raw_body, parsed


@router.post("/shipping/webhooks/ahamove", response_model=WebhookAckResponse)
async def ahamove_webhook(
    request: Request,
    session: SessionDep,
    x_webhook_secret: str | None = Header(default=None, alias="X-Webhook-Secret"),
    x_webhook_signature: str | None = Header(default=None, alias="X-Webhook-Signature"),
) -> WebhookAckResponse:
    raw_body, payload = await _parse_webhook_json(request)
    return process_carrier_webhook(
        session=session,
        carrier=ShippingCarrier.AHAMOVE,
        payload=payload,
        secret_header=x_webhook_secret,
        signature_header=x_webhook_signature,
        raw_body=raw_body,
    )


@router.post("/shipping/webhooks/ghn", response_model=WebhookAckResponse)
async def ghn_webhook(
    request: Request,
    session: SessionDep,
    x_webhook_secret: str | None = Header(default=None, alias="X-Webhook-Secret"),
    x_webhook_signature: str | None = Header(default=None, alias="X-Webhook-Signature"),
) -> WebhookAckResponse:
    raw_body, payload = await _parse_webhook_json(request)
    return process_carrier_webhook(
        session=session,
        carrier=ShippingCarrier.GHN,
        payload=payload,
        secret_header=x_webhook_secret,
        signature_header=x_webhook_signature,
        raw_body=raw_body,
    )


@router.post("/shipping/mock/simulate-event", response_model=SubOrderPublic)
def simulate_mock_shipping_event(
    body: WebhookSimulateRequest,
    session: SessionDep,
    current_user: CurrentUser,
) -> Any:
    if not settings.ENABLE_MOCK_SHIPPING:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Mock shipping simulator is disabled",
        )

    sub_order = session.get(SubOrder, body.sub_order_id)
    if not sub_order:
        raise HTTPException(status_code=404, detail="Sub-order not found")

    store = session.get(Store, sub_order.store_id)
    is_admin = current_user.is_superuser or current_user.role == UserRole.ADMIN
    is_branch_manager = (
        store is not None
        and current_user.role == UserRole.STORE_MANAGER
        and current_user.managed_store_id == store.id
        and store.status == StoreStatus.APPROVED
    )
    is_merchant_owner = (
        store is not None
        and store.owner_id == current_user.id
        and store.status == StoreStatus.APPROVED
    )
    if not (is_admin or is_branch_manager or is_merchant_owner):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only an approved store merchant or an admin can simulate carrier webhooks",
        )

    shipment = session.exec(
        select(Shipment).where(Shipment.sub_order_id == sub_order.id)
    ).first()
    if not shipment:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Sub-order has not been dispatched to a 3PL carrier yet",
        )

    webhook_payload: dict[str, Any] = {
        "tracking_code": shipment.tracking_code,
        "status": body.event_status.value,
        "source": "mock_simulator_ui",
    }
    if body.driver_name:
        webhook_payload["driver_name"] = body.driver_name
    if body.driver_phone:
        webhook_payload["driver_phone"] = body.driver_phone
    if body.cancel_reason:
        webhook_payload["cancel_reason"] = body.cancel_reason

    process_carrier_webhook(
        session=session,
        carrier=ShippingCarrier(shipment.carrier),
        payload=webhook_payload,
        secret_header=settings.SHIPPING_WEBHOOK_SECRET,
    )
    refreshed = session.get(SubOrder, sub_order.id)
    assert refreshed is not None
    return _build_sub_order_public(session, refreshed)
