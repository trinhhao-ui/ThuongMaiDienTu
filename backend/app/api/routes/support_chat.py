"""Hero Brand Video + Smart Support Chat (AI + Real-Time WebSocket Admin/Staff Inbox)."""

from __future__ import annotations

import io
import secrets
import time
import uuid
from collections import defaultdict
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated, Any

import jwt
from fastapi import (
    APIRouter,
    Depends,
    File,
    HTTPException,
    Query,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
    status,
)
from jwt.exceptions import InvalidTokenError
from PIL import Image, UnidentifiedImageError
from pydantic import ValidationError
from sqlmodel import Session, select

from app.api.deps import (
    CurrentUser,
    OptionalCurrentUser,
    SessionDep,
    require_roles,
    resolve_scoped_store_id,
)
from app.core import security
from app.core.config import settings
from app.core.db import engine
from app.models import Order, OrderItem, Store, SubOrder, TokenPayload, User, UserRole
from app.models.support_chat import (
    ChatSenderRole,
    ConversationMode,
    ConversationStatus,
    HeroVideoConfig,
    HeroVideoConfigPublic,
    HeroVideoConfigUpdate,
    LinkedOrderSummary,
    SendMessageResponse,
    StaffPresencePublic,
    SupportConversation,
    SupportConversationCreate,
    SupportConversationPublic,
    SupportConversationsPublic,
    SupportConversationUpdate,
    SupportMessage,
    SupportMessageCreate,
    SupportMessagePublic,
)
from app.models.user import RevokedToken
from app.services.ai_support import generate_ai_support_reply, get_ai_provider_info

router = APIRouter(tags=["support-chat"])

UPLOADS_DIR = Path(__file__).resolve().parents[3] / "uploads"
HERO_UPLOAD_DIR = UPLOADS_DIR / "hero"
CHAT_UPLOAD_DIR = UPLOADS_DIR / "chat"
HERO_UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
CHAT_UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

STAFF_ROLES = (
    UserRole.ADMIN,
    UserRole.STAFF,
    UserRole.STORE_MANAGER,
)
HERO_MANAGER_ROLES = (UserRole.ADMIN,)

# Real live staff presence tracker: user_id -> last heartbeat epoch seconds
_STAFF_HEARTBEATS: dict[uuid.UUID, float] = {}
_STAFF_TTL_SECONDS = 90.0

# Real-time WebSocket connection registry: conversation_id -> set[WebSocket]
_CONV_SOCKETS: dict[uuid.UUID, set[WebSocket]] = defaultdict(set)
# Admin/Staff inbox listeners: websocket -> scoped_store_id (None for ADMIN)
_ADMIN_SOCKETS: dict[WebSocket, uuid.UUID | None] = {}


def _utcnow() -> datetime:
    return datetime.now(UTC)


def _online_staff_count() -> int:
    now_ts = time.time()
    expired = [uid for uid, ts in _STAFF_HEARTBEATS.items() if now_ts - ts > _STAFF_TTL_SECONDS]
    for uid in expired:
        _STAFF_HEARTBEATS.pop(uid, None)
    return len(_STAFF_HEARTBEATS)


OptionalUser = OptionalCurrentUser


def _is_staff(user: User | None) -> bool:
    if not user:
        return False
    return bool(user.is_superuser or user.role in STAFF_ROLES)


async def _broadcast_conversation_event(
    conversation_id: uuid.UUID,
    event: dict[str, Any],
    *,
    order_store_id: uuid.UUID | None = None,
) -> None:
    dead: list[WebSocket] = []
    for ws in list(_CONV_SOCKETS.get(conversation_id, set())):
        try:
            await ws.send_json(event)
        except Exception:
            dead.append(ws)
    for ws in dead:
        _CONV_SOCKETS[conversation_id].discard(ws)

    if order_store_id is None and _ADMIN_SOCKETS:
        with Session(engine) as s:
            conv_row = s.get(SupportConversation, conversation_id)
            if conv_row and conv_row.order_id is not None:
                ord_row = s.get(Order, conv_row.order_id)
                if ord_row is not None:
                    order_store_id = ord_row.store_id

    dead_admin: list[WebSocket] = []
    for ws, scoped_sid in list(_ADMIN_SOCKETS.items()):
        if (
            scoped_sid is not None
            and order_store_id is not None
            and scoped_sid != order_store_id
        ):
            continue
        try:
            await ws.send_json(event)
        except Exception:
            dead_admin.append(ws)
    for ws in dead_admin:
        _ADMIN_SOCKETS.pop(ws, None)


