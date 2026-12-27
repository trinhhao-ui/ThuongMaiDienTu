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

export function formatEta(minutes: number): string {
  if (minutes < 60) return `~${minutes} phút`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `~${hours} giờ`
  const days = Math.max(1, Math.round(hours / 24))
  return `~${days}–${days + 1} ngày`
}
