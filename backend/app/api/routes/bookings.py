"""Table Reservation, Birthday Party & Event Booking APIs (guest + member + admin)."""

from __future__ import annotations

import secrets
import uuid
from datetime import date, datetime, time, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
from sqlalchemy.exc import IntegrityError
from sqlmodel import col, select

from app.api.deps import (
    CurrentUser,
    OptionalCurrentUser,
    SessionDep,
    require_roles,
    resolve_scoped_store_id,
)
from app.models.booking import (
    BookingAvailabilityPublic,
    BookingSlotAvailability,
    PartyPackagePublic,
    TableBooking,
    TableBookingCancelGuest,
    TableBookingCreate,
    TableBookingsPublic,
    TableBookingUpdateAdmin,
)
from app.models.enterprise import Notification
from app.models.store import Store, StoreStatus
from app.models.user import UserRole, get_datetime_utc

VN_TZ = timezone(timedelta(hours=7))  # Asia/Ho_Chi_Minh (UTC+7, no DST)
ACTIVE_BOOKING_STATUSES = ("PENDING", "CONFIRMED", "ARRIVED")
STANDARD_TIME_SLOTS = [
    "10:30",
    "11:00",
    "11:30",
    "12:00",
    "12:30",
    "13:00",
    "14:00",
    "17:00",
    "17:30",
    "18:00",
    "18:30",
    "19:00",
    "19:30",
    "20:00",
    "20:30",
    "21:00",
    "21:30",
    "22:00",
]


def _now_vn() -> datetime:
    return datetime.now(VN_TZ)


def _effective_dining_hours(store: Store) -> tuple[time, time]:
    """Clamp 24h delivery test stores to realistic dining hours (09:00–22:30)."""
    open_t = store.open_time or time(9, 0)
    close_t = store.close_time or time(22, 30)
    if open_t < time(9, 0):
        open_t = time(9, 0)
    if close_t > time(22, 30):
        close_t = time(22, 30)
    return open_t, close_t


def _parse_date_time_vn(booking_date: str, booking_time: str) -> tuple[date, time, datetime]:
    try:
        d = date.fromisoformat(booking_date.strip())
    except ValueError:
        raise HTTPException(
            status_code=422,
            detail="Định dạng ngày đặt bàn không hợp lệ (cần YYYY-MM-DD).",
        )
    parts = booking_time.strip().split(":")
    if len(parts) < 2:
        raise HTTPException(
            status_code=422,
            detail="Định dạng giờ đặt bàn không hợp lệ (cần HH:MM).",
        )
    try:
        hh = int(parts[0])
        mm = int(parts[1])
        t = time(hh, mm)
    except ValueError:
        raise HTTPException(
            status_code=422,
            detail="Giờ đặt bàn không hợp lệ.",
        )
    dt_vn = datetime(d.year, d.month, d.day, t.hour, t.minute, tzinfo=VN_TZ)
    return d, t, dt_vn

router = APIRouter(tags=["bookings"])


def _time_str_to_minutes(t_str: str) -> int:
    parts = t_str.strip().split(":")
    return int(parts[0]) * 60 + int(parts[1])


def _overlapping_booked_guests(
    day_bookings: list[TableBooking],
    start_min: int,
    duration_min: int = 90,
) -> int:
    """Sum guest_count across all active bookings whose [start, start+duration) overlaps [start_min, start_min+duration_min)."""
    req_end = start_min + duration_min
    total = 0
    for b in day_bookings:
        try:
            b_start = _time_str_to_minutes(b.booking_time)
        except (ValueError, IndexError):
            continue
        b_dur = int(b.duration_minutes or 90)
        b_end = b_start + b_dur
        if b_start < req_end and b_end > start_min:
            total += int(b.guest_count)
    return total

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


