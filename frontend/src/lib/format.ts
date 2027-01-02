export function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat("vi-VN").format(Math.round(amount))} ₫`
}

export function formatDateTime(iso?: string | Date | null): string {
  if (!iso) return "—"
  return new Date(iso).toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })
}

export const ORDER_STATUS_LABELS: Record<string, string> = {
  PENDING: "Chờ xác nhận",
  PREPARING: "Đang nướng bánh",
  PACKING: "Đang đóng gói",
  DISPATCHING: "Đang điều phối 3PL",
  DELIVERING: "Đang giao hàng",
  COMPLETED: "Hoàn thành",
  CANCELLED: "Đã hủy",
}

export const REFUND_STATUS_LABELS: Record<string, string> = {
  PENDING: "Chờ hoàn tiền",
  COMPLETED: "Đã hoàn tiền",
  REJECTED: "Từ chối hoàn",
}

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  UNPAID: "Chưa thanh toán",
  PAID: "Đã thanh toán",
  FAILED: "Thanh toán thất bại",
  REFUND_REQUIRED: "Chờ hoàn tiền",
  PARTIALLY_REFUNDED: "Hoàn tiền một phần",
  REFUNDED: "Đã hoàn tiền",
}

export const STORE_STATUS_LABELS: Record<string, string> = {
  PENDING: "Chờ duyệt",
  APPROVED: "Đang hoạt động",
  SUSPENDED: "Tạm khóa",
}

export const CARRIER_STATUS_LABELS: Record<string, string> = {
  CREATED: "Đã tạo vận đơn",
  ASSIGNING: "Đang tìm tài xế",
  ACCEPTED: "Tài xế đã nhận đơn",
  PICKED_UP: "Tài xế đã lấy hàng",
  DELIVERING: "Đang trên đường giao",
  DELIVERED: "Đã giao thành công",
  DELIVERY_FAILED: "Giao thất bại (chờ giao lại)",
  CANCELLED: "Vận đơn đã hủy",
}

export const CARRIER_LABELS: Record<string, string> = {
  AHAMOVE: "AhaMove Express",
  GHN: "Giao Hàng Nhanh (GHN)",
}

export const VN_PHONE_REGEX = /^(0|\+84)[35789]\d{8}$/

export const ORDER_STATUS_META: Record<
  string,
  { label: string; className: string }
> = {
  PENDING: {
    label: "Chờ xác nhận",
    className: "bg-amber-100 text-amber-800 border-amber-200",
  },
  PREPARING: {
    label: "Đang chuẩn bị",
    className: "bg-orange-100 text-orange-800 border-orange-200",
  },
  PACKING: {
    label: "Đang chuẩn bị",
    className: "bg-orange-100 text-orange-800 border-orange-200",
  },
  DISPATCHING: {
    label: "Đang điều phối tài xế",
    className: "bg-indigo-100 text-indigo-800 border-indigo-200",
  },
  DELIVERING: {
    label: "Đang giao",
    className: "bg-blue-100 text-blue-800 border-blue-200",
  },
  COMPLETED: {
    label: "Đã hoàn thành",
    className: "bg-emerald-100 text-emerald-800 border-emerald-200",
  },
  CANCELLED: {
    label: "Đã hủy",
    className: "bg-rose-100 text-rose-800 border-rose-200",
  },
}

export const BOOKING_TYPE_LABELS: Record<string, string> = {
  TABLE: "Đặt bàn ăn tại tiệm",
  BIRTHDAY: "Tiệc sinh nhật",
  FAMILY_PARTY: "Tiệc gia đình",
  KIDS_PARTY: "Tiệc thiếu nhi làm Pizza",
  CORPORATE: "Tiệc công ty / Liên hoan",
}

export const SEATING_AREA_LABELS: Record<string, string> = {
  INDOOR: "Trong nhà máy lạnh",
  WINDOW: "Bàn gần cửa sổ",
  PRIVATE_ROOM: "Phòng riêng / Khu vực tiệc",
  OUTDOOR: "Sân vườn / Không gian mở",
}

export const BOOKING_STATUS_META: Record<
  string,
  { label: string; cls: string }
> = {
  PENDING: { label: "Chờ xác nhận", cls: "bg-amber-500 text-stone-950" },
  CONFIRMED: { label: "Đã xác nhận", cls: "bg-emerald-600 text-white" },
  ARRIVED: { label: "Đã đến", cls: "bg-blue-600 text-white" },
  COMPLETED: { label: "Hoàn thành", cls: "bg-stone-700 text-white" },
  CANCELLED: { label: "Đã hủy", cls: "bg-red-600 text-white" },
  REJECTED: { label: "Từ chối", cls: "bg-rose-700 text-white" },
}

export function formatEta(minutes: number): string {
  if (minutes < 60) return `~${minutes} phút`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `~${hours} giờ`
  const days = Math.max(1, Math.round(hours / 24))
  return `~${days}–${days + 1} ngày`
}