def _build_order_summary(session: Session, order_id: uuid.UUID | None) -> LinkedOrderSummary | None:
    if not order_id:
        return None
    order = session.get(Order, order_id)
    if not order:
        return None
    subs = list(session.exec(select(SubOrder).where(SubOrder.order_id == order.id)).all())
    store_names: list[str] = []
    item_parts: list[str] = []
    for sub in subs:
        st = session.get(Store, sub.store_id)
        if st and st.name not in store_names:
            store_names.append(st.name)
        items = list(session.exec(select(OrderItem).where(OrderItem.sub_order_id == sub.id)).all())
        for it in items:
            item_parts.append(f"{it.quantity}x {it.product_name_snapshot}")
    overall_status = str(subs[0].status) if subs else "PENDING"
    recipient = str(order.shipping_address_snapshot.get("recipient_name", "Khách hàng"))
    return LinkedOrderSummary(
        id=order.id,
        status=overall_status,
        total_amount=int(order.grand_total),
        delivery_mode=str(order.delivery_mode),
        recipient_name=recipient,
        created_at=order.created_at,
        item_summary=", ".join(item_parts[:4]) + ("..." if len(item_parts) > 4 else ""),
        store_names=store_names,
    )


def _serialize_conversation(
    session: Session,
    conv: SupportConversation,
    *,
    include_messages: bool = True,
    expose_guest_token: bool = False,
) -> SupportConversationPublic:
    customer_name = conv.guest_name or "Khách vãng lai"
    customer_phone = conv.guest_phone
    customer_email = conv.guest_email
    if conv.user_id:
        u = session.get(User, conv.user_id)
        if u:
            customer_name = u.full_name or u.email
            customer_email = u.email
            customer_phone = customer_phone or u.phone

    assigned_staff_name: str | None = None
    if conv.assigned_staff_id:
        staff_user = session.get(User, conv.assigned_staff_id)
        if staff_user:
            assigned_staff_name = staff_user.full_name or staff_user.email

    messages: list[SupportMessagePublic] = []
    if include_messages:
        rows = list(
            session.exec(
                select(SupportMessage)
                .where(SupportMessage.conversation_id == conv.id)
                .order_by(SupportMessage.created_at.asc())  # type: ignore[attr-defined]
            ).all()
        )
        messages = [SupportMessagePublic.model_validate(m) for m in rows]

    return SupportConversationPublic(
        id=conv.id,
        user_id=conv.user_id,
        customer_name=customer_name,
        customer_phone=customer_phone,
        customer_email=customer_email,
        guest_token=conv.guest_token if expose_guest_token else None,
        order_id=conv.order_id,
        order_summary=_build_order_summary(session, conv.order_id),
        mode=conv.mode,
        status=conv.status,
        assigned_staff_id=conv.assigned_staff_id,
        assigned_staff_name=assigned_staff_name,
        unread_by_customer=conv.unread_by_customer,
        unread_by_staff=conv.unread_by_staff,
        last_message_preview=conv.last_message_preview,
        last_message_at=conv.last_message_at,
        created_at=conv.created_at,
        messages=messages,
    )


def _assert_conversation_access(
    conv: SupportConversation,
    current_user: User | None,
    guest_token: str | None,
    session: Session | None = None,
) -> None:
    if _is_staff(current_user):
        assert current_user is not None
        if current_user.is_superuser or current_user.role == UserRole.ADMIN:
            return
        # Enforce branch isolation for STAFF / STORE_MANAGER (P0-6)
        scoped_store_id = resolve_scoped_store_id(current_user)
        if conv.order_id is not None and session is not None:
            order = session.get(Order, conv.order_id)
            if order is not None and order.store_id is not None and order.store_id != scoped_store_id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Bạn không có quyền truy cập hội thoại thuộc chi nhánh khác",
                )
        return
    if conv.user_id is not None:
        if current_user is None or current_user.id != conv.user_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Bạn không có quyền truy cập cuộc hội thoại này",
            )
        return
    # Guest conversation
    if not guest_token or conv.guest_token != guest_token:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Mã phiên hội thoại không hợp lệ",
        )


# ===========================================================================
# 1. HERO BRAND VIDEO CONFIG (Public + Admin/Marketing Manager + File Upload)
# ===========================================================================


def _get_or_create_hero_config(session: Session) -> HeroVideoConfig:
    cfg = session.exec(select(HeroVideoConfig)).first()
    if cfg is None:
        cfg = HeroVideoConfig()
        session.add(cfg)
        session.commit()
        session.refresh(cfg)
    return cfg