@router.get("/bookings/availability", response_model=BookingAvailabilityPublic)
def get_booking_slot_availability(
    session: SessionDep,
    store_id: uuid.UUID = Query(...),
    booking_date: str = Query(..., min_length=8, max_length=16),
    guest_count: int = Query(default=2, ge=1, le=120),
) -> Any:
    """Return real-time per-slot availability in Vietnam timezone (Asia/Ho_Chi_Minh)."""
    store = session.get(Store, store_id)
    if not store or store.status != StoreStatus.APPROVED:
        raise HTTPException(status_code=404, detail="Không tìm thấy chi nhánh đang hoạt động.")

    try:
        target_date = date.fromisoformat(booking_date.strip())
    except ValueError:
        raise HTTPException(status_code=422, detail="Ngày không hợp lệ (YYYY-MM-DD).")

    now_vn = _now_vn()
    open_t, close_t = _effective_dining_hours(store)
    capacity = int(store.seating_capacity or 40)

    # Query all active bookings for this store & date so 90-minute overlaps are enforced
    day_bookings = list(
        session.exec(
            select(TableBooking).where(
                TableBooking.store_id == store.id,
                TableBooking.booking_date == target_date.isoformat(),
                col(TableBooking.status).in_(ACTIVE_BOOKING_STATUSES),
            )
        ).all()
    )

    slots: list[BookingSlotAvailability] = []
    for slot_str in STANDARD_TIME_SLOTS:
        hh, mm = (int(x) for x in slot_str.split(":"))
        slot_t = time(hh, mm)
        slot_dt = datetime(
            target_date.year, target_date.month, target_date.day, hh, mm, tzinfo=VN_TZ
        )
        is_past = slot_dt <= now_vn
        is_outside = not (open_t <= slot_t <= close_t)
        booked = _overlapping_booked_guests(day_bookings, hh * 60 + mm, 90)
        remaining = max(0, capacity - booked)
        is_avail = (not is_past) and (not is_outside) and (remaining >= guest_count)
        slots.append(
            BookingSlotAvailability(
                time=slot_str,
                is_past=is_past,
                is_outside_hours=is_outside,
                booked_guests=booked,
                seating_capacity=capacity,
                remaining_seats=remaining,
                is_available=is_avail,
            )
        )

    return BookingAvailabilityPublic(
        store_id=store.id,
        store_name=store.name,
        store_address=f"{store.address}, {store.district}",
        open_time=open_t.strftime("%H:%M"),
        close_time=close_t.strftime("%H:%M"),
        seating_capacity=capacity,
        booking_date=target_date.isoformat(),
        server_now_vn=now_vn.isoformat(),
        slots=slots,
    )


