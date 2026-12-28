"""Table Reservation, Birthday Party & Event Booking APIs (guest + member + admin)."""

from __future__ import annotations

import secrets
import uuid
from datetime import datetime
from typing import Annotated, Any

import jwt
from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.security import OAuth2PasswordBearer
from jwt.exceptions import InvalidTokenError
from pydantic import ValidationError
from sqlmodel import col, select

from app.api.deps import (
    CurrentUser,
    SessionDep,
    require_roles,
    resolve_scoped_store_id,
)
from app.core import security
from app.core.config import settings
from app.models.booking import (
    PartyPackagePublic,
    TableBooking,
    TableBookingCancelGuest,
    TableBookingCreate,
    TableBookingsPublic,
    TableBookingUpdateAdmin,
)
from app.models.enterprise import Notification
from app.models.store import Store
from app.models.user import TokenPayload, User, UserRole, get_datetime_utc

router = APIRouter(tags=["bookings"])

_optional_oauth2 = OAuth2PasswordBearer(
    tokenUrl=f"{settings.API_V1_STR}/login/access-token",
    auto_error=False,
)


def _get_optional_current_user(
    session: SessionDep,
    token: Annotated[str | None, Depends(_optional_oauth2)] = None,
) -> User | None:
    if not token:
        return None
    try:
        payload = jwt.decode(
            token, settings.SECRET_KEY, algorithms=[security.ALGORITHM]
        )
        token_data = TokenPayload(**payload)
    except (InvalidTokenError, ValidationError):
        return None
    if not token_data.sub:
        return None
    try:
        user_id = uuid.UUID(token_data.sub)
    except ValueError:
        return None
    user = session.get(User, user_id)
    if not user or not user.is_active:
        return None
    return user


OptionalCurrentUser = Annotated[User | None, Depends(_get_optional_current_user)]