@router.get("/hero-video", response_model=HeroVideoConfigPublic | None)
def get_public_hero_video(session: SessionDep) -> HeroVideoConfigPublic | None:
    cfg = _get_or_create_hero_config(session)
    if not cfg.is_active:
        return None
    now = _utcnow()
    if cfg.starts_at and cfg.starts_at > now:
        return None
    if cfg.ends_at and cfg.ends_at < now:
        return None
    return HeroVideoConfigPublic.model_validate(cfg)


@router.get(
    "/admin/hero-video",
    response_model=HeroVideoConfigPublic,
    dependencies=[Depends(require_roles(*HERO_MANAGER_ROLES))],
)
def get_admin_hero_video(session: SessionDep) -> HeroVideoConfigPublic:
    return HeroVideoConfigPublic.model_validate(_get_or_create_hero_config(session))


@router.put(
    "/admin/hero-video",
    response_model=HeroVideoConfigPublic,
)
def update_admin_hero_video(
    session: SessionDep,
    body: HeroVideoConfigUpdate,
    current_user: Annotated[User, Depends(require_roles(*HERO_MANAGER_ROLES))],
) -> HeroVideoConfigPublic:
    cfg = _get_or_create_hero_config(session)
    update_data = body.model_dump(exclude_unset=True)
    for k, v in update_data.items():
        setattr(cfg, k, v)
    cfg.updated_at = _utcnow()
    cfg.updated_by_id = current_user.id
    session.add(cfg)
    session.commit()
    session.refresh(cfg)
    return HeroVideoConfigPublic.model_validate(cfg)


@router.post("/admin/hero-video/upload")
async def upload_hero_media(
    _current_user: Annotated[User, Depends(require_roles(*HERO_MANAGER_ROLES))],
    file: UploadFile = File(...),
) -> dict[str, str]:
    allowed_exts = {".mp4", ".webm", ".mov", ".jpg", ".jpeg", ".png", ".webp"}
    ext = Path(file.filename or "").suffix.lower()
    if ext not in allowed_exts:
        raise HTTPException(
            status_code=400,
            detail="Định dạng không hỗ trợ. Chỉ chấp nhận MP4, WebM, MOV hoặc ảnh JPG, PNG, WebP.",
        )
    content = await file.read()
    max_bytes = 50 * 1024 * 1024 if ext in {".mp4", ".webm", ".mov"} else 8 * 1024 * 1024
    if len(content) > max_bytes:
        raise HTTPException(status_code=400, detail="Dung lượng tệp vượt quá giới hạn cho phép.")

    filename = f"{uuid.uuid4().hex}{ext}"
    dest = HERO_UPLOAD_DIR / filename
    dest.write_bytes(content)
    kind = "video" if ext in {".mp4", ".webm", ".mov"} else "poster"
    return {"url": f"/uploads/hero/{filename}", "kind": kind}


# ===========================================================================
# 2. SUPPORT CHAT PRESENCE & IMAGE UPLOAD
# ===========================================================================


@router.get("/support-chat/presence", response_model=StaffPresencePublic)
def get_support_presence() -> StaffPresencePublic:
    online_count = _online_staff_count()
    is_demo, provider = get_ai_provider_info()
    return StaffPresencePublic(
        staff_online=online_count > 0,
        online_count=online_count,
        ai_is_demo_mode=is_demo,
        ai_provider=provider,
    )


@router.post("/support-chat/staff/heartbeat", response_model=StaffPresencePublic)
def staff_presence_heartbeat(
    current_user: Annotated[User, Depends(require_roles(*STAFF_ROLES))],
) -> StaffPresencePublic:
    _STAFF_HEARTBEATS[current_user.id] = time.time()
    return get_support_presence()


