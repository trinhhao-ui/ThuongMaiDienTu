from datetime import datetime
from zoneinfo import ZoneInfo

from app.models.store import Store, StoreStatus

VN_TZ = ZoneInfo("Asia/Ho_Chi_Minh")


def now_vn() -> datetime:
    return datetime.now(VN_TZ)


def is_store_open_now(store: Store, current_vn: datetime | None = None) -> bool:
    if store.status != StoreStatus.APPROVED:
        return False
    if not store.is_accepting_orders:
        return False

    ref_dt = current_vn if current_vn is not None else now_vn()
    if ref_dt.tzinfo is not None:
        ref_dt = ref_dt.astimezone(VN_TZ)
    current_t = ref_dt.time().replace(tzinfo=None)

    open_t = store.open_time
    close_t = store.close_time

    if open_t <= close_t:
        return open_t <= current_t <= close_t
    # Overnight window (e.g. 18:00 -> 02:00)
    return current_t >= open_t or current_t <= close_t
