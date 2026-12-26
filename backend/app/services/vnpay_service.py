import hashlib
import hmac
from collections.abc import Mapping
from datetime import datetime, timedelta
from urllib.parse import quote_plus
from zoneinfo import ZoneInfo

from sqlmodel import Session, select

from app.core.config import settings
from app.models.order import Order, OrderStatus, PaymentStatus, RefundRecord, SubOrder
from app.models.payment import PaymentLog
from app.services.state_machine import cancel_order_for_payment_failure

VN_TZ = ZoneInfo("Asia/Ho_Chi_Minh")


def _build_hash_data(params: Mapping[str, str]) -> str:
    items = sorted(
        (k, str(v))
        for k, v in params.items()
        if k not in ("vnp_SecureHash", "vnp_SecureHashType")
        and v is not None
        and str(v) != ""
    )
    return "&".join(f"{k}={quote_plus(v)}" for k, v in items)


def sign_vnpay_params(params: Mapping[str, str], hash_secret: str) -> str:
    hash_data = _build_hash_data(params)
    return hmac.new(
        hash_secret.encode("utf-8"),
        hash_data.encode("utf-8"),
        hashlib.sha512,
    ).hexdigest()


def verify_signature(query_params: Mapping[str, str], hash_secret: str) -> bool:
    received_hash = query_params.get("vnp_SecureHash")
    if not received_hash:
        return False
    expected_hash = sign_vnpay_params(query_params, hash_secret)
    return hmac.compare_digest(received_hash.lower(), expected_hash.lower())


def build_payment_url(
    order: Order,
    client_ip: str = "127.0.0.1",
    *,
    expire_minutes: int = 15,
) -> str:
    now_vn = datetime.now(VN_TZ)
    create_date = now_vn.strftime("%Y%m%d%H%M%S")
    expire_date = (now_vn + timedelta(minutes=expire_minutes)).strftime("%Y%m%d%H%M%S")
    params: dict[str, str] = {
        "vnp_Version": "2.1.0",
        "vnp_Command": "pay",
        "vnp_TmnCode": settings.VNPAY_TMN_CODE,
        "vnp_Amount": str(int(order.grand_total) * 100),
        "vnp_CurrCode": "VND",
        "vnp_TxnRef": order.payment_txn_ref,
        "vnp_OrderInfo": f"Thanh toan don hang Unopizza {order.payment_txn_ref}",
        "vnp_OrderType": "other",
        "vnp_Locale": "vn",
        "vnp_ReturnUrl": settings.VNPAY_RETURN_URL,
        "vnp_IpAddr": client_ip or "127.0.0.1",
        "vnp_CreateDate": create_date,
        "vnp_ExpireDate": expire_date,
    }
    query_string = _build_hash_data(params)
    secure_hash = sign_vnpay_params(params, settings.VNPAY_HASH_SECRET)
    return f"{settings.VNPAY_PAYMENT_URL}?{query_string}&vnp_SecureHash={secure_hash}"


def process_ipn(session: Session, query_params: dict[str, str]) -> dict[str, str]:
    """Handle VNPay IPN webhook idempotently per VNPay v2.1.0 specification."""
    if not verify_signature(query_params, settings.VNPAY_HASH_SECRET):
        return {"RspCode": "97", "Message": "Invalid signature"}

    txn_ref = query_params.get("vnp_TxnRef", "")
    order = session.exec(
        select(Order)
        .where(Order.payment_txn_ref == txn_ref)
        .with_for_update()
        .execution_options(populate_existing=True)
    ).first()
    if not order:
        return {"RspCode": "01", "Message": "Order not found"}

    try:
        vnp_amount = int(query_params.get("vnp_Amount", "-1"))
    except ValueError:
        return {"RspCode": "04", "Message": "Invalid amount"}

    if vnp_amount != int(order.grand_total) * 100:
        return {"RspCode": "04", "Message": "Invalid amount"}

    response_code = query_params.get("vnp_ResponseCode", "")
    transaction_status = query_params.get("vnp_TransactionStatus", response_code)

    already_paid_states = {
        PaymentStatus.PAID.value,
        PaymentStatus.REFUND_REQUIRED.value,
        PaymentStatus.PARTIALLY_REFUNDED.value,
        PaymentStatus.REFUNDED.value,
    }
    if str(order.payment_status) in already_paid_states:
        return {"RspCode": "02", "Message": "Order already confirmed"}

    existing_log = session.exec(
        select(PaymentLog).where(
            PaymentLog.gateway == "VNPAY",
            PaymentLog.txn_ref == txn_ref,
            PaymentLog.response_code == response_code,
        )
    ).first()
    if existing_log:
        return {"RspCode": "02", "Message": "Order already confirmed"}

    sub_statuses = list(
        session.exec(
            select(SubOrder.status).where(SubOrder.order_id == order.id)
        ).all()
    )
    all_cancelled = bool(sub_statuses) and all(
        str(st) == OrderStatus.CANCELLED.value for st in sub_statuses
    )

    if response_code == "00" and transaction_status == "00":
        if all_cancelled:
            # Late VNPay payment received after order was already cancelled -> flag refund
            order.payment_status = PaymentStatus.REFUND_REQUIRED
            order.refund_required_amount = order.grand_total
            session.add(
                RefundRecord(
                    order_id=order.id,
                    sub_order_id=None,
                    amount=order.grand_total,
                    reason="Thanh toán VNPay đến trễ sau khi đơn hàng đã bị hủy",
                    status="PENDING",
                )
            )
        else:
            order.payment_status = PaymentStatus.PAID
    else:
        order.payment_status = PaymentStatus.FAILED
        cancel_order_for_payment_failure(
            session,
            order,
            reason=f"Thanh toán VNPay thất bại hoặc bị hủy (mã {response_code or 'unknown'})",
        )

    session.add(order)
    log_entry = PaymentLog(
        order_id=order.id,
        txn_ref=txn_ref,
        gateway="VNPAY",
        response_code=response_code,
        raw_payload=dict(query_params),
    )
    session.add(log_entry)
    session.commit()
    return {"RspCode": "00", "Message": "Confirm Success"}