@router.post("/support-chat/upload")
async def upload_chat_image(
    session: SessionDep,
    file: UploadFile = File(...),
    current_user: OptionalCurrentUser = None,
    conversation_id: uuid.UUID | None = Query(default=None),
    guest_token: str | None = Query(default=None),
) -> dict[str, str]:
    if current_user is None:
        if conversation_id is None or not guest_token:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Vui lòng đăng nhập hoặc bắt đầu phiên chat trước khi gửi ảnh.",
            )
        conv = session.get(SupportConversation, conversation_id)
        if not conv or not conv.guest_token or not secrets.compare_digest(
            conv.guest_token, guest_token
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Phiên chat không hợp lệ để tải ảnh.",
            )

    allowed_exts = {".jpg", ".jpeg", ".png", ".webp", ".gif"}
    ext = Path(file.filename or "").suffix.lower()
    if ext not in allowed_exts:
        raise HTTPException(
            status_code=400,
            detail="Chỉ hỗ trợ gửi ảnh định dạng JPG, PNG, WebP hoặc GIF.",
        )
    content = await file.read()
    if len(content) == 0:
        raise HTTPException(status_code=400, detail="Tệp ảnh rỗng.")
    if len(content) > 5 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Ảnh gửi lên không được vượt quá 5MB.")
    try:
        img = Image.open(io.BytesIO(content))
        img.verify()
    except (UnidentifiedImageError, OSError):
        raise HTTPException(
            status_code=400,
            detail="Nội dung tệp không phải hình ảnh hợp lệ.",
        )
    filename = f"{uuid.uuid4().hex}{ext}"
    (CHAT_UPLOAD_DIR / filename).write_bytes(content)
    return {"url": f"/uploads/chat/{filename}"}


# ===========================================================================
# 3. CUSTOMER CONVERSATIONS (AI + LIVE STAFF CHAT)
# ===========================================================================


@router.post("/support-chat/conversations", response_model=SupportConversationPublic)
async def create_or_resume_conversation(
    session: SessionDep,
    body: SupportConversationCreate,
    current_user: OptionalUser,
) -> SupportConversationPublic:
    # Verify order ownership if order_id is provided
    linked_order_id: uuid.UUID | None = None
    if body.order_id is not None:
        order = session.get(Order, body.order_id)
        if not order:
            raise HTTPException(status_code=404, detail="Không tìm thấy đơn hàng.")
        if not _is_staff(current_user):
            if current_user is None or order.customer_id != current_user.id:
                raise HTTPException(
                    status_code=403,
                    detail="Bạn chỉ có thể đính kèm đơn hàng thuộc tài khoản của mình.",
                )
        linked_order_id = order.id

    if current_user is None and body.mode == ConversationMode.STAFF:
        if not (body.guest_name and body.guest_name.strip()) or not (
            body.guest_phone and body.guest_phone.strip()
        ):
            raise HTTPException(
                status_code=400,
                detail="Vui lòng nhập họ tên và số điện thoại để nhân viên hỗ trợ liên hệ lại.",
            )

    guest_token = secrets.token_hex(24) if current_user is None else None
    conv = SupportConversation(
        user_id=current_user.id if current_user else None,
        guest_name=(body.guest_name.strip() if body.guest_name else None),
        guest_phone=(body.guest_phone.strip() if body.guest_phone else None),
        guest_email=(body.guest_email.strip() if body.guest_email else None),
        guest_token=guest_token,
        order_id=linked_order_id,
        mode=body.mode,
        status=ConversationStatus.NEW,
    )
    session.add(conv)
    session.commit()
    session.refresh(conv)

    # Welcome system/AI greeting
    is_demo, _ = get_ai_provider_info()
    online_count = _online_staff_count()
    if conv.mode == ConversationMode.AI:
        welcome_text = (
            "Xin chào! Mình là **Trợ lý AI UnoPizza** 🍕. "
            "Mình có thể tư vấn thực đơn, combo, mã giảm giá, chi nhánh giao hàng hoặc tra cứu đơn hàng của bạn."
            + (
                "\n*(Chế độ Demo dữ liệu thực tế — chưa cấu hình LLM API Key bên ngoài)*"
                if is_demo
                else ""
            )
        )
        welcome_role = ChatSenderRole.AI
        welcome_name = "Trợ lý AI UnoPizza"
    else:
        welcome_text = (
            "Bạn đã kết nối với kênh **Nhân viên hỗ trợ UnoPizza**. "
            + (
                "Hiện đang có nhân viên trực tuyến, vui lòng nhắn nội dung cần hỗ trợ!"
                if online_count > 0
                else "Hiện nhân viên đang ngoại tuyến. Bạn cứ để lại tin nhắn hoặc ảnh, hệ thống đã lưu lại và nhân viên sẽ phản hồi sớm nhất!"
            )
        )
        welcome_role = ChatSenderRole.SYSTEM
        welcome_name = "Hệ thống UnoPizza"

    welcome_msg = SupportMessage(
        conversation_id=conv.id,
        sender_role=welcome_role,
        sender_name=welcome_name,
        content=welcome_text,
        is_read=True,
    )
    session.add(welcome_msg)
    conv.last_message_preview = welcome_text[:200]
    conv.last_message_at = _utcnow()
    session.add(conv)
    session.commit()

    if body.initial_message and body.initial_message.strip():
        await send_customer_message(
            conversation_id=conv.id,
            session=session,
            body=SupportMessageCreate(
                content=body.initial_message.strip(),
                guest_token=guest_token,
            ),
            current_user=current_user,
        )

    session.refresh(conv)
    return _serialize_conversation(
        session, conv, include_messages=True, expose_guest_token=True
    )


