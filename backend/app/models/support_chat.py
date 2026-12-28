import uuid
from datetime import UTC, datetime
from enum import StrEnum

from sqlalchemy import DateTime, Text
from sqlmodel import Field, SQLModel


def _utcnow() -> datetime:
    return datetime.now(UTC)


class ConversationMode(StrEnum):
    AI = "AI"
    STAFF = "STAFF"


class ConversationStatus(StrEnum):
    NEW = "NEW"
    IN_PROGRESS = "IN_PROGRESS"
    WAITING_CUSTOMER = "WAITING_CUSTOMER"
    RESOLVED = "RESOLVED"
    CLOSED = "CLOSED"


class ChatSenderRole(StrEnum):
    CUSTOMER = "CUSTOMER"
    AI = "AI"
    STAFF = "STAFF"
    SYSTEM = "SYSTEM"


# ---------------------------------------------------------------------------
# Hero Brand Video Config (Homepage Hero Showcase managed in Admin)
# ---------------------------------------------------------------------------


class HeroVideoConfig(SQLModel, table=True):
    __tablename__ = "hero_video_configs"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    title: str = Field(
        max_length=180,
        default="Pizza Thủ Công Nướng Lò Củi 400°C",
    )
    subtitle: str = Field(
        max_length=400,
        default=(
            "Bột tươi ủ lạnh 48 giờ, phô mai Mozzarella kéo sợi cùng công nghệ "
            "tùy chỉnh Pizza 3D trực tiếp trước khi nướng."
        ),
    )
    video_url: str | None = Field(default=None, max_length=500)
    poster_url: str = Field(
        default="https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=1600&q=85",
        max_length=500,
    )
    cta_primary_label: str = Field(default="Đặt hàng ngay", max_length=60)
    cta_primary_url: str = Field(default="/menu", max_length=255)
    cta_secondary_label: str = Field(default="Khám phá thực đơn", max_length=60)
    cta_secondary_url: str = Field(default="/promotions", max_length=255)
    is_active: bool = Field(default=True)
    starts_at: datetime | None = Field(
        default=None, sa_type=DateTime(timezone=True)
    )
    ends_at: datetime | None = Field(
        default=None, sa_type=DateTime(timezone=True)
    )
    updated_at: datetime = Field(
        default_factory=_utcnow, sa_type=DateTime(timezone=True)
    )
    updated_by_id: uuid.UUID | None = Field(
        default=None, foreign_key="user.id", ondelete="SET NULL"
    )


class HeroVideoConfigPublic(SQLModel):
    id: uuid.UUID
    title: str
    subtitle: str
    video_url: str | None = None
    poster_url: str
    cta_primary_label: str
    cta_primary_url: str
    cta_secondary_label: str
    cta_secondary_url: str
    is_active: bool
    starts_at: datetime | None = None
    ends_at: datetime | None = None
    updated_at: datetime


class HeroVideoConfigUpdate(SQLModel):
    title: str | None = Field(default=None, max_length=180)
    subtitle: str | None = Field(default=None, max_length=400)
    video_url: str | None = Field(default=None, max_length=500)
    poster_url: str | None = Field(default=None, max_length=500)
    cta_primary_label: str | None = Field(default=None, max_length=60)
    cta_primary_url: str | None = Field(default=None, max_length=255)
    cta_secondary_label: str | None = Field(default=None, max_length=60)
    cta_secondary_url: str | None = Field(default=None, max_length=255)
    is_active: bool | None = None
    starts_at: datetime | None = None
    ends_at: datetime | None = None


# ---------------------------------------------------------------------------
# Smart Support Chat (AI Assistant + Live Admin/Staff Chat)
# ---------------------------------------------------------------------------


