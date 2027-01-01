import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { createFileRoute, Link } from "@tanstack/react-router"
import {
  Calendar,
  CalendarHeart,
  Clock,
  Eye,
  MapPin,
  Plus,
  Search,
  Users,
  XCircle,
} from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { isLoggedIn } from "@/hooks/useAuth"
import { formatDateTime, formatVnd } from "@/lib/format"

export const Route = createFileRoute("/_layout/my-bookings")({
  component: MyBookingsPage,
  head: () => ({
    meta: [{ title: "Lịch Đặt Bàn Của Tôi - UnoPizza" }],
  }),
})

interface BookingItem {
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
  status:
    | "PENDING"
    | "CONFIRMED"
    | "ARRIVED"
    | "COMPLETED"
    | "CANCELLED"
    | "REJECTED"
  staff_note?: string | null
  created_at: string
}

const TYPE_LABELS: Record<string, string> = {
  TABLE: "Đặt bàn ăn tại tiệm",
  BIRTHDAY: "Tiệc sinh nhật",
  FAMILY_PARTY: "Tiệc gia đình",
  KIDS_PARTY: "Tiệc thiếu nhi làm Pizza",
  CORPORATE: "Tiệc công ty / Liên hoan",
}

const STATUS_META: Record<string, { label: string; cls: string }> = {
  PENDING: { label: "Chờ xác nhận", cls: "bg-amber-500 text-stone-950" },
  CONFIRMED: { label: "Đã xác nhận", cls: "bg-emerald-600 text-white" },
  ARRIVED: { label: "Đã đến", cls: "bg-blue-600 text-white" },
  COMPLETED: { label: "Hoàn thành", cls: "bg-stone-700 text-white" },
  CANCELLED: { label: "Đã hủy", cls: "bg-red-600 text-white" },
  REJECTED: { label: "Từ chối", cls: "bg-rose-700 text-white" },
}

type FilterTab = "ALL" | "UPCOMING" | "COMPLETED" | "CANCELLED"