@router.get("/support-chat/conversations/my", response_model=SupportConversationsPublic)
def list_my_conversations(
    session: SessionDep,
    current_user: CurrentUser,
) -> SupportConversationsPublic:
    rows = list(
        session.exec(
            select(SupportConversation)
            .where(SupportConversation.user_id == current_user.id)
            .order_by(SupportConversation.last_message_at.desc())  # type: ignore[attr-defined]
            .limit(20)
        ).all()
    )
    items = [_serialize_conversation(session, c, include_messages=False) for c in rows]
    return SupportConversationsPublic(data=items, count=len(items))


@router.get(
    "/support-chat/conversations/{conversation_id}",
    response_model=SupportConversationPublic,
)
def get_conversation_detail(
    conversation_id: uuid.UUID,
    session: SessionDep,
    current_user: OptionalUser,
    guest_token: str | None = Query(default=None),
) -> SupportConversationPublic:
    conv = session.get(SupportConversation, conversation_id)
    if not conv:
        raise HTTPException(status_code=404, detail="Không tìm thấy cuộc hội thoại.")
    _assert_conversation_access(conv, current_user, guest_token, session)
    return _serialize_conversation(session, conv, include_messages=True)


@router.post(
    "/support-chat/conversations/{conversation_id}/messages",
    response_model=SendMessageResponse,
)
async def send_customer_message(
    conversation_id: uuid.UUID,
    session: SessionDep,
    body: SupportMessageCreate,
    current_user: OptionalUser,
) -> SendMessageResponse:
    conv = session.get(SupportConversation, conversation_id)
    if not conv:
        raise HTTPException(status_code=404, detail="Không tìm thấy cuộc hội thoại.")
    _assert_conversation_access(conv, current_user, body.guest_token, session)

    sender_name = (
        (current_user.full_name or current_user.email)
        if current_user
        else (conv.guest_name or "Khách hàng")
    )
    user_msg = SupportMessage(
        conversation_id=conv.id,
        sender_role=ChatSenderRole.CUSTOMER,
        sender_id=current_user.id if current_user else None,
        sender_name=sender_name,
        content=body.content.strip(),
        image_url=body.image_url,
        is_read=False,
    )
    session.add(user_msg)
    conv.last_message_preview = user_msg.content[:200]
    conv.last_message_at = _utcnow()
    if conv.status in (ConversationStatus.WAITING_CUSTOMER, ConversationStatus.RESOLVED):
        conv.status = ConversationStatus.IN_PROGRESS
    if conv.mode == ConversationMode.STAFF:
        conv.unread_by_staff += 1
    session.add(conv)
    session.commit()
    session.refresh(user_msg)

    msg_pub = SupportMessagePublic.model_validate(user_msg)
    await _broadcast_conversation_event(
        conv.id,
        {"type": "new_message", "conversation_id": str(conv.id), "message": msg_pub.model_dump(mode="json")},
    )

    ai_reply_pub: SupportMessagePublic | None = None
    ai_is_demo, _ = get_ai_provider_info()
    suggest_handoff = False

    if conv.mode == ConversationMode.AI:
        history = list(
            session.exec(
                select(SupportMessage)
                .where(
                    SupportMessage.conversation_id == conv.id,
                    SupportMessage.id != user_msg.id,
                )
                .order_by(SupportMessage.created_at.asc())  # type: ignore[attr-defined]
            ).all()
        )
        ai_result = generate_ai_support_reply(
            session=session,
            user_message=user_msg.content,
            history=history,
            current_user=current_user,
            linked_order_id=conv.order_id,
        )
        ai_is_demo = ai_result.is_demo_mode
        suggest_handoff = ai_result.suggest_handoff
        ai_msg = SupportMessage(
            conversation_id=conv.id,
            sender_role=ChatSenderRole.AI,
            sender_name="Trợ lý AI UnoPizza",
            content=ai_result.reply,
            is_read=True,
        )
        session.add(ai_msg)
        conv.last_message_preview = ai_msg.content[:200]
        conv.last_message_at = _utcnow()
        session.add(conv)
        session.commit()
        session.refresh(ai_msg)
        ai_reply_pub = SupportMessagePublic.model_validate(ai_msg)
        await _broadcast_conversation_event(
            conv.id,
            {
                "type": "new_message",
                "conversation_id": str(conv.id),
                "message": ai_reply_pub.model_dump(mode="json"),
            },
        )

    return SendMessageResponse(
        message=msg_pub,
        ai_reply=ai_reply_pub,
        ai_is_demo_mode=ai_is_demo,
        suggest_handoff=suggest_handoff,
        staff_online=_online_staff_count() > 0,
    )


