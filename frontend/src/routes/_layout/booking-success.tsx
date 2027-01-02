import { useQuery } from "@tanstack/react-query"
import { createFileRoute, Link } from "@tanstack/react-router"
import {
  AlertTriangle,
  Calendar,
  CalendarCheck2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Home,
  MapPin,
  ReceiptText,
  Users,
  UtensilsCrossed,
} from "lucide-react"
import { useState } from "react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { formatDateTime, formatVnd } from "@/lib/format"

export const Route = createFileRoute("/_layout/booking-success")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { code?: string; phone?: string } => ({
    code: typeof search.code === "string" ? search.code : undefined,
    phone: typeof search.phone === "string" ? search.phone : undefined,
  }),
  component: BookingSuccessPage,
  head: () => ({
    meta: [{ title: "Đặt Bàn Thành Công - UnoPizza" }],
  }),
})

interface BookingRecord {
  id: string
  booking_code: string
  branch_name: string
  branch_address?: string | null
  booking_type: string
  package_code?: string | null
  guest_name: string
  guest_phone: string
  guest_email?: string | null
  guest_count: number
  booking_date: string
  booking_time: string
  seating_area: string
  decor_request?: string | null
  special_notes?: string | null
  estimated_budget: number
  status: string
  staff_note?: string | null
  created_at: string
}

const TYPE_LABELS: Record<string, string> = {
  TABLE: "Đặt bàn ăn tại tiệm",
  BIRTHDAY: "Tiệc sinh nhật",
  FAMILY_PARTY: "Tiệc gia đình / Kỷ niệm",
  KIDS_PARTY: "Tiệc thiếu nhi làm Pizza",
  CORPORATE: "Tiệc công ty / Liên hoan",
}

const SEATING_LABELS: Record<string, string> = {
  INDOOR: "Trong nhà máy lạnh",
  WINDOW: "Bàn gần cửa sổ",
  PRIVATE_ROOM: "Phòng riêng / Khu vực tiệc",
  OUTDOOR: "Sân vườn / Không gian mở",
}

const STATUS_META: Record<string, { label: string; cls: string }> = {
  PENDING: { label: "Chờ xác nhận", cls: "bg-amber-500 text-stone-950" },
  CONFIRMED: { label: "Đã xác nhận", cls: "bg-emerald-600 text-white" },
  ARRIVED: { label: "Đã đến", cls: "bg-blue-600 text-white" },
  COMPLETED: { label: "Hoàn thành", cls: "bg-stone-700 text-white" },
  CANCELLED: { label: "Đã hủy", cls: "bg-red-600 text-white" },
  REJECTED: { label: "Từ chối", cls: "bg-rose-700 text-white" },
}