class SupportConversation(SQLModel, table=True):
    __tablename__ = "support_conversations"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    user_id: uuid.UUID | None = Field(
        default=None, foreign_key="user.id", ondelete="SET NULL", index=True
    )
    guest_name: str | None = Field(default=None, max_length=120)
    guest_phone: str | None = Field(default=None, max_length=30)
    guest_email: str | None = Field(default=None, max_length=255)
    guest_token: str | None = Field(default=None, max_length=64, index=True)
    order_id: uuid.UUID | None = Field(
        default=None, foreign_key="orders.id", ondelete="SET NULL", index=True
    )
    mode: ConversationMode = Field(default=ConversationMode.AI, index=True)
    status: ConversationStatus = Field(default=ConversationStatus.NEW, index=True)
    assigned_staff_id: uuid.UUID | None = Field(
        default=None, foreign_key="user.id", ondelete="SET NULL", index=True
    )
    unread_by_customer: int = Field(default=0)
    unread_by_staff: int = Field(default=0)
    last_message_preview: str | None = Field(default=None, max_length=240)
    last_message_at: datetime = Field(
        default_factory=_utcnow, sa_type=DateTime(timezone=True), index=True
    )
    created_at: datetime = Field(
        default_factory=_utcnow, sa_type=DateTime(timezone=True)
    )


class SupportMessage(SQLModel, table=True):
    __tablename__ = "support_messages"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    conversation_id: uuid.UUID = Field(
        foreign_key="support_conversations.id", ondelete="CASCADE", index=True
    )
    sender_role: ChatSenderRole = Field(index=True)
    sender_id: uuid.UUID | None = Field(
        default=None, foreign_key="user.id", ondelete="SET NULL"
    )
    sender_name: str = Field(max_length=120)
    content: str = Field(sa_type=Text)
    image_url: str | None = Field(default=None, max_length=500)
    is_read: bool = Field(default=False)
    created_at: datetime = Field(
        default_factory=_utcnow, sa_type=DateTime(timezone=True), index=True
    )


class SupportMessagePublic(SQLModel):
    id: uuid.UUID
    conversation_id: uuid.UUID
    sender_role: ChatSenderRole
    sender_id: uuid.UUID | None = None
    sender_name: str
    content: str
    image_url: str | None = None
    is_read: bool
    created_at: datetime


class LinkedOrderSummary(SQLModel):
    id: uuid.UUID
    status: str
    total_amount: int
    delivery_mode: str
    recipient_name: str
    created_at: datetime
    item_summary: str
    store_names: list[str] = []


class SupportConversationPublic(SQLModel):
    id: uuid.UUID
    user_id: uuid.UUID | None = None
    customer_name: str
    customer_phone: str | None = None
    customer_email: str | None = None
    guest_token: str | None = None
    order_id: uuid.UUID | None = None
    order_summary: LinkedOrderSummary | None = None
    mode: ConversationMode
    status: ConversationStatus
    assigned_staff_id: uuid.UUID | None = None
    assigned_staff_name: str | None = None
    unread_by_customer: int
    unread_by_staff: int
    last_message_preview: str | None = None
    last_message_at: datetime
    created_at: datetime
    messages: list[SupportMessagePublic] = []


class SupportConversationsPublic(SQLModel):
    data: list[SupportConversationPublic]
    count: int
    total_unread_staff: int = 0


class SupportConversationCreate(SQLModel):
    mode: ConversationMode = ConversationMode.AI
    order_id: uuid.UUID | None = None
    guest_name: str | None = Field(default=None, max_length=120)
    guest_phone: str | None = Field(default=None, max_length=30)
    guest_email: str | None = Field(default=None, max_length=255)
    initial_message: str | None = Field(default=None, max_length=1500)


class SupportMessageCreate(SQLModel):
    content: str = Field(min_length=1, max_length=2000)
    image_url: str | None = Field(default=None, max_length=500)
    guest_token: str | None = Field(default=None, max_length=64)


class SupportConversationUpdate(SQLModel):
    status: ConversationStatus | None = None
    assigned_staff_id: uuid.UUID | None = None
    order_id: uuid.UUID | None = None


class SendMessageResponse(SQLModel):
    message: SupportMessagePublic
    ai_reply: SupportMessagePublic | None = None
    ai_is_demo_mode: bool = False
    suggest_handoff: bool = False
    staff_online: bool = False


class StaffPresencePublic(SQLModel):
    staff_online: bool
    online_count: int
    ai_is_demo_mode: bool
    ai_provider: str