@router.post(
    "/support-chat/conversations/{conversation_id}/handoff",
    response_model=SupportConversationPublic,
)
async def handoff_to_staff(
    conversation_id: uuid.UUID,
    session: SessionDep,
    current_user: OptionalUser,
    guest_token: str | None = Query(default=None),
    guest_name: str | None = Query(default=None),
    guest_phone: str | None = Query(default=None),
) -> SupportConversationPublic:
    conv = session.get(SupportConversation, conversation_id)
    if not conv:
        raise HTTPException(status_code=404, detail="Không tìm thấy cuộc hội thoại.")
    _assert_conversation_access(conv, current_user, guest_token, session)

    if current_user is None:
        if guest_name and guest_name.strip():
            conv.guest_name = guest_name.strip()
        if guest_phone and guest_phone.strip():
            conv.guest_phone = guest_phone.strip()
        if not (conv.guest_name and conv.guest_name.strip()) or not (
            conv.guest_phone and len(conv.guest_phone.strip()) >= 8
        ):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="Vui lòng nhập Họ tên và Số điện thoại (tối thiểu 8 số) trước khi kết nối nhân viên hỗ trợ.",
            )

    conv.mode = ConversationMode.STAFF
    if conv.status == ConversationStatus.CLOSED:
        conv.status = ConversationStatus.NEW
    conv.unread_by_staff += 1

    online_count = _online_staff_count()
    notice = (
        "Cuộc trò chuyện (kèm toàn bộ lịch sử trao đổi trước đó) đã được chuyển sang **Nhân viên hỗ trợ UnoPizza**. "
        + (
            "Nhân viên đang trực tuyến và sẽ phản hồi bạn ngay!"
            if online_count > 0
            else "Hiện nhân viên đang ngoại tuyến. Yêu cầu của bạn đã được lưu lại trên hệ thống và sẽ được phản hồi sớm nhất."
        )
    )
    sys_msg = SupportMessage(
        conversation_id=conv.id,
        sender_role=ChatSenderRole.SYSTEM,
        sender_name="Hệ thống UnoPizza",
        content=notice,
        is_read=True,
    )
    session.add(sys_msg)
    conv.last_message_preview = notice[:200]
    conv.last_message_at = _utcnow()
    session.add(conv)
    session.commit()
    session.refresh(sys_msg)

    await _broadcast_conversation_event(
        conv.id,
        {
            "type": "handoff",
            "conversation_id": str(conv.id),
            "message": SupportMessagePublic.model_validate(sys_msg).model_dump(mode="json"),
        },
    )
    return _serialize_conversation(session, conv, include_messages=True)


@router.post("/support-chat/conversations/{conversation_id}/read")
def mark_conversation_read(
    conversation_id: uuid.UUID,
    session: SessionDep,
    current_user: OptionalUser,
    guest_token: str | None = Query(default=None),
) -> dict[str, bool]:
    conv = session.get(SupportConversation, conversation_id)
    if not conv:
        raise HTTPException(status_code=404, detail="Không tìm thấy cuộc hội thoại.")
    _assert_conversation_access(conv, current_user, guest_token, session)

    if _is_staff(current_user):
        conv.unread_by_staff = 0
        msgs = session.exec(
            select(SupportMessage).where(
                SupportMessage.conversation_id == conv.id,
                SupportMessage.sender_role == ChatSenderRole.CUSTOMER,
                SupportMessage.is_read == False,  # noqa: E712
            )
        ).all()
    else:
        conv.unread_by_customer = 0
        msgs = session.exec(
            select(SupportMessage).where(
                SupportMessage.conversation_id == conv.id,
                SupportMessage.sender_role != ChatSenderRole.CUSTOMER,
                SupportMessage.is_read == False,  # noqa: E712
            )
        ).all()

    for m in msgs:
        m.is_read = True
        session.add(m)
    session.add(conv)
    session.commit()
    return {"ok": True}


# ===========================================================================
# 4. ADMIN / STAFF SUPPORT CENTER (Strict RBAC — Blocked for Customers)
# ===========================================================================