PARTY_PACKAGES: list[PartyPackagePublic] = [
    PartyPackagePublic(
        code="BIRTHDAY_COZY",
        name="Gói Sinh Nhật Ấm Cúng",
        booking_type="BIRTHDAY",
        tagline="Trọn gói bàn tiệc & trang trí cơ bản cho nhóm bạn hoặc gia đình nhỏ",
        price_vnd=1_290_000,
        min_guests=4,
        max_guests=8,
        badge="Phổ biến nhất",
        includes=[
            "3 Pizza Size M tự chọn vị + 1 Mì Ý sốt bò bằm",
            "1 Đĩa cánh gà nướng BBQ & khoai tây chiên",
            "1 Tháp nước ngọt / trà đào chanh sả",
            "Trang trí bóng bay Happy Birthday + nến & bảng tên chúc mừng",
        ],
        default_decor="Bóng bay Happy Birthday tone đỏ - vàng + bảng tên chúc mừng + nến sinh nhật",
    ),
    PartyPackagePublic(
        code="BIRTHDAY_VIP",
        name="Gói Sinh Nhật Đại Tiệc VIP",
        booking_type="BIRTHDAY",
        tagline="Khu vực tiệc riêng tư, backdrop chụp ảnh & thực đơn đa dạng",
        price_vnd=2_890_000,
        min_guests=10,
        max_guests=20,
        badge="Tặng bánh kem Mini",
        includes=[
            "6 Pizza Size L tự chọn + 3 Mì Ý & 2 Salad Caesar",
            "2 Mẹt khai vị tổng hợp (cánh gà, mực vòng, bánh mì bơ tỏi)",
            "Nước ngọt & trà trái cây không giới hạn trong 2 giờ",
            "Tặng bánh kem sinh nhật + Backdrop riêng + hỗ trợ loa Bluetooth",
        ],
        default_decor="Backdrop sinh nhật riêng + bóng bay jumbo + nến pháo sáng + khu vực bàn VIP",
    ),
    PartyPackagePublic(
        code="KIDS_PIZZA_CHEF",
        name="Tiệc Thiếu Nhi — Bé Làm Đầu Bếp Pizza",
        booking_type="KIDS_PARTY",
        tagline="Hoạt động tự tay nhào bột, rắc phô mai và nướng pizza cùng đầu bếp UnoPizza",
        price_vnd=1_990_000,
        min_guests=6,
        max_guests=15,
        badge="Trải nghiệm độc quyền",
        includes=[
            "Mỗi bé 1 bộ tạp dề & mũ đầu bếp + tự tay làm 1 Pizza Size S",
            "2 Pizza Size L & 2 Mì Ý kem phô mai cho phụ huynh",
            "Khoai tây lắc phô mai + nước cam / sữa dâu cho các bé",
            "Trang trí góc tiệc thiếu nhi vui nhộn + giấy chứng nhận Đầu bếp nhí",
        ],
        default_decor="Bóng bay màu sắc thiếu nhi + mũ & tạp dề đầu bếp nhí + bảng chúc mừng",
    ),
    PartyPackagePublic(
        code="FAMILY_FEAST",
        name="Tiệc Gia Đình & Kỷ Niệm",
        booking_type="FAMILY_PARTY",
        tagline="Không gian ấm áp cho buổi họp mặt cuối tuần, kỷ niệm ngày cưới",
        price_vnd=1_790_000,
        min_guests=6,
        max_guests=12,
        badge="Tiết kiệm 18%",
        includes=[
            "4 Pizza Size L (tùy chọn đế phô mai/xúc xích) + 2 Mì Ý",
            "2 Salad dầu giấm Ý + 1 phần sườn nướng BBQ",
            "Tráng miệng Panna Cotta & nước ép / nước ngọt cho cả bàn",
            "Setup hoa tươi nhẹ & nến bàn ăn ấm cúng",
        ],
        default_decor="Bàn dài gia đình + hoa tươi trang trí bàn + nến ấm áp",
    ),
    PartyPackagePublic(
        code="CORPORATE_PARTY",
        name="Tiệc Công Ty / Team Building / Liên Hoan",
        booking_type="CORPORATE",
        tagline="Đặt tiệc phòng riêng hoặc khu vực lớn, xuất hóa đơn VAT đầy đủ",
        price_vnd=4_500_000,
        min_guests=15,
        max_guests=50,
        badge="Hỗ trợ VAT",
        includes=[
            "10 Pizza Size L đa dạng vị + 5 Mì Ý + 4 Salad tổng hợp",
            "4 Mẹt món ăn kèm nóng giòn (cánh gà, khoai tây, bánh mì bơ tỏi)",
            "Nước uống trọn gói + nước suối / trà trái cây",
            "Hỗ trợ khu vực riêng, micro/màn chiếu (tùy chi nhánh) & xuất hóa đơn VAT",
        ],
        default_decor="Setup bàn dài liên hoan + banner tên công ty + hỗ trợ âm thanh cơ bản",
    ),
]

PACKAGE_BY_CODE = {pkg.code: pkg for pkg in PARTY_PACKAGES}


def _normalize_phone(raw: str) -> str:
    return "".join(ch for ch in raw.strip() if ch.isdigit() or ch == "+")


def _generate_booking_code(booking_date: str) -> str:
    compact_date = booking_date.replace("-", "")[:8]
    if len(compact_date) != 8 or not compact_date.isdigit():
        compact_date = datetime.now().strftime("%Y%m%d")
    suffix = secrets.token_hex(2).upper()
    return f"UNO-BK-{compact_date}-{suffix}"


@router.get("/bookings/packages", response_model=list[PartyPackagePublic])
def list_party_packages() -> list[PartyPackagePublic]:
    """Return curated UnoPizza party, birthday, family & corporate packages."""
    return PARTY_PACKAGES


