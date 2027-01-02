import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { createFileRoute, Link } from "@tanstack/react-router"
import {
  Clock,
  HeadphonesIcon,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  Search,
  Send,
  Store,
  Truck,
  UtensilsCrossed,
} from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import { EngagementService } from "@/client"
import { openSupportChat } from "@/components/Support/SupportChatWidget"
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
import { Label } from "@/components/ui/label"
import { isLoggedIn } from "@/hooks/useAuth"
import { formatDateTime } from "@/lib/format"

export const Route = createFileRoute("/_layout/support")({
  component: SupportPage,
  head: () => ({
    meta: [{ title: "Hỗ trợ, Khiếu nại & Liên hệ - UnoPizza" }],
  }),
})

interface SupportTicketItem {
  id: string
  guest_name?: string | null
  guest_phone?: string | null
  channel?: string
  branch_name?: string | null
  order_code?: string | null
  issue_type: string
  description: string
  status: string
  resolution_note?: string | null
  created_at: string
}

const EXPERIENCE_CHANNELS = [
  {
    key: "DINE_IN",
    label: "Ăn tại tiệm",
    icon: UtensilsCrossed,
  },
  {
    key: "DELIVERY",
    label: "Giao hàng tận nơi",
    icon: Truck,
  },
  {
    key: "TAKEAWAY",
    label: "Mua mang về",
    icon: Store,
  },
  {
    key: "GENERAL",
    label: "Tư vấn / Góp ý",
    icon: MessageCircle,
  },
]

const ISSUE_TYPES = [
  { key: "DINE_IN_SERVICE", label: "Chất lượng phục vụ / không gian tại tiệm" },
  { key: "QUALITY", label: "Vấn đề chất lượng món ăn / bánh nguội" },
  { key: "WRONG_ITEM", label: "Giao hoặc phục vụ sai món" },
  { key: "MISSING_ITEM", label: "Thiếu sản phẩm / topping" },
  { key: "LATE_DELIVERY", label: "Giao hàng chậm" },
  { key: "DAMAGED_FOOD", label: "Bánh bị biến dạng khi giao" },
  { key: "PAYMENT", label: "Vấn đề hóa đơn / thanh toán / hoàn tiền" },
  { key: "OTHER", label: "Yêu cầu hỗ trợ hoặc góp ý khác" },
]

const ISSUE_LABEL_MAP: Record<string, string> = Object.fromEntries(
  ISSUE_TYPES.map((t) => [t.key, t.label]),
)

const CHANNEL_LABEL_MAP: Record<string, string> = {
  DINE_IN: "Ăn tại tiệm",
  DELIVERY: "Giao hàng",
  TAKEAWAY: "Mua mang về",
  GENERAL: "Tư vấn chung",
}

const STATUS_LABEL_MAP: Record<string, string> = {
  OPEN: "Mới tiếp nhận",
  IN_PROGRESS: "Đang xử lý",
  RESOLVED: "Đã giải quyết",
  REJECTED: "Đã đóng",
}