function BookingSuccessPage() {
  const { code, phone } = Route.useSearch()
  const [showDetails, setShowDetails] = useState(false)
  const resolvedPhone = (() => {
    if (phone) return phone
    if (!code) return undefined
    try {
      return (
        sessionStorage.getItem(`unopizza_booking_phone_${code}`) || undefined
      )
    } catch {
      return undefined
    }
  })()

  const bookingQuery = useQuery({
    queryKey: ["booking-by-code", code, resolvedPhone],
    queryFn: async (): Promise<BookingRecord> => {
      if (!code) throw new Error("Thiếu mã đặt bàn")
      const token = localStorage.getItem("access_token")
      const qs = resolvedPhone
        ? `?phone=${encodeURIComponent(resolvedPhone)}`
        : ""
      const res = await fetch(
        `/api/v1/bookings/code/${encodeURIComponent(code)}${qs}`,
        {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        },
      )
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err?.detail || "Không tìm thấy thông tin đặt bàn")
      }
      return res.json()
    },
    enabled: Boolean(code),
    retry: false,
  })

  if (!code || bookingQuery.isError) {
    return (
      <div className="mx-auto max-w-xl py-10">
        <Card className="border-amber-300 bg-white shadow-md">
          <CardContent className="flex flex-col items-center gap-4 p-8 text-center">
            <AlertTriangle className="size-12 text-amber-600" />
            <h1 className="text-xl font-extrabold text-[#241B18]">
              Không tìm thấy thông tin đặt bàn
            </h1>
            <p className="text-sm text-stone-600">
              {bookingQuery.error instanceof Error
                ? bookingQuery.error.message
                : "Mã đặt bàn không hợp lệ hoặc bạn không có quyền xem lịch hẹn này."}
            </p>
            <div className="flex flex-wrap justify-center gap-2.5 pt-2">
              <Button asChild className="bg-[#D9362B] text-white hover:bg-[#922820]">
                <Link to="/my-bookings">Xem lịch đặt bàn</Link>
              </Button>
              <Button asChild variant="outline">
                <Link to="/booking">Đặt bàn mới</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  if (bookingQuery.isLoading || !bookingQuery.data) {
    return (
      <div className="mx-auto max-w-2xl py-12 text-center text-sm text-stone-500">
        Đang tải thông tin xác nhận đặt bàn...
      </div>
    )
  }

  const b = bookingQuery.data
  const statusInfo = STATUS_META[b.status] ?? {
    label: b.status,
    cls: "bg-stone-500 text-white",
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6 py-4">
      <Card className="overflow-hidden rounded-3xl border-[#DFCBB4] bg-white shadow-xl">
        {/* Top Celebration Header */}
        <div className="bg-gradient-to-br from-[#241B18] via-[#3A241E] to-[#8D2525] px-6 py-8 text-center text-[#FFF4E5]">
          <div className="mx-auto mb-3 flex size-16 items-center justify-center rounded-full bg-emerald-500/20 ring-4 ring-emerald-400/30">
            <CheckCircle2 className="size-10 text-emerald-400" />
          </div>
          <p className="text-xs font-bold tracking-widest text-[#F4B860] uppercase">
            UnoPizza Woodfire Pizzeria
          </p>
          <h1 className="mt-1 text-2xl font-black tracking-tight sm:text-3xl">
            ĐẶT BÀN THÀNH CÔNG!
          </h1>
          <p className="mt-2 text-sm text-[#E7D8C9]">
            Yêu cầu đặt bàn của bạn đã được lưu vào hệ thống. Nhân viên chi nhánh
            sẽ liên hệ xác nhận trong ít phút.
          </p>
          <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-[#F4B860]/50 bg-black/30 px-4 py-1.5">
            <span className="text-xs text-[#E7D8C9]">Mã đặt bàn:</span>
            <strong className="font-mono text-base font-black text-[#F4B860]">
              {b.booking_code}
            </strong>
          </div>
        </div>

        <CardContent className="space-y-5 p-6 sm:p-8">
          {/* Core Summary Grid */}
          <div className="grid gap-3 rounded-2xl border border-[#EFE3D3] bg-[#FFFDF9] p-4 sm:grid-cols-2">
            <div>
              <p className="text-[11px] font-semibold text-stone-500 uppercase">
                Khách hàng
              </p>
              <p className="mt-0.5 text-sm font-extrabold text-[#241B18]">
                {b.guest_name}
              </p>
              <p className="text-xs text-stone-600">{b.guest_phone}</p>
            </div>
            <div>
              <p className="text-[11px] font-semibold text-stone-500 uppercase">
                Trạng thái hiện tại
              </p>
              <div className="mt-1">
                <Badge className={statusInfo.cls}>{statusInfo.label}</Badge>
              </div>
            </div>
            <div className="sm:col-span-2">
              <p className="text-[11px] font-semibold text-stone-500 uppercase">
                Chi nhánh phục vụ
              </p>
              <p className="mt-0.5 flex items-center gap-1.5 text-sm font-extrabold text-[#241B18]">
                <MapPin className="size-4 shrink-0 text-[#D9362B]" />
                {b.branch_name}
              </p>
              {b.branch_address && (
                <p className="pl-5.5 text-xs text-stone-600">
                  {b.branch_address}
                </p>
              )}
            </div>
            <div>
              <p className="text-[11px] font-semibold text-stone-500 uppercase">
                Ngày &amp; Giờ đặt bàn
              </p>
              <p className="mt-0.5 flex items-center gap-1.5 text-sm font-extrabold text-[#8D2525]">
                <Calendar className="size-4" />
                {b.booking_date}
                <Clock className="ml-2 size-4" />
                {b.booking_time}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-semibold text-stone-500 uppercase">
                Số lượng &amp; Loại đặt bàn
              </p>
              <p className="mt-0.5 flex items-center gap-1.5 text-sm font-bold text-[#241B18]">
                <Users className="size-4 text-[#8D2525]" />
                {b.guest_count} khách ·{" "}
                <UtensilsCrossed className="size-3.5 text-[#8D2525]" />
                {TYPE_LABELS[b.booking_type] ?? b.booking_type}
              </p>
            </div>
            {b.special_notes && (
              <div className="sm:col-span-2">
                <p className="text-[11px] font-semibold text-stone-500 uppercase">
                  Ghi chú của bạn
                </p>
                <p className="mt-0.5 text-xs text-stone-700">
                  {b.special_notes}
                </p>
              </div>
            )}
          </div>

          {/* Expandable Full Details */}
          {showDetails && (
            <div className="space-y-2 rounded-2xl border border-dashed border-[#DFCBB4] bg-[#FAF2E6]/70 p-4 text-xs text-stone-700">
              <p className="font-extrabold text-[#241B18]">
                Chi tiết đầy đủ yêu cầu đặt bàn
              </p>
              <p>
                <strong>Khu vực ngồi:</strong>{" "}
                {SEATING_LABELS[b.seating_area] ?? b.seating_area}
              </p>
              {b.decor_request && (
                <p>
                  <strong>Yêu cầu trang trí:</strong> {b.decor_request}
                </p>
              )}
              {b.estimated_budget > 0 && (
                <p>
                  <strong>Gói tiệc dự kiến:</strong>{" "}
                  <span className="font-bold text-[#D9362B]">
                    {formatVnd(b.estimated_budget)}
                  </span>
                </p>
              )}
              {b.guest_email && (
                <p>
                  <strong>Email xác nhận:</strong> {b.guest_email}
                </p>
              )}
              <p>
                <strong>Thời điểm gửi yêu cầu:</strong>{" "}
                {formatDateTime(b.created_at)}
              </p>
            </div>
          )}

          {/* 3 Mandatory Action Buttons */}
          <div className="grid gap-2.5 pt-1 sm:grid-cols-3">
            <Button
              asChild
              className="h-11 gap-1.5 bg-[#D9362B] font-extrabold text-white hover:bg-[#922820]"
            >
              <Link to="/my-bookings">
                <CalendarCheck2 className="size-4" />
                XEM LỊCH ĐẶT BÀN
              </Link>
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-11 gap-1.5 border-[#8D2525] font-bold text-[#8D2525] hover:bg-[#FFF4E5]"
              onClick={() => setShowDetails((v) => !v)}
            >
              <ReceiptText className="size-4" />
              XEM CHI TIẾT
              {showDetails ? (
                <ChevronUp className="size-4" />
              ) : (
                <ChevronDown className="size-4" />
              )}
            </Button>
            <Button asChild variant="outline" className="h-11 gap-1.5 font-bold">
              <Link to="/">
                <Home className="size-4" />
                VỀ TRANG CHỦ
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
