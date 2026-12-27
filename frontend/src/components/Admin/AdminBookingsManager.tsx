import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { CalendarDays, CheckCircle2, PartyPopper, Users } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { formatDateTime, formatVnd } from "@/lib/format"

interface AdminBookingItem {
  id: string
  booking_code: string
  branch_name: string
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
  status: "PENDING" | "CONFIRMED" | "ARRIVED" | "COMPLETED" | "CANCELLED"
  staff_note?: string | null
  created_at: string
}

const BOOKING_TYPE_LABEL: Record<string, string> = {
  TABLE: "Đặt bàn",
  BIRTHDAY: "Sinh nhật",
  FAMILY_PARTY: "Tiệc gia đình",
  KIDS_PARTY: "Tiệc thiếu nhi",
  CORPORATE: "Tiệc công ty",
}

const STATUS_BADGE: Record<string, { label: string; className: string }> = {
  PENDING: { label: "Chờ xác nhận", className: "bg-amber-500 text-stone-950" },
  CONFIRMED: { label: "Đã xác nhận", className: "bg-emerald-600 text-white" },
  ARRIVED: { label: "Đã đến", className: "bg-blue-600 text-white" },
  COMPLETED: { label: "Hoàn thành", className: "bg-stone-700 text-white" },
  CANCELLED: { label: "Đã hủy", className: "bg-red-600 text-white" },
}