@router.post(
    "/bookings",
    response_model=TableBooking,
    status_code=status.HTTP_201_CREATED,
)
def create_table_booking(
    body: TableBookingCreate,
    session: SessionDep,
    current_user: OptionalCurrentUser = None,
) -> Any:
    """Create a table reservation or birthday/party booking (no login required)."""
    clean_phone = _normalize_phone(body.guest_phone)
    if len(clean_phone) < 8:
        raise HTTPException(
            status_code=422,
            detail="Vui lòng nhập số điện thoại liên hệ hợp lệ (tối thiểu 8 chữ số).",
        )

    store_id = body.store_id
    branch_name = body.branch_name.strip()
    if store_id is not None:
        store = session.get(Store, store_id)
        if store:
            branch_name = store.name
    else:
        matched_store = session.exec(
            select(Store).where(Store.name == branch_name)
        ).first()
        if matched_store:
            store_id = matched_store.id

    pkg_code = body.package_code.strip().upper() if body.package_code else None
    estimated_budget = 0
    if pkg_code and pkg_code != "NONE":
        pkg = PACKAGE_BY_CODE.get(pkg_code)
        if not pkg:
            raise HTTPException(
                status_code=422, detail="Gói tiệc được chọn không hợp lệ."
            )
        estimated_budget = pkg.price_vnd
    else:
        pkg_code = None

    booking_code = _generate_booking_code(body.booking_date)
    while session.exec(
        select(TableBooking).where(TableBooking.booking_code == booking_code)
    ).first():
        booking_code = _generate_booking_code(body.booking_date)

    booking = TableBooking(
        booking_code=booking_code,
        user_id=current_user.id if current_user is not None else None,
        store_id=store_id,
        branch_name=branch_name,
        booking_type=body.booking_type,
        package_code=pkg_code,
        guest_name=body.guest_name.strip(),
        guest_phone=clean_phone,
        guest_email=body.guest_email.strip() if body.guest_email else None,
        guest_count=body.guest_count,
        booking_date=body.booking_date.strip(),
        booking_time=body.booking_time.strip(),
        seating_area=body.seating_area,
        decor_request=body.decor_request.strip() if body.decor_request else None,
        special_notes=body.special_notes.strip() if body.special_notes else None,
        estimated_budget=estimated_budget,
        status="PENDING",
    )
    session.add(booking)

    if current_user is not None:
        session.add(
            Notification(
                user_id=current_user.id,
                title=f"Đã nhận yêu cầu đặt bàn {booking.booking_code}",
                message=(
                    f"UnoPizza đã ghi nhận lịch hẹn cho {booking.guest_count} khách lúc "
                    f"{booking.booking_time} ngày {booking.booking_date} tại {booking.branch_name}."
                ),
                notif_type="BOOKING",
                link_url="/booking",
            )
        )

    session.commit()
    session.refresh(booking)
    return booking


@router.get("/bookings/lookup", response_model=TableBookingsPublic)
def lookup_bookings_by_guest(
    session: SessionDep,
    phone: str | None = Query(default=None, max_length=32),
    code: str | None = Query(default=None, max_length=40),
) -> Any:
    """Allow guests without login to look up their bookings by phone or booking code."""
    clean_phone = _normalize_phone(phone) if phone else ""
    clean_code = code.strip().upper() if code else ""

    if len(clean_phone) < 8 and len(clean_code) < 6:
        raise HTTPException(
            status_code=422,
            detail="Vui lòng nhập số điện thoại (tối thiểu 8 số) hoặc mã đặt bàn.",
        )

    stmt = select(TableBooking)
    if clean_code:
        stmt = stmt.where(TableBooking.booking_code == clean_code)
    if len(clean_phone) >= 8:
        stmt = stmt.where(TableBooking.guest_phone == clean_phone)

    items = list(
        session.exec(stmt.order_by(col(TableBooking.created_at).desc()).limit(20)).all()
    )
    return TableBookingsPublic(data=items, count=len(items))


@router.get("/bookings/me", response_model=TableBookingsPublic)
def list_my_bookings(session: SessionDep, current_user: CurrentUser) -> Any:
    items = list(
        session.exec(
            select(TableBooking)
            .where(TableBooking.user_id == current_user.id)
            .order_by(col(TableBooking.created_at).desc())
            .limit(30)
        ).all()
    )
    return TableBookingsPublic(data=items, count=len(items))