function SupportPage() {
  const loggedIn = isLoggedIn()
  const queryClient = useQueryClient()

  const [channel, setChannel] = useState("DINE_IN")
  const [branchName, setBranchName] = useState("")
  const [guestName, setGuestName] = useState("")
  const [guestPhone, setGuestPhone] = useState("")
  const [guestEmail, setGuestEmail] = useState("")
  const [orderCode, setOrderCode] = useState("")
  const [issueType, setIssueType] = useState("QUALITY")
  const [description, setDescription] = useState("")
  const [evidenceUrl, setEvidenceUrl] = useState("")

  // Guest ticket history (submitted in this session + lookup by phone)
  const [lookupPhone, setLookupPhone] = useState("")
  const [searchedPhone, setSearchedPhone] = useState("")
  const [recentGuestTickets, setRecentGuestTickets] = useState<SupportTicketItem[]>(
    [],
  )

  const storesQuery = useQuery({
    queryKey: ["public-stores-support"],
    queryFn: async (): Promise<{
      data: Array<{ id: string; name: string }>
    }> => {
      const res = await fetch("/api/v1/stores")
      if (!res.ok) return { data: [] }
      return res.json()
    },
  })

  const ticketsQuery = useQuery({
    queryKey: ["my-support-tickets"],
    queryFn: async () => (await EngagementService.listSupportTickets()).data,
    enabled: loggedIn,
  })

  const guestLookupQuery = useQuery({
    queryKey: ["guest-support-tickets", searchedPhone],
    queryFn: async (): Promise<{ data: SupportTicketItem[]; count: number }> => {
      const res = await fetch(
        `/api/v1/support/tickets/lookup?phone=${encodeURIComponent(searchedPhone)}`,
      )
      if (!res.ok) {
        throw new Error("Không thể tra cứu số điện thoại này")
      }
      return res.json()
    },
    enabled: !loggedIn && searchedPhone.length >= 8,
  })

  const createMutation = useMutation({
    mutationFn: async (): Promise<SupportTicketItem> => {
      const token = localStorage.getItem("access_token")
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      }
      if (token) {
        headers.Authorization = `Bearer ${token}`
      }
      const res = await fetch("/api/v1/support/tickets", {
        method: "POST",
        headers,
        body: JSON.stringify({
          guest_name: guestName.trim() || undefined,
          guest_phone: guestPhone.trim() || undefined,
          guest_email: guestEmail.trim() || undefined,
          channel,
          branch_name: branchName.trim() || undefined,
          order_code: orderCode.trim() || undefined,
          issue_type: issueType,
          description: description.trim(),
          evidence_url: evidenceUrl.trim() || undefined,
        }),
      })
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}))
        throw new Error(
          typeof errData?.detail === "string"
            ? errData.detail
            : "Vui lòng kiểm tra lại thông tin và mô tả tối thiểu 5 ký tự.",
        )
      }
      return res.json()
    },
    onSuccess: (created) => {
      toast.success(
        "Đã gửi yêu cầu hỗ trợ thành công! Bộ phận CSKH UnoPizza sẽ liên hệ sớm nhất.",
      )
      setOrderCode("")
      setDescription("")
      setEvidenceUrl("")
      if (loggedIn) {
        queryClient.invalidateQueries({ queryKey: ["my-support-tickets"] })
        queryClient.invalidateQueries({ queryKey: ["notifications"] })
      } else {
        setRecentGuestTickets((prev) => [created, ...prev])
        if (guestPhone.trim().length >= 8) {
          setLookupPhone(guestPhone.trim())
          setSearchedPhone(guestPhone.trim())
          queryClient.invalidateQueries({
            queryKey: ["guest-support-tickets"],
          })
        }
      }
    },
    onError: (err: Error) => {
      toast.error(err.message || "Không thể gửi yêu cầu hỗ trợ.")
    },
  })

  const displayedTickets: SupportTicketItem[] = loggedIn
    ? ((ticketsQuery.data?.data ?? []) as unknown as SupportTicketItem[])
    : (() => {
        const fetched = guestLookupQuery.data?.data ?? []
        const seen = new Set(fetched.map((t) => t.id))
        const merged = [...fetched]
        for (const t of recentGuestTickets) {
          if (!seen.has(t.id)) merged.unshift(t)
        }
        return merged
      })()

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <div className="flex flex-col gap-4 rounded-2xl bg-gradient-to-r from-[#922820] via-[#D9362B] to-[#C2410C] p-6 text-white shadow-md sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2.5 text-2xl font-extrabold tracking-tight">
            <HeadphonesIcon className="size-6" />
            Trung Tâm Hỗ Trợ &amp; Khiếu Nại Khách Hàng
          </h1>
          <p className="mt-1.5 text-sm text-red-50/95">
            Gửi phiếu hỗ trợ / khiếu nại chính thức (có mã theo dõi,{" "}
            <strong>không cần đăng nhập</strong>) bên dưới, hoặc mở Chat trực
            tuyến nếu cần hỏi nhanh AI / nhân viên trực ca.
          </p>
        </div>
        <Button
          type="button"
          className="shrink-0 gap-2 bg-white font-bold text-[#922820] hover:bg-amber-50"
          onClick={() => openSupportChat({ mode: "STAFF" })}
        >
          <MessageCircle className="size-4" />
          Chat trực tuyến ngay
        </Button>
      </div>

      {!loggedIn && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300/60 bg-amber-50/80 px-4 py-3 text-sm text-stone-800 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-100">
          <span>
            Bạn có thể gửi yêu cầu trực tiếp bên dưới mà{" "}
            <strong>không cần tài khoản</strong>. Đã có tài khoản UnoPizza?
          </span>
          <Button
            asChild
            size="sm"
            variant="outline"
            className="border-amber-400 bg-white text-stone-900 hover:bg-amber-100"
          >
            <Link to="/login">Đăng nhập để đồng bộ lịch sử</Link>
          </Button>
        </div>
      )}

      <Card className="border-stone-200/90 shadow-sm">
        <CardHeader>
          <CardTitle className="text-lg">Gửi yêu cầu hỗ trợ / góp ý</CardTitle>
          <CardDescription>
            Chọn hình thức trải nghiệm và mô tả vấn đề để chi nhánh hoặc bộ phận
            CSKH xử lý kịp thời
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              createMutation.mutate()
            }}
            className="space-y-5"
          >
            <div className="space-y-2">
              <Label>Bạn cần hỗ trợ cho hình thức nào?</Label>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {EXPERIENCE_CHANNELS.map((ch) => {
                  const Icon = ch.icon
                  const active = channel === ch.key
                  return (
                    <button
                      key={ch.key}
                      type="button"
                      onClick={() => setChannel(ch.key)}
                      className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-semibold transition-all ${
                        active
                          ? "border-[#D9362B] bg-[#D9362B]/10 text-[#922820] shadow-xs ring-1 ring-[#D9362B]"
                          : "border-stone-200 bg-background text-stone-700 hover:border-stone-300 hover:bg-stone-50"
                      }`}
                    >
                      <Icon className="size-4 shrink-0" />
                      <span>{ch.label}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            {!loggedIn && (
              <div className="grid gap-4 rounded-xl border border-stone-200 bg-stone-50/70 p-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label>
                    Họ tên của bạn <span className="text-red-600">*</span>
                  </Label>
                  <Input
                    required
                    placeholder="Vd: Nguyễn Văn A"
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>
                    Số điện thoại liên hệ <span className="text-red-600">*</span>
                  </Label>
                  <Input
                    required
                    type="tel"
                    placeholder="Vd: 0901234567"
                    value={guestPhone}
                    onChange={(e) => setGuestPhone(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Email (tùy chọn)</Label>
                  <Input
                    type="email"
                    placeholder="email@example.com"
                    value={guestEmail}
                    onChange={(e) => setGuestEmail(e.target.value)}
                  />
                </div>
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label>
                  Chi nhánh UnoPizza{" "}
                  {channel === "DINE_IN" || channel === "TAKEAWAY"
                    ? "(khuyên chọn)"
                    : "(tùy chọn)"}
                </Label>
                <select
                  className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                  value={branchName}
                  onChange={(e) => setBranchName(e.target.value)}
                >
                  <option value="">-- Chọn chi nhánh --</option>
                  {(storesQuery.data?.data ?? []).map((st) => (
                    <option key={st.id} value={st.name}>
                      {st.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label>Mã đơn hàng / Số hóa đơn (nếu có)</Label>
                <Input
                  placeholder="Vd: UNO20261227..."
                  value={orderCode}
                  onChange={(e) => setOrderCode(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Loại vấn đề</Label>
                <select
                  className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                  value={issueType}
                  onChange={(e) => setIssueType(e.target.value)}
                >
                  {ISSUE_TYPES.map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>
                Mô tả chi tiết <span className="text-red-600">*</span>
              </Label>
              <textarea
                required
                minLength={5}
                rows={4}
                className="w-full rounded-md border bg-background p-3 text-sm"
                placeholder="Mô tả tình trạng bánh, số bàn (nếu ăn tại tiệm), thời gian trải nghiệm hoặc vấn đề cần hỗ trợ..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label>Link ảnh / video minh chứng (tùy chọn)</Label>
              <Input
                placeholder="https://..."
                value={evidenceUrl}
                onChange={(e) => setEvidenceUrl(e.target.value)}
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="submit"
                disabled={createMutation.isPending}
                className="gap-1.5 bg-[#D9362B] px-6 text-white hover:bg-[#B4271D]"
              >
                <Send className="size-4" />
                {createMutation.isPending ? "Đang gửi..." : "Gửi yêu cầu hỗ trợ"}
              </Button>
              <span className="text-xs text-muted-foreground">
                Hoặc nhấn nút <strong>UnoPizza Support</strong> ở góc phải dưới để
                chat ngay với Trợ lý AI / Nhân viên trực tuyến.
              </span>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card className="border-stone-200/90 shadow-sm">
        <CardHeader>
          <CardTitle className="text-base">
            {loggedIn
              ? `Lịch sử yêu cầu hỗ trợ (${displayedTickets.length})`
              : "Tra cứu yêu cầu đã gửi (không cần đăng nhập)"}
          </CardTitle>
          {!loggedIn && (
            <CardDescription>
              Nhập số điện thoại bạn đã dùng khi gửi yêu cầu để xem trạng thái xử
              lý và phản hồi từ CSKH UnoPizza
            </CardDescription>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          {!loggedIn && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const clean = lookupPhone.trim()
                if (clean.length < 8) {
                  toast.error("Vui lòng nhập số điện thoại tối thiểu 8 chữ số")
                  return
                }
                setSearchedPhone(clean)
              }}
              className="flex flex-wrap gap-2"
            >
              <Input
                type="tel"
                placeholder="Nhập số điện thoại đã gửi yêu cầu (vd: 0901234567)"
                className="max-w-sm"
                value={lookupPhone}
                onChange={(e) => setLookupPhone(e.target.value)}
              />
              <Button type="submit" variant="secondary" className="gap-1.5">
                <Search className="size-4" />
                Tra cứu
              </Button>
            </form>
          )}

          {displayedTickets.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {loggedIn
                ? "Bạn chưa gửi yêu cầu hỗ trợ nào."
                : searchedPhone
                  ? `Không tìm thấy yêu cầu nào gắn với số điện thoại ${searchedPhone}.`
                  : "Các yêu cầu bạn vừa gửi hoặc tra cứu theo số điện thoại sẽ hiển thị tại đây."}
            </p>
          ) : (
            displayedTickets.map((t) => (
              <div key={t.id} className="rounded-xl border p-3.5 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 font-bold">
                    <span>{ISSUE_LABEL_MAP[t.issue_type] ?? t.issue_type}</span>
                    {t.channel && (
                      <Badge variant="secondary" className="text-xs font-medium">
                        {CHANNEL_LABEL_MAP[t.channel] ?? t.channel}
                      </Badge>
                    )}
                    {t.branch_name && (
                      <Badge variant="outline" className="text-xs">
                        {t.branch_name}
                      </Badge>
                    )}
                    {t.order_code && (
                      <Badge variant="outline" className="font-mono text-xs">
                        {t.order_code}
                      </Badge>
                    )}
                  </div>
                  <Badge
                    className={
                      t.status === "RESOLVED"
                        ? "bg-emerald-600 text-white"
                        : t.status === "REJECTED"
                          ? "bg-destructive text-white"
                          : "bg-amber-500 text-stone-950"
                    }
                  >
                    {STATUS_LABEL_MAP[t.status] ?? t.status}
                  </Badge>
                </div>
                <p className="mt-1.5 text-muted-foreground">{t.description}</p>
                {t.resolution_note && (
                  <p className="mt-2 rounded-lg bg-emerald-50 p-2 text-xs text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                    <strong>Phản hồi CSKH:</strong> {t.resolution_note}
                  </p>
                )}
                <p className="mt-1.5 text-[11px] text-muted-foreground">
                  Gửi lúc {formatDateTime(t.created_at)}
                  {t.guest_name ? ` · ${t.guest_name}` : ""}
                </p>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* Hệ thống Chi nhánh & Thông tin Liên hệ UnoPizza (gộp từ /contact) */}
      <Card className="border-[#E6D8C5] bg-[#FFFDF9]">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg text-[#241B18]">
            <MapPin className="size-5 text-[#D9362B]" />
            Hệ thống Chi nhánh &amp; Hotline Liên hệ UnoPizza
          </CardTitle>
          <CardDescription>
            Email CSKH: <strong>hello@unopizza.vn</strong> · Hotline tổng đài:{" "}
            <strong>1900 6868</strong>
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {(storesQuery.data?.data ?? []).map((st) => {
            const raw = st as unknown as {
              id: string
              name: string
              address?: string
              district?: string
              phone?: string
              open_time?: string
              close_time?: string
            }
            return (
              <div
                key={raw.id}
                className="space-y-1.5 rounded-xl border border-[#E6D8C5] bg-white p-3.5 text-xs text-stone-600"
              >
                <p className="font-display text-sm font-extrabold text-[#241B18]">
                  {raw.name}
                </p>
                {raw.address && (
                  <p className="flex items-start gap-1.5">
                    <MapPin className="mt-0.5 size-3.5 shrink-0 text-[#D9362B]" />
                    <span>
                      {raw.address}
                      {raw.district ? `, ${raw.district}` : ""}
                    </span>
                  </p>
                )}
                <p className="flex items-center gap-1.5">
                  <Phone className="size-3.5 shrink-0 text-[#D9362B]" />
                  <span>{raw.phone || "1900 6868"}</span>
                </p>
                <p className="flex items-center gap-1.5">
                  <Clock className="size-3.5 shrink-0 text-[#D9362B]" />
                  <span>
                    {(raw.open_time || "09:00").slice(0, 5)} –{" "}
                    {(raw.close_time || "22:30").slice(0, 5)} hàng ngày
                  </span>
                </p>
              </div>
            )
          })}
          <div className="flex items-center gap-3 rounded-xl border border-[#E6D8C5] bg-[#FCECE8] p-3.5 text-xs text-[#3B261D] sm:col-span-2 lg:col-span-3">
            <Mail className="size-5 shrink-0 text-[#D9362B]" />
            <span>
              <strong>Liên hệ hợp tác / đặt tiệc số lượng lớn:</strong>{" "}
              hello@unopizza.vn · Hotline CSKH: <strong>1900 6868</strong> (phản
              hồi trong vòng 15 phút).
            </span>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