@router.post(
    "/bookings",
    response_model=TableBooking,
    status_code=status.HTTP_201_CREATED,
)
def create_table_booking(
    body: TableBookingCreate,
    session: SessionDep,
    current_user: OptionalCurrentUser = None,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
) -> Any:
    """Create a table reservation with strict VN timezone, capacity & anti-duplicate checks."""
    clean_idem_key = idempotency_key.strip()[:128] if idempotency_key and idempotency_key.strip() else None

    clean_phone = _normalize_phone(body.guest_phone)
    if len(clean_phone) < 8:
        raise HTTPException(
            status_code=422,
            detail="Vui lòng nhập số điện thoại liên hệ hợp lệ (tối thiểu 8 chữ số).",
        )

    def _check_idem_owner(existing: TableBooking) -> TableBooking:
        owner_ok = (
            (current_user is not None and existing.user_id == current_user.id)
            or (existing.user_id is None and existing.guest_phone == clean_phone)
            or (
                current_user is not None
                and existing.guest_phone == clean_phone
                and existing.user_id is None
            )
        )
        if not owner_ok:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Khóa yêu cầu đặt bàn (Idempotency-Key) không hợp lệ hoặc đã được sử dụng.",
            )
        return existing

    # 1. Fast Idempotency-Key check scoped to caller (prevents PII leak & duplicate retries)
    if clean_idem_key:
        existing_idem = session.exec(
            select(TableBooking).where(TableBooking.idempotency_key == clean_idem_key)
        ).first()
        if existing_idem is not None:
            return _check_idem_owner(existing_idem)

    # 2. Strict Vietnam timezone (Asia/Ho_Chi_Minh) real-time validation
    target_date, target_time, target_dt_vn = _parse_date_time_vn(
        body.booking_date, body.booking_time
    )
    if target_time.minute not in {0, 30}:
        raise HTTPException(
            status_code=422,
            detail="Vui lòng chọn khung giờ theo bước 30 phút (ví dụ 18:00, 18:30, 19:00).",
        )
    now_vn = _now_vn()
    if target_date < now_vn.date():
        raise HTTPException(
            status_code=422,
            detail="Không thể đặt bàn cho ngày trong quá khứ. Vui lòng chọn từ hôm nay trở đi.",
        )
    if target_dt_vn <= now_vn:
        raise HTTPException(
            status_code=422,
            detail=(
                f"Khung giờ {target_time.strftime('%H:%M')} ngày {target_date.isoformat()} đã qua "
                f"(giờ hiện tại: {now_vn.strftime('%H:%M %d/%m/%Y')}). Vui lòng chọn khung giờ trong tương lai."
            ),
        )

    # 3. Resolve & lock Store row FOR UPDATE (prevents concurrent overbooking)
    branch_name = body.branch_name.strip()
    store: Store | None = None
    if body.store_id is not None:
        store = session.exec(
            select(Store)
            .where(Store.id == body.store_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        ).first()
    else:
        store = session.exec(
            select(Store)
            .where(Store.name == branch_name)
            .with_for_update()
            .execution_options(populate_existing=True)
        ).first()

    if not store or store.status != StoreStatus.APPROVED:
        raise HTTPException(
            status_code=404,
            detail="Chi nhánh bạn chọn không tồn tại hoặc tạm ngừng nhận đặt bàn.",
        )

    branch_name = store.name
    branch_address = f"{store.address}, {store.district}"

    # 4. Operating hours validation
    open_t, close_t = _effective_dining_hours(store)
    if not (open_t <= target_time <= close_t):
        raise HTTPException(
            status_code=422,
            detail=(
                f"Khung giờ {target_time.strftime('%H:%M')} nằm ngoài giờ nhận đặt bàn của "
                f"{store.name} ({open_t.strftime('%H:%M')} – {close_t.strftime('%H:%M')})."
            ),
        )

    # 5. Re-check Idempotency-Key under lock
    if clean_idem_key:
        existing_idem = session.exec(
            select(TableBooking).where(TableBooking.idempotency_key == clean_idem_key)
        ).first()
        if existing_idem is not None:
            return _check_idem_owner(existing_idem)

    norm_date = target_date.isoformat()
    norm_time = target_time.strftime("%H:%M")

    # 6. Anti-duplicate guard for separate requests with same customer + store + date + time (TC11)
    dup_stmt = select(TableBooking).where(
        TableBooking.store_id == store.id,
        TableBooking.booking_date == norm_date,
        TableBooking.booking_time == norm_time,
        col(TableBooking.status).in_(ACTIVE_BOOKING_STATUSES),
    )
    if current_user is not None:
        dup_stmt = dup_stmt.where(
            (TableBooking.user_id == current_user.id)
            | (TableBooking.guest_phone == clean_phone)
        )
    else:
        dup_stmt = dup_stmt.where(TableBooking.guest_phone == clean_phone)
    existing_dup = session.exec(dup_stmt).first()
    if existing_dup is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Bạn đã có lịch đặt bàn lúc {norm_time} ngày {norm_date} tại {store.name} "
                f"(mã {existing_dup.booking_code}). Vui lòng kiểm tra trong Lịch đặt bàn của tôi."
            ),
        )

    # 7. Real branch capacity check with 90-minute overlap enforcement (TC06)
    capacity = int(store.seating_capacity or 40)
    day_bookings = list(
        session.exec(
            select(TableBooking).where(
                TableBooking.store_id == store.id,
                TableBooking.booking_date == norm_date,
                col(TableBooking.status).in_(ACTIVE_BOOKING_STATUSES),
            )
        ).all()
    )
    req_start_min = target_time.hour * 60 + target_time.minute
    already_booked = _overlapping_booked_guests(day_bookings, req_start_min, 90)
    if already_booked + body.guest_count > capacity:
        remaining = max(0, capacity - already_booked)
        suggestions: list[str] = []
        for s_str in STANDARD_TIME_SLOTS:
            if s_str == norm_time:
                continue
            sh, sm = (int(x) for x in s_str.split(":"))
            st = time(sh, sm)
            sdt = datetime(target_date.year, target_date.month, target_date.day, sh, sm, tzinfo=VN_TZ)
            slot_booked = _overlapping_booked_guests(day_bookings, sh * 60 + sm, 90)
            if sdt > now_vn and open_t <= st <= close_t and (capacity - slot_booked) >= body.guest_count:
                suggestions.append(s_str)
            if len(suggestions) >= 3:
                break
        hint = f" Khung giờ gợi ý còn chỗ: {', '.join(suggestions)}." if suggestions else " Vui lòng chọn ngày khác hoặc chi nhánh khác."
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Khung giờ {norm_time} tại {store.name} không đủ chỗ cho {body.guest_count} khách "
                f"(chỉ còn {remaining}/{capacity} chỗ trống).{hint}"
            ),
        )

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

    booking_code = _generate_booking_code(norm_date)
    while session.exec(
        select(TableBooking).where(TableBooking.booking_code == booking_code)
    ).first():
        booking_code = _generate_booking_code(norm_date)

    booking = TableBooking(
        booking_code=booking_code,
        user_id=current_user.id if current_user is not None else None,
        store_id=store.id,
        branch_name=branch_name,
        branch_address=branch_address,
        idempotency_key=clean_idem_key,
        duration_minutes=90,
        booking_type=body.booking_type,
        package_code=pkg_code,
        guest_name=body.guest_name.strip(),
        guest_phone=clean_phone,
        guest_email=body.guest_email.strip() if body.guest_email else None,
        guest_count=body.guest_count,
        booking_date=norm_date,
        booking_time=norm_time,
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
                link_url="/my-bookings",
            )
        )

    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        if clean_idem_key:
            existing_idem = session.exec(
                select(TableBooking).where(TableBooking.idempotency_key == clean_idem_key)
            ).first()
            if existing_idem is not None:
                _check_idem_owner(existing_idem)
                return existing_idem
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Yêu cầu đặt bàn bị trùng lặp, vui lòng kiểm tra lại lịch đặt bàn của bạn.",
        )
    session.refresh(booking)
    return booking