@router.get(
    "/support-chat/admin/conversations",
    response_model=SupportConversationsPublic,
)
def admin_list_conversations(
    session: SessionDep,
    current_user: Annotated[User, Depends(require_roles(*STAFF_ROLES))],
    status_filter: ConversationStatus | None = Query(default=None, alias="status"),
    mode_filter: ConversationMode | None = Query(default=None, alias="mode"),
) -> SupportConversationsPublic:
    scoped_store_id = resolve_scoped_store_id(current_user)
    _STAFF_HEARTBEATS[current_user.id] = time.time()
    stmt = select(SupportConversation).order_by(
        SupportConversation.last_message_at.desc()  # type: ignore[attr-defined]
    )
    if status_filter is not None:
        stmt = stmt.where(SupportConversation.status == status_filter)
    if mode_filter is not None:
        stmt = stmt.where(SupportConversation.mode == mode_filter)

    rows = list(session.exec(stmt.limit(100)).all())
    if scoped_store_id is not None:
        order_ids = [c.order_id for c in rows if c.order_id is not None]
        order_store_map = (
            {
                o.id: o.store_id
                for o in session.exec(
                    select(Order).where(Order.id.in_(order_ids))  # type: ignore[attr-defined]
                ).all()
            }
            if order_ids
            else {}
        )
        rows = [
            c
            for c in rows
            if c.order_id is None or order_store_map.get(c.order_id) == scoped_store_id
        ]
    items = [_serialize_conversation(session, c, include_messages=False) for c in rows]
    total_unread = sum(c.unread_by_staff for c in rows)
    return SupportConversationsPublic(
        data=items,
        count=len(items),
        total_unread_staff=total_unread,
    )


@router.post(
    "/support-chat/admin/conversations/{conversation_id}/reply",
    response_model=SupportMessagePublic,
)
async def admin_reply_conversation(
    conversation_id: uuid.UUID,
    session: SessionDep,
    body: SupportMessageCreate,
    current_user: Annotated[User, Depends(require_roles(*STAFF_ROLES))],
) -> SupportMessagePublic:
    scoped_store_id = resolve_scoped_store_id(current_user)
    _STAFF_HEARTBEATS[current_user.id] = time.time()
    conv = session.get(SupportConversation, conversation_id)
    if not conv:
        raise HTTPException(status_code=404, detail="Không tìm thấy cuộc hội thoại.")
    if scoped_store_id is not None and conv.order_id is not None:
        linked_order = session.get(Order, conv.order_id)
        if linked_order is not None and linked_order.store_id != scoped_store_id:
            raise HTTPException(
                status_code=403,
                detail="Bạn chỉ được phản hồi hội thoại gắn với đơn hàng thuộc chi nhánh mình phụ trách.",
            )

    conv.mode = ConversationMode.STAFF
    if conv.assigned_staff_id is None:
        conv.assigned_staff_id = current_user.id
    if conv.status == ConversationStatus.NEW:
        conv.status = ConversationStatus.IN_PROGRESS

    staff_msg = SupportMessage(
        conversation_id=conv.id,
        sender_role=ChatSenderRole.STAFF,
        sender_id=current_user.id,
        sender_name=current_user.full_name or current_user.email,
        content=body.content.strip(),
        image_url=body.image_url,
        is_read=False,
    )
    session.add(staff_msg)
    conv.unread_by_customer += 1
    conv.unread_by_staff = 0
    conv.last_message_preview = staff_msg.content[:200]
    conv.last_message_at = _utcnow()
    session.add(conv)
    session.commit()
    session.refresh(staff_msg)

    msg_pub = SupportMessagePublic.model_validate(staff_msg)
    await _broadcast_conversation_event(
        conv.id,
        {
            "type": "new_message",
            "conversation_id": str(conv.id),
            "message": msg_pub.model_dump(mode="json"),
        },
    )
    return msg_pub


