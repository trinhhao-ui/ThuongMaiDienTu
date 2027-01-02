from typing import Any

from fastapi import APIRouter, HTTPException, Request
from sqlmodel import select

from app.api.deps import CurrentUser, SessionDep
from app.core.config import settings
from app.models.order import Order, OrderStatus, PaymentMethod, PaymentStatus, SubOrder
from app.models.payment import (
    MockPaymentRequest,
    PaymentConfigPublic,
    PaymentLog,
    PaymentStatusResponse,
    VNPayCreateUrlRequest,
    VNPayCreateUrlResponse,
)
from app.models.user import UserRole
from app.services.state_machine import (
    cancel_order_for_payment_failure,
    reconcile_cancelled_sub_orders_on_payment,
)
from app.services.vnpay_service import (
    build_payment_url,
    process_ipn,
    verify_signature,
)

router = APIRouter(prefix="/payments", tags=["payments"])


@router.get("/config", response_model=PaymentConfigPublic)
def get_payment_config() -> PaymentConfigPublic:
    return PaymentConfigPublic(enable_mock_payment=settings.ENABLE_MOCK_PAYMENT)


def _ensure_order_payable(session: SessionDep, order: Order) -> None:
    sub_statuses = session.exec(
        select(SubOrder.status).where(SubOrder.order_id == order.id)
    ).all()
    if sub_statuses and all(str(st) == OrderStatus.CANCELLED.value for st in sub_statuses):
        raise HTTPException(
            status_code=400, detail="Cannot pay for a cancelled order"
        )


@router.post("/vnpay/create-url", response_model=VNPayCreateUrlResponse)
def create_vnpay_payment_url(
    body: VNPayCreateUrlRequest,
    request: Request,
    session: SessionDep,
    current_user: CurrentUser,
) -> Any:
    order = session.get(Order, body.order_id)
    is_admin = current_user.is_superuser or current_user.role == UserRole.ADMIN
    if not order or (order.customer_id != current_user.id and not is_admin):
        raise HTTPException(status_code=404, detail="Order not found")
    if order.payment_method != PaymentMethod.VNPAY:
        raise HTTPException(
            status_code=400, detail="Order does not use VNPay payment method"
        )
    if str(order.payment_status) in {
        PaymentStatus.PAID.value,
        PaymentStatus.REFUND_REQUIRED.value,
        PaymentStatus.PARTIALLY_REFUNDED.value,
        PaymentStatus.REFUNDED.value,
        PaymentStatus.FAILED.value,
    }:
        raise HTTPException(
            status_code=400,
            detail=f"Order cannot be paid in status {order.payment_status}",
        )
    if order.grand_total <= 0:
        raise HTTPException(
            status_code=400, detail="VNPay cannot process 0 VND orders"
        )
    _ensure_order_payable(session, order)

    client_ip = request.client.host if request.client else "127.0.0.1"
    url = build_payment_url(order, client_ip=client_ip)
    return VNPayCreateUrlResponse(payment_url=url, txn_ref=order.payment_txn_ref)


@router.get("/vnpay/ipn")
def vnpay_ipn_webhook(request: Request, session: SessionDep) -> dict[str, str]:
    query_params = dict(request.query_params)
    return process_ipn(session, query_params)


@router.get("/vnpay/return", response_model=PaymentStatusResponse)
def vnpay_return_callback(request: Request, session: SessionDep) -> Any:
    query_params = dict(request.query_params)
    if not verify_signature(query_params, settings.VNPAY_HASH_SECRET):
        raise HTTPException(status_code=400, detail="Invalid VNPay signature")

    txn_ref = query_params.get("vnp_TxnRef", "")
    order = session.exec(select(Order).where(Order.payment_txn_ref == txn_ref)).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    if str(order.payment_status) == PaymentStatus.UNPAID.value:
        ipn_res = process_ipn(session, query_params)
        if ipn_res.get("RspCode") == "04":
            raise HTTPException(status_code=400, detail="Invalid payment amount")
        session.refresh(order)

    final_status = PaymentStatus(order.payment_status)
    if final_status == PaymentStatus.PAID:
        msg = "Payment verified"
    elif final_status == PaymentStatus.REFUND_REQUIRED:
        msg = "Order was cancelled before payment arrived; refund queued"
    elif final_status == PaymentStatus.FAILED:
        msg = "Payment failed or cancelled; reserved stock and vouchers restored"
    else:
        msg = "Payment pending confirmation"

    return PaymentStatusResponse(
        order_id=order.id,
        txn_ref=order.payment_txn_ref,
        payment_status=final_status,
        message=msg,
    )


@router.post("/mock/complete", response_model=PaymentStatusResponse)
def mock_complete_payment(
    body: MockPaymentRequest,
    session: SessionDep,
    current_user: CurrentUser,
) -> Any:
    if not settings.ENABLE_MOCK_PAYMENT:
        raise HTTPException(status_code=404, detail="Mock payment gateway is disabled")

    order = session.exec(
        select(Order)
        .where(Order.id == body.order_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).first()
    is_admin = current_user.is_superuser or current_user.role == UserRole.ADMIN
    if not order or (order.customer_id != current_user.id and not is_admin):
        raise HTTPException(status_code=404, detail="Order not found")

    if order.payment_method != PaymentMethod.MOCK:
        raise HTTPException(
            status_code=400,
            detail="Mock payment endpoint can only settle MOCK payment orders",
        )

    if str(order.payment_status) == PaymentStatus.PAID.value:
        return PaymentStatusResponse(
            order_id=order.id,
            txn_ref=order.payment_txn_ref,
            payment_status=PaymentStatus.PAID,
            message="Order already paid",
        )
    _ensure_order_payable(session, order)

    response_code = "00" if body.success else "99"
    if body.success:
        reconcile_cancelled_sub_orders_on_payment(
            session,
            order,
            late_reason="Thanh toán Mock hoàn tất sau khi đơn con đã bị hủy",
        )
    else:
        order.payment_status = PaymentStatus.FAILED
        cancel_order_for_payment_failure(
            session, order, reason="Mock payment failed"
        )
    session.add(order)

    existing_log = session.exec(
        select(PaymentLog).where(
            PaymentLog.gateway == "MOCK",
            PaymentLog.txn_ref == order.payment_txn_ref,
            PaymentLog.response_code == response_code,
        )
    ).first()
    if not existing_log:
        session.add(
            PaymentLog(
                order_id=order.id,
                txn_ref=order.payment_txn_ref,
                gateway="MOCK",
                response_code=response_code,
                raw_payload={"mock": True, "success": body.success},
            )
        )
    session.commit()
    session.refresh(order)

    return PaymentStatusResponse(
        order_id=order.id,
        txn_ref=order.payment_txn_ref,
        payment_status=PaymentStatus(order.payment_status),
        message="Mock payment completed" if body.success else "Mock payment failed",
    )