@router.get("/bookings/code/{booking_code}", response_model=TableBooking)
def get_booking_by_code(
    booking_code: str,
    session: SessionDep,
    phone: str | None = Query(default=None, max_length=32),
    current_user: OptionalCurrentUser = None,
) -> Any:
    """Fetch a single booking securely for the Booking Success page (privacy-protected)."""
    clean_code = booking_code.strip().upper()
    booking = session.exec(
        select(TableBooking).where(TableBooking.booking_code == clean_code)
    ).first()
    if not booking:
        raise HTTPException(status_code=404, detail="Không tìm thấy mã đặt bàn.")

    is_ops = current_user is not None and (
        current_user.is_superuser
        or current_user.role in {UserRole.ADMIN, UserRole.STAFF, UserRole.STORE_MANAGER}
    )
    if is_ops and current_user is not None:
        scoped_sid = resolve_scoped_store_id(current_user)
        if scoped_sid is None or booking.store_id == scoped_sid:
            return booking

    if booking.user_id is not None:
        if current_user is not None and current_user.id == booking.user_id:
            return booking
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Bạn không có quyền xem lịch đặt bàn riêng tư của tài khoản khác.",
        )

    # Guest booking (no user_id): require matching phone
    clean_phone = _normalize_phone(phone) if phone else ""
    if clean_phone and clean_phone == booking.guest_phone:
        return booking
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Vui lòng xác thực số điện thoại đặt bàn để xem chi tiết.",
    )


@router.get("/bookings/lookup", response_model=TableBookingsPublic)
def lookup_bookings_by_guest(
    session: SessionDep,
    phone: str | None = Query(default=None, max_length=32),
    code: str | None = Query(default=None, max_length=40),
    current_user: OptionalCurrentUser = None,
) -> Any:
    """Secure guest lookup: requires booking code + matching phone (prevents scraping other users' bookings)."""
    clean_phone = _normalize_phone(phone) if phone else ""
    clean_code = code.strip().upper() if code else ""

    if len(clean_phone) < 8 or len(clean_code) < 6:
        raise HTTPException(
            status_code=422,
            detail="Để bảo mật, vui lòng nhập đồng thời Mã đặt bàn và Số điện thoại đã đặt.",
        )

    stmt = select(TableBooking).where(
        TableBooking.booking_code == clean_code,
        TableBooking.guest_phone == clean_phone,
    )
    items = list(
        session.exec(stmt.order_by(col(TableBooking.created_at).desc()).limit(20)).all()
    )
    # Hide account-owned bookings from unauthenticated callers or other non-ops accounts
    is_ops_viewer = current_user is not None and (
        current_user.is_superuser
        or current_user.role in {UserRole.ADMIN, UserRole.STAFF, UserRole.STORE_MANAGER}
    )
    if is_ops_viewer and current_user is not None:
        scoped_sid = resolve_scoped_store_id(current_user)
        if scoped_sid is not None:
            items = [b for b in items if b.store_id == scoped_sid]
    else:
        if current_user is None:
            items = [b for b in items if b.user_id is None]
        else:
            items = [b for b in items if b.user_id is None or b.user_id == current_user.id]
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
    is_ops = False
    if current_user is not None:
        if current_user.is_superuser or current_user.role == UserRole.ADMIN:
            is_ops = True
        elif current_user.role in {UserRole.STORE_MANAGER, UserRole.STAFF}:
            scoped_sid = resolve_scoped_store_id(current_user)
            is_ops = scoped_sid is not None and booking.store_id == scoped_sid
    provided_phone = (
        _normalize_phone(body.guest_phone) if body and body.guest_phone else ""
    )
    phone_matches = bool(
        booking.user_id is None
        and provided_phone
        and provided_phone == booking.guest_phone
    )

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
            detail="Bạn chỉ được xử lý lịch đặt bàn thuộc chi nhánh mình phụ trách.",
        )

    booking_allowed_transitions: dict[str, set[str]] = {
        "PENDING": {"CONFIRMED", "REJECTED", "CANCELLED"},
        "CONFIRMED": {"ARRIVED", "COMPLETED", "CANCELLED", "REJECTED"},
        "ARRIVED": {"COMPLETED", "CANCELLED"},
        "COMPLETED": set(),
        "CANCELLED": set(),
        "REJECTED": set(),
    }
    if body.status != booking.status:
        allowed_next = booking_allowed_transitions.get(booking.status, set())
        if body.status not in allowed_next:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=(
                    f"Chuyển trạng thái đặt bàn không hợp lệ: {booking.status} -> {body.status}."
                ),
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
                link_url="/my-bookings",
            )
        )

    session.commit()
    session.refresh(booking)
    return booking