function MyBookingsPage() {
  const loggedIn = isLoggedIn()
  const qc = useQueryClient()
  const [filterTab, setFilterTab] = useState<FilterTab>("ALL")
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [guestCode, setGuestCode] = useState("")
  const [guestPhone, setGuestPhone] = useState("")
  const [activeGuestQuery, setActiveGuestQuery] = useState<{
    code: string
    phone: string
  } | null>(null)

  const myBookingsQuery = useQuery({
    queryKey: ["my-table-bookings"],
    queryFn: async (): Promise<{ data: BookingItem[]; count: number }> => {
      const token = localStorage.getItem("access_token")
      const res = await fetch("/api/v1/bookings/me", {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      if (!res.ok) return { data: [], count: 0 }
      return res.json()
    },
    enabled: loggedIn,
  })

  const guestLookupQuery = useQuery({
    queryKey: ["guest-booking-lookup", activeGuestQuery],
    queryFn: async (): Promise<{ data: BookingItem[]; count: number }> => {
      if (!activeGuestQuery) return { data: [], count: 0 }
      const params = new URLSearchParams({
        code: activeGuestQuery.code,
        phone: activeGuestQuery.phone,
      })
      const res = await fetch(`/api/v1/bookings/lookup?${params.toString()}`)
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err?.detail || "Không tìm thấy lịch đặt bàn")
      }
      return res.json()
    },
    enabled: !loggedIn && Boolean(activeGuestQuery),
    retry: false,
  })

  const cancelMutation = useMutation({
    mutationFn: async (vars: { id: string; phone?: string }) => {
      const token = localStorage.getItem("access_token")
      const res = await fetch(`/api/v1/bookings/${vars.id}/cancel`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ guest_phone: vars.phone }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err?.detail || "Không thể hủy đặt bàn")
      }
      return res.json()
    },
    onSuccess: () => {
      toast.success("Đã hủy lịch đặt bàn thành công")
      qc.invalidateQueries({ queryKey: ["my-table-bookings"] })
      qc.invalidateQueries({ queryKey: ["guest-booking-lookup"] })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const allItems = loggedIn
    ? (myBookingsQuery.data?.data ?? [])
    : (guestLookupQuery.data?.data ?? [])

  const filteredItems = allItems.filter((b) => {
    if (filterTab === "UPCOMING") {
      return ["PENDING", "CONFIRMED", "ARRIVED"].includes(b.status)
    }
    if (filterTab === "COMPLETED") return b.status === "COMPLETED"
    if (filterTab === "CANCELLED") {
      return b.status === "CANCELLED" || b.status === "REJECTED"
    }
    return true
  })

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-[#241B18] px-6 py-6 text-[#FFF4E5] shadow-lg">
        <div>
          <p className="text-xs font-bold tracking-widest text-[#F4B860] uppercase">
            Quản lý lịch hẹn UnoPizza
          </p>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-black">
            <CalendarHeart className="size-6 text-[#F4B860]" />
            Lịch Đặt Bàn Của Tôi
          </h1>
          <p className="mt-1 text-xs text-[#E7D8C9]">
            Theo dõi trạng thái xác nhận, xem chi tiết hoặc hủy đặt bàn trước giờ
            hẹn.
          </p>
        </div>
        <Button
          asChild
          className="h-10 gap-1.5 rounded-full bg-[#D9362B] px-5 font-extrabold text-white hover:bg-[#922820]"
        >
          <Link to="/booking">
            <Plus className="size-4" />
            Đặt bàn mới
          </Link>
        </Button>
      </div>

      {!loggedIn && (
        <Card className="border-[#DFCBB4] bg-white">
          <CardHeader className="pb-3">
            <CardTitle className="text-base text-[#241B18]">
              Tra cứu lịch đặt bàn khách không đăng nhập
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-xs text-stone-600">
              Để bảo vệ quyền riêng tư, vui lòng nhập đồng thời{" "}
              <strong>Mã đặt bàn</strong> và <strong>Số điện thoại</strong> đã
              dùng khi đặt, hoặc{" "}
              <Link
                to="/login"
                className="font-bold text-[#D9362B] hover:underline"
              >
                đăng nhập tài khoản
              </Link>{" "}
              để xem toàn bộ lịch sử đặt bàn của bạn.
            </p>
            <div className="grid gap-2.5 sm:grid-cols-[1fr_1fr_auto]">
              <Input
                placeholder="Mã đặt bàn (vd: UNO-BK-20270102-AB12)"
                value={guestCode}
                onChange={(e) => setGuestCode(e.target.value)}
              />
              <Input
                placeholder="Số điện thoại đã đặt"
                value={guestPhone}
                onChange={(e) => setGuestPhone(e.target.value)}
              />
              <Button
                type="button"
                className="gap-1.5 bg-[#8D2525] font-bold text-white hover:bg-[#6E1C1C]"
                onClick={() => {
                  if (guestCode.trim().length < 6 || guestPhone.trim().length < 8) {
                    toast.error("Vui lòng nhập đầy đủ Mã đặt bàn và Số điện thoại")
                    return
                  }
                  setActiveGuestQuery({
                    code: guestCode.trim().toUpperCase(),
                    phone: guestPhone.trim(),
                  })
                }}
              >
                <Search className="size-4" />
                Tra cứu
              </Button>
            </div>
            {guestLookupQuery.isError && (
              <p className="text-xs font-medium text-red-600">
                {guestLookupQuery.error instanceof Error
                  ? guestLookupQuery.error.message
                  : "Không tìm thấy lịch đặt bàn phù hợp."}
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {/* Filter Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["ALL", `Tất cả (${allItems.length})`],
            [
              "UPCOMING",
              `Sắp tới (${allItems.filter((b) => ["PENDING", "CONFIRMED", "ARRIVED"].includes(b.status)).length})`,
            ],
            [
              "COMPLETED",
              `Đã hoàn thành (${allItems.filter((b) => b.status === "COMPLETED").length})`,
            ],
            [
              "CANCELLED",
              `Đã hủy / Từ chối (${allItems.filter((b) => b.status === "CANCELLED" || b.status === "REJECTED").length})`,
            ],
          ] as Array<[FilterTab, string]>
        ).map(([key, label]) => (
          <Button
            key={key}
            type="button"
            size="sm"
            variant={filterTab === key ? "default" : "outline"}
            className={
              filterTab === key
                ? "rounded-full bg-[#8D2525] font-bold text-white hover:bg-[#6E1C1C]"
                : "rounded-full border-[#DFCBB4] bg-white font-semibold text-[#241B18] hover:bg-[#FFF4E5]"
            }
            onClick={() => setFilterTab(key)}
          >
            {label}
          </Button>
        ))}
      </div>

      {/* Booking Cards */}
      {filteredItems.length === 0 ? (
        <Card className="border-dashed border-[#DFCBB4] bg-white">
          <CardContent className="py-12 text-center text-sm text-stone-500">
            Chưa có lịch đặt bàn nào trong mục này.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {filteredItems.map((b) => {
            const meta = STATUS_META[b.status] ?? {
              label: b.status,
              cls: "bg-stone-500 text-white",
            }
            const canCancel =
              b.status === "PENDING" || b.status === "CONFIRMED"
            const isExpanded = expandedId === b.id

            return (
              <Card
                key={b.id}
                className="flex flex-col justify-between rounded-2xl border-[#DFCBB4] bg-white shadow-sm"
              >
                <CardContent className="space-y-3 p-5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-mono text-xs font-extrabold text-[#8D2525]">
                        {b.booking_code}
                      </p>
                      <h3 className="mt-0.5 text-base font-extrabold text-[#241B18]">
                        {TYPE_LABELS[b.booking_type] ?? b.booking_type}
                      </h3>
                    </div>
                    <Badge className={meta.cls}>{meta.label}</Badge>
                  </div>

                  <div className="space-y-1.5 text-xs text-stone-600">
                    <p className="flex items-start gap-1.5 font-semibold text-[#241B18]">
                      <MapPin className="mt-0.5 size-3.5 shrink-0 text-[#D9362B]" />
                      <span>
                        {b.branch_name}
                        {b.branch_address ? ` — ${b.branch_address}` : ""}
                      </span>
                    </p>
                    <p className="flex items-center gap-3 font-bold text-[#8D2525]">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="size-3.5" />
                        {b.booking_date}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="size-3.5" />
                        {b.booking_time}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[#241B18]">
                        <Users className="size-3.5" />
                        {b.guest_count} khách
                      </span>
                    </p>
                  </div>

                  {isExpanded && (
                    <div className="space-y-1.5 rounded-xl bg-[#FAF2E6]/80 p-3 text-xs text-stone-700">
                      <p>
                        <strong>Người đặt:</strong> {b.guest_name} ({b.guest_phone})
                      </p>
                      {b.decor_request && (
                        <p>
                          <strong>Trang trí:</strong> {b.decor_request}
                        </p>
                      )}
                      {b.special_notes && (
                        <p>
                          <strong>Ghi chú:</strong> {b.special_notes}
                        </p>
                      )}
                      {b.estimated_budget > 0 && (
                        <p>
                          <strong>Gói tiệc dự kiến:</strong>{" "}
                          <strong className="text-[#D9362B]">
                            {formatVnd(b.estimated_budget)}
                          </strong>
                        </p>
                      )}
                      {b.staff_note && (
                        <p className="text-emerald-800">
                          <strong>Phản hồi nhà hàng:</strong> {b.staff_note}
                        </p>
                      )}
                      <p className="text-[11px] text-stone-500">
                        Đặt lúc: {formatDateTime(b.created_at)}
                      </p>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 border-t pt-3">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 gap-1 px-2.5 text-xs font-bold text-[#241B18]"
                      onClick={() =>
                        setExpandedId(isExpanded ? null : b.id)
                      }
                    >
                      <Eye className="size-3.5" />
                      {isExpanded ? "Thu gọn" : "Xem chi tiết"}
                    </Button>
                    {canCancel && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={cancelMutation.isPending}
                        className="h-8 gap-1 border-red-300 px-3 text-xs font-bold text-red-600 hover:bg-red-50"
                        onClick={() =>
                          cancelMutation.mutate({
                            id: b.id,
                            phone: b.guest_phone,
                          })
                        }
                      >
                        <XCircle className="size-3.5" />
                        Hủy đặt bàn
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