export function AdminBookingsManager() {
  const queryClient = useQueryClient()
  const [statusFilter, setStatusFilter] = useState("ALL")
  const [typeFilter, setTypeFilter] = useState("ALL")
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({})

  const bookingsQuery = useQuery({
    queryKey: ["admin-table-bookings", statusFilter, typeFilter],
    queryFn: async (): Promise<{ data: AdminBookingItem[]; count: number }> => {
      const token = localStorage.getItem("access_token")
      const params = new URLSearchParams()
      if (statusFilter !== "ALL") params.set("status", statusFilter)
      if (typeFilter !== "ALL") params.set("booking_type", typeFilter)
      const res = await fetch(`/api/v1/admin/bookings?${params.toString()}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      if (!res.ok) throw new Error("Không thể tải danh sách đặt bàn")
      return res.json()
    },
  })

  const updateMutation = useMutation({
    mutationFn: async ({
      id,
      status,
      staff_note,
    }: {
      id: string
      status: AdminBookingItem["status"]
      staff_note?: string
    }) => {
      const token = localStorage.getItem("access_token")
      const res = await fetch(`/api/v1/admin/bookings/${id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ status, staff_note }),
      })
      if (!res.ok) throw new Error("Cập nhật trạng thái đặt bàn thất bại")
      return res.json()
    },
    onSuccess: () => {
      toast.success("Đã cập nhật lịch đặt bàn / tiệc")
      queryClient.invalidateQueries({ queryKey: ["admin-table-bookings"] })
    },
    onError: (err: Error) => toast.error(err.message),
  })

  const items = bookingsQuery.data?.data ?? []

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2 text-lg">
            <PartyPopper className="size-5 text-[#D9362B]" />
            Quản lý Đặt bàn, Sinh nhật &amp; Tiệc ({bookingsQuery.data?.count ?? 0})
          </CardTitle>
          <CardDescription>
            Xác nhận giữ bàn, phân bổ khu vực tiệc và gửi phản hồi cho khách
            hàng
          </CardDescription>
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            className="rounded-md border bg-background px-3 py-1.5 text-xs font-medium"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="ALL">Tất cả trạng thái</option>
            <option value="PENDING">Chờ xác nhận</option>
            <option value="CONFIRMED">Đã xác nhận</option>
            <option value="ARRIVED">Khách đã đến</option>
            <option value="COMPLETED">Hoàn thành</option>
            <option value="CANCELLED">Đã hủy</option>
          </select>
          <select
            className="rounded-md border bg-background px-3 py-1.5 text-xs font-medium"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
          >
            <option value="ALL">Tất cả loại tiệc</option>
            <option value="TABLE">Đặt bàn thường</option>
            <option value="BIRTHDAY">Tiệc sinh nhật</option>
            <option value="FAMILY_PARTY">Tiệc gia đình</option>
            <option value="KIDS_PARTY">Tiệc thiếu nhi</option>
            <option value="CORPORATE">Tiệc công ty</option>
          </select>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {bookingsQuery.isLoading ? (
          <p className="text-sm text-muted-foreground">Đang tải danh sách...</p>
        ) : items.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Chưa có yêu cầu đặt bàn / tiệc nào phù hợp bộ lọc.
          </p>
        ) : (
          items.map((b) => {
            const st = STATUS_BADGE[b.status] ?? {
              label: b.status,
              className: "bg-stone-500 text-white",
            }
            const draft = noteDrafts[b.id] ?? b.staff_note ?? ""
            return (
              <div
                key={b.id}
                className="space-y-3 rounded-xl border p-4 text-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-extrabold text-[#D9362B]">
                      {b.booking_code}
                    </span>
                    <Badge variant="secondary">
                      {BOOKING_TYPE_LABEL[b.booking_type] ?? b.booking_type}
                    </Badge>
                    <Badge variant="outline">{b.branch_name}</Badge>
                    {b.estimated_budget > 0 && (
                      <Badge className="bg-[#1F1714] text-[#F4B860]">
                        Dự kiến: {formatVnd(b.estimated_budget)}
                      </Badge>
                    )}
                  </div>
                  <Badge className={st.className}>{st.label}</Badge>
                </div>

                <div className="grid gap-2 text-xs text-muted-foreground sm:grid-cols-3">
                  <div className="flex items-center gap-1.5">
                    <Users className="size-3.5 text-foreground" />
                    <span>
                      <strong className="text-foreground">{b.guest_name}</strong>{" "}
                      ({b.guest_phone}) · <strong>{b.guest_count} khách</strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <CalendarDays className="size-3.5 text-foreground" />
                    <span>
                      <strong className="text-foreground">
                        {b.booking_time}
                      </strong>{" "}
                      ngày {b.booking_date}
                    </span>
                  </div>
                  <div>Đặt lúc {formatDateTime(b.created_at)}</div>
                </div>

                {(b.decor_request || b.special_notes) && (
                  <div className="space-y-1 rounded-lg bg-muted/50 p-2.5 text-xs">
                    {b.decor_request && (
                      <p>
                        <strong>Trang trí / Setup:</strong> {b.decor_request}
                      </p>
                    )}
                    {b.special_notes && (
                      <p>
                        <strong>Ghi chú khách:</strong> {b.special_notes}
                      </p>
                    )}
                  </div>
                )}

                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <Input
                    placeholder="Ghi chú xác nhận cho khách (vd: Đã giữ bàn VIP tầng 2 + bóng bay sinh nhật)..."
                    className="h-8 text-xs"
                    value={draft}
                    onChange={(e) =>
                      setNoteDrafts((prev) => ({
                        ...prev,
                        [b.id]: e.target.value,
                      }))
                    }
                  />
                  <div className="flex shrink-0 flex-wrap gap-1.5">
                    {b.status === "PENDING" && (
                      <Button
                        size="sm"
                        className="h-8 gap-1 bg-emerald-600 text-xs text-white hover:bg-emerald-700"
                        disabled={updateMutation.isPending}
                        onClick={() =>
                          updateMutation.mutate({
                            id: b.id,
                            status: "CONFIRMED",
                            staff_note: draft,
                          })
                        }
                      >
                        <CheckCircle2 className="size-3.5" />
                        Xác nhận giữ bàn
                      </Button>
                    )}
                    {b.status === "CONFIRMED" && (
                      <Button
                        size="sm"
                        className="h-8 bg-blue-600 text-xs text-white hover:bg-blue-700"
                        disabled={updateMutation.isPending}
                        onClick={() =>
                          updateMutation.mutate({
                            id: b.id,
                            status: "ARRIVED",
                            staff_note: draft,
                          })
                        }
                      >
                        Khách đã đến
                      </Button>
                    )}
                    {b.status === "ARRIVED" && (
                      <Button
                        size="sm"
                        className="h-8 bg-stone-800 text-xs text-white hover:bg-stone-900"
                        disabled={updateMutation.isPending}
                        onClick={() =>
                          updateMutation.mutate({
                            id: b.id,
                            status: "COMPLETED",
                            staff_note: draft,
                          })
                        }
                      >
                        Hoàn thành
                      </Button>
                    )}
                    {b.status !== "CANCELLED" && b.status !== "COMPLETED" && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 border-red-300 text-xs text-red-600 hover:bg-red-50"
                        disabled={updateMutation.isPending}
                        onClick={() =>
                          updateMutation.mutate({
                            id: b.id,
                            status: "CANCELLED",
                            staff_note: draft,
                          })
                        }
                      >
                        Hủy lịch
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            )
          })
        )}
      </CardContent>
    </Card>
  )
}