@router.patch(
    "/support-chat/admin/conversations/{conversation_id}",
    response_model=SupportConversationPublic,
)
def admin_update_conversation(
    conversation_id: uuid.UUID,
    session: SessionDep,
    body: SupportConversationUpdate,
    current_user: Annotated[User, Depends(require_roles(*STAFF_ROLES))],
) -> SupportConversationPublic:
    scoped_store_id = resolve_scoped_store_id(current_user)
    _STAFF_HEARTBEATS[current_user.id] = time.time()
    conv = session.get(SupportConversation, conversation_id)
    if not conv:
        raise HTTPException(status_code=404, detail="Không tìm thấy cuộc hội thoại.")
    if scoped_store_id is not None and conv.order_id is not None:
        linked_order = session.get(Order, conv.order_id)
        if linked_order is not None and linked_order.store_id != scoped_store_id:
            raise HTTPException(
                status_code=403,
                detail="Bạn chỉ được cập nhật hội thoại thuộc chi nhánh mình phụ trách.",
            )

    if body.status is not None:
        conv.status = body.status
    if body.assigned_staff_id is not None:
        conv.assigned_staff_id = body.assigned_staff_id
    if body.order_id is not None:
        order = session.get(Order, body.order_id)
        if not order:
            raise HTTPException(status_code=404, detail="Không tìm thấy đơn hàng để gắn.")
        if scoped_store_id is not None and order.store_id != scoped_store_id:
            raise HTTPException(
                status_code=403,
                detail="Không thể gắn đơn hàng của chi nhánh khác vào hội thoại này.",
            )
        conv.order_id = order.id

    session.add(conv)
    session.commit()
    session.refresh(conv)
    return _serialize_conversation(session, conv, include_messages=True)


# ===========================================================================
# 5. REAL-TIME WEBSOCKET ENDPOINT
# ===========================================================================


def _resolve_ws_user(session: Session, token: str | None) -> User | None:
    if not token:
        return None
    try:
        payload = jwt.decode(
            token, settings.SECRET_KEY, algorithms=[security.ALGORITHM]
        )
        token_data = TokenPayload(**payload)
    except (InvalidTokenError, ValidationError):
        return None
    if token_data.purpose != "access" or not token_data.sub:
        return None
    try:
        uid = uuid.UUID(token_data.sub)
    except ValueError:
        return None
    user = session.get(User, uid)
    if not user or not user.is_active:
        return None
    if token_data.tv is None or token_data.tv != user.token_version:
        return None
    if token_data.jti:
        revoked = session.exec(
            select(RevokedToken).where(RevokedToken.jti == token_data.jti)
        ).first()
        if revoked is not None:
            return None
    return user


@router.websocket("/support-chat/ws/admin")
async def support_chat_admin_websocket(
    websocket: WebSocket,
    token: str | None = Query(default=None),
) -> None:
    authorized = False
    scoped_store_id: uuid.UUID | None = None
    staff_user_id: uuid.UUID | None = None
    with Session(engine) as session:
        user = _resolve_ws_user(session, token)
        if _is_staff(user) and user is not None:
            if user.is_superuser or user.role == UserRole.ADMIN:
                authorized = True
                scoped_store_id = None
                staff_user_id = user.id
            elif user.managed_store_id is not None:
                authorized = True
                scoped_store_id = user.managed_store_id
                staff_user_id = user.id

    if not authorized or staff_user_id is None:
        await websocket.close(code=4403)
        return

    await websocket.accept()
    _ADMIN_SOCKETS[websocket] = scoped_store_id
    _STAFF_HEARTBEATS[staff_user_id] = time.time()
    try:
        while True:
            data = await websocket.receive_text()
            _STAFF_HEARTBEATS[staff_user_id] = time.time()
            if data == "ping":
                await websocket.send_text("pong")
    except WebSocketDisconnect:
        pass
    finally:
        _ADMIN_SOCKETS.pop(websocket, None)


@router.websocket("/support-chat/ws/{conversation_id}")
async def support_chat_websocket(
    websocket: WebSocket,
    conversation_id: uuid.UUID,
    token: str | None = Query(default=None),
    guest_token: str | None = Query(default=None),
) -> None:
    authorized = False
    with Session(engine) as session:
        conv = session.get(SupportConversation, conversation_id)
        if conv is not None:
            user = _resolve_ws_user(session, token)
            if _is_staff(user) and user is not None:
                if user.is_superuser or user.role == UserRole.ADMIN:
                    authorized = True
                elif user.managed_store_id is not None:
                    if conv.order_id is None:
                        authorized = True
                    else:
                        linked = session.get(Order, conv.order_id)
                        authorized = (
                            linked is None
                            or linked.store_id == user.managed_store_id
                        )
            elif user is not None and conv.user_id == user.id:
                authorized = True
            elif (
                guest_token
                and conv.guest_token
                and secrets.compare_digest(conv.guest_token, guest_token)
            ):
                authorized = True

    if not authorized:
        await websocket.close(code=4403)
        return

    await websocket.accept()
    _CONV_SOCKETS[conversation_id].add(websocket)
    try:
        while True:
            # Keep connection alive (clients may send "ping")
            data = await websocket.receive_text()
            if data == "ping":
                await websocket.send_text("pong")
    except WebSocketDisconnect:
        pass
    finally:
        _CONV_SOCKETS[conversation_id].discard(websocket)