@router.patch("/bookings/{booking_id}/cancel", response_model=TableBooking)
def cancel_booking(
    booking_id: uuid.UUID,
    session: SessionDep,
    body: TableBookingCancelGuest | None = None,
    current_user: OptionalCurrentUser = None,
) -> Any:
    """Allow booking owner (logged-in user or guest with matching phone) to cancel."""
    booking = session.get(TableBooking, booking_id)
    if not booking:
        raise HTTPException(status_code=404, detail="Không tìm thấy lịch đặt bàn.")

    is_owner = current_user is not None and booking.user_id == current_user.id
    is_ops = current_user is not None and (
        current_user.is_superuser
        or current_user.role
        in {UserRole.ADMIN, UserRole.STAFF, UserRole.STORE_MANAGER}
    )
    provided_phone = (
        _normalize_phone(body.guest_phone) if body and body.guest_phone else ""
    )
    phone_matches = bool(provided_phone and provided_phone == booking.guest_phone)

    if not (is_owner or is_ops or phone_matches):
        raise HTTPException(
            status_code=403,
            detail="Vui lòng xác thực số điện thoại đặt bàn để hủy lịch.",
        )

    if booking.status in {"COMPLETED", "CANCELLED"}:
        raise HTTPException(
            status_code=400,
            detail="Lịch đặt bàn này đã hoàn tất hoặc đã hủy trước đó.",
        )

    booking.status = "CANCELLED"
    booking.updated_at = get_datetime_utc()
    session.add(booking)
    session.commit()
    session.refresh(booking)
    return booking


@router.get(
    "/admin/bookings",
    response_model=TableBookingsPublic,
    dependencies=[
        Depends(require_roles(UserRole.ADMIN, UserRole.STAFF, UserRole.STORE_MANAGER))
    ],
)
def admin_list_bookings(
    session: SessionDep,
    current_user: CurrentUser,
    status_filter: str | None = Query(default=None, alias="status"),
    booking_type: str | None = Query(default=None),
) -> Any:
    scoped_store_id = resolve_scoped_store_id(current_user)
    stmt = select(TableBooking)
    if scoped_store_id is not None:
        stmt = stmt.where(TableBooking.store_id == scoped_store_id)
    if status_filter and status_filter != "ALL":
        stmt = stmt.where(TableBooking.status == status_filter.upper())
    if booking_type and booking_type != "ALL":
        stmt = stmt.where(TableBooking.booking_type == booking_type.upper())
    items = list(
        session.exec(stmt.order_by(col(TableBooking.created_at).desc()).limit(100)).all()
    )
    return TableBookingsPublic(data=items, count=len(items))


@router.patch(
    "/admin/bookings/{booking_id}",
    response_model=TableBooking,
    dependencies=[
        Depends(require_roles(UserRole.ADMIN, UserRole.STAFF, UserRole.STORE_MANAGER))
    ],
)
def admin_update_booking(
    booking_id: uuid.UUID,
    body: TableBookingUpdateAdmin,
    session: SessionDep,
    current_user: CurrentUser,
) -> Any:
    scoped_store_id = resolve_scoped_store_id(current_user)
    booking = session.get(TableBooking, booking_id)
    if not booking:
        raise HTTPException(status_code=404, detail="Không tìm thấy lịch đặt bàn.")
    if scoped_store_id is not None and booking.store_id != scoped_store_id:
        raise HTTPException(
            status_code=403,
            detail="STORE_MANAGER chỉ được xử lý lịch đặt bàn thuộc chi nhánh mình quản lý.",
        )

    booking.status = body.status
    if body.staff_note is not None:
        booking.staff_note = body.staff_note.strip()[:500]
    booking.handled_by_id = current_user.id
    booking.updated_at = get_datetime_utc()
    session.add(booking)

    if booking.user_id is not None:
        session.add(
            Notification(
                user_id=booking.user_id,
                title=f"Cập nhật lịch đặt bàn {booking.booking_code} ({booking.status})",
                message=(
                    booking.staff_note
                    or f"Trạng thái đặt bàn tại {booking.branch_name} đã chuyển sang {booking.status}."
                ),
                notif_type="BOOKING",
                link_url="/booking",
            )
        )

    session.commit()
    session.refresh(booking)
    return booking
