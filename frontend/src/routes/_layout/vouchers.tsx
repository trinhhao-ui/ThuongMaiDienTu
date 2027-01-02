import { useQuery } from "@tanstack/react-query"
import { createFileRoute, useNavigate } from "@tanstack/react-router"
import {
  CheckCircle2,
  Clock,
  Copy,
  Gift,
  Info,
  Sparkles,
  Tag,
  TicketPercent,
  Truck,
  XCircle,
} from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { api } from "@/lib/api"
import { formatVnd } from "@/lib/format"

export const Route = createFileRoute("/_layout/vouchers")({
  component: VoucherWalletPage,
  head: () => ({
    meta: [{ title: "Kho Voucher - UnoPizza" }],
  }),
})

interface WalletVoucherItem {
  voucher: {
    id: string
    code: string
    name?: string | null
    description?: string | null
    discount_type: "FIXED" | "PERCENT" | "FREESHIP"
    discount_value: number
    min_order_amount: number
    max_discount?: number | null
    usage_limit: number
    used_count: number
    unlimited_usage?: boolean
    max_uses_per_user: number
    valid_from: string
    valid_to: string
    no_expiry?: boolean
    is_stackable?: boolean
    target_audience?: string
    applicable_store_ids?: string[]
    applicable_categories?: string[]
    applicable_delivery_modes?: string[]
    voucher_source?: string
    restore_on_cancel?: boolean
  }
  status_bucket: "AVAILABLE" | "EXPIRING_SOON" | "USED" | "EXPIRED"
  used_by_me: number
  remaining_uses: number | null
  expires_in_hours?: number | null
  applicable_store_names?: string[]
}

interface WalletResponse {
  data: WalletVoucherItem[]
  counts: {
    ALL: number
    DISCOUNT: number
    FREESHIP: number
    EXPIRING_SOON: number
    USED: number
    EXPIRED: number
  }
}

type WalletTab =
  | "ALL"
  | "DISCOUNT"
  | "FREESHIP"
  | "EXPIRING_SOON"
  | "USED"
  | "EXPIRED"

const formatExpiry = (item: WalletVoucherItem) => {
  const v = item.voucher
  if (v.no_expiry) return "Không giới hạn thời gian"
  const end = new Date(v.valid_to)
  const diffMs = end.getTime() - Date.now()
  if (diffMs <= 0) {
    return `Đã hết hạn (${end.toLocaleDateString("vi-VN")})`
  }
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60))
  if (diffHours < 24) {
    return `Còn ${Math.max(1, diffHours)} giờ (${end.toLocaleDateString("vi-VN")})`
  }
  const diffDays = Math.ceil(diffHours / 24)
  return `Còn ${diffDays} ngày · HSD ${end.toLocaleDateString("vi-VN")}`
}

const isItemUsable = (item: WalletVoucherItem) =>
  item.status_bucket === "AVAILABLE" || item.status_bucket === "EXPIRING_SOON"

const statusLabel = (bucket: WalletVoucherItem["status_bucket"]) => {
  switch (bucket) {
    case "AVAILABLE":
      return "Còn hiệu lực"
    case "EXPIRING_SOON":
      return "Sắp hết hạn"
    case "USED":
      return "Đã sử dụng"
    case "EXPIRED":
      return "Đã hết hạn"
  }
}

const AUDIENCE_LABEL: Record<string, string> = {
  ALL: "Tất cả khách hàng",
  NEW_CUSTOMER: "Khách hàng mới",
  LOYAL: "Khách hàng thân thiết",
  SPECIFIC_USER: "Voucher cá nhân dành riêng cho bạn",
}

const SOURCE_LABEL: Record<string, string> = {
  CAMPAIGN: "Chiến dịch khuyến mãi",
  APOLOGY: "Voucher xin lỗi CSKH",
  APPRECIATION: "Voucher tri ân",
  LOYALTY: "Đổi điểm tích lũy",
}

function VoucherWalletPage() {
  const navigate = useNavigate()
  const [activeTab, setActiveTab] = useState<WalletTab>("ALL")
  const [selectedVoucher, setSelectedVoucher] =
    useState<WalletVoucherItem | null>(null)

  const walletQuery = useQuery({
    queryKey: ["voucher-wallet"],
    queryFn: async () => (await api.get<WalletResponse>("/vouchers/wallet")).data,
  })

  const allVouchers = walletQuery.data?.data ?? []
  const counts = walletQuery.data?.counts ?? {
    ALL: 0,
    DISCOUNT: 0,
    FREESHIP: 0,
    EXPIRING_SOON: 0,
    USED: 0,
    EXPIRED: 0,
  }

  const filtered = useMemo(() => {
    switch (activeTab) {
      case "ALL":
        return allVouchers.filter((item) => isItemUsable(item))
      case "DISCOUNT":
        return allVouchers.filter(
          (item) =>
            isItemUsable(item) && item.voucher.discount_type !== "FREESHIP",
        )
      case "FREESHIP":
        return allVouchers.filter(
          (item) =>
            isItemUsable(item) && item.voucher.discount_type === "FREESHIP",
        )
      case "EXPIRING_SOON":
        return allVouchers.filter(
          (item) => item.status_bucket === "EXPIRING_SOON",
        )
      case "USED":
        return allVouchers.filter((item) => item.status_bucket === "USED")
      case "EXPIRED":
        return allVouchers.filter((item) => item.status_bucket === "EXPIRED")
    }
  }, [allVouchers, activeTab])

  const handleCopy = (code: string) => {
    navigator.clipboard.writeText(code)
    toast.success(`Đã sao chép mã ${code}!`)
  }

  const handleUseNow = (item: WalletVoucherItem) => {
    if (!isItemUsable(item)) return
    sessionStorage.setItem("unopizza_apply_voucher_code", item.voucher.code)
    sessionStorage.setItem(
      "unopizza_apply_voucher_slot",
      item.voucher.discount_type === "FREESHIP" ? "SHIPPING" : "DISCOUNT",
    )
    toast.success(
      `Đã chọn mã ${item.voucher.code}. Đang chuyển tới trang thanh toán...`,
    )
    navigate({ to: "/checkout" })
  }

  const tabs: { id: WalletTab; label: string; count: number }[] = [
    {
      id: "ALL",
      label: "Tất cả còn hiệu lực",
      count: counts.DISCOUNT + counts.FREESHIP,
    },
    { id: "DISCOUNT", label: "Voucher giảm giá", count: counts.DISCOUNT },
    { id: "FREESHIP", label: "Voucher Freeship", count: counts.FREESHIP },
    { id: "EXPIRING_SOON", label: "Sắp hết hạn", count: counts.EXPIRING_SOON },
    { id: "USED", label: "Đã sử dụng", count: counts.USED },
    { id: "EXPIRED", label: "Đã hết hạn", count: counts.EXPIRED },
  ]

  return (
    <div className="space-y-6 pb-12">
      {/* Hero Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#2A1914] via-[#5E1A14] to-[#C83226] p-6 text-white shadow-lg sm:p-8">
        <div className="relative z-10 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold tracking-wide text-amber-200">
              <Sparkles className="size-3.5" />
              KẾT HỢP ĐỒNG THỜI VOUCHER GIẢM GIÁ + FREESHIP
            </div>
            <h1 className="font-display text-2xl font-extrabold tracking-tight sm:text-3xl">
              Kho Voucher UnoPizza
            </h1>
            <p className="max-w-xl text-sm text-amber-50/90">
              Lưu và sử dụng cùng lúc <strong>01 Voucher giảm giá món</strong> và{" "}
              <strong>01 Voucher Freeship</strong> tại bước thanh toán để tiết kiệm
              tối đa trên mỗi đơn pizza nướng củi.
            </p>
          </div>
          <Button
            className="shrink-0 bg-amber-400 font-bold text-[#2A1914] hover:bg-amber-300"
            onClick={() => navigate({ to: "/menu" })}
          >
            Đặt Pizza Ngay
          </Button>
        </div>
      </div>

      {/* 6 Tabs */}
      <div className="flex flex-wrap gap-2">
        {tabs.map((tab) => {
          const active = activeTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-xs font-semibold transition-all ${
                active
                  ? "border-[#C83226] bg-[#C83226] text-white shadow-sm"
                  : "border-[#E6D3BF] bg-white text-[#4A352A] hover:border-[#C83226]/60 hover:bg-[#FFF7EE]"
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                  active ? "bg-white/20 text-white" : "bg-[#F5E6D3] text-[#7A3520]"
                }`}
              >
                {tab.count}
              </span>
            </button>
          )
        })}
      </div>

      {/* Voucher Grid */}
      {walletQuery.isLoading ? (
        <div className="grid gap-4 md:grid-cols-2">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-40 animate-pulse rounded-xl border bg-muted/40"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center gap-3 py-14 text-center">
            <TicketPercent className="size-10 text-muted-foreground/60" />
            <div>
              <p className="font-semibold text-[#2A1914]">
                Chưa có voucher nào trong mục này
              </p>
              <p className="text-xs text-muted-foreground">
                Khám phá thực đơn hoặc theo dõi chương trình ưu đãi mới từ UnoPizza nhé!
              </p>
            </div>
            <Button
              variant="outline"
              onClick={() => setActiveTab("ALL")}
              className="mt-1"
            >
              Xem tất cả voucher còn hiệu lực
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filtered.map((item) => {
            const v = item.voucher
            const usable = isItemUsable(item)
            const isFreeship = v.discount_type === "FREESHIP"
            const isPersonal =
              v.target_audience === "SPECIFIC_USER" ||
              v.voucher_source === "APOLOGY" ||
              v.voucher_source === "APPRECIATION" ||
              v.voucher_source === "LOYALTY"

            return (
              <div
                key={v.id}
                className={`group relative flex overflow-hidden rounded-xl border bg-white shadow-sm transition-all ${
                  usable
                    ? "border-[#E6D3BF] hover:border-[#C83226]/70 hover:shadow-md"
                    : "border-slate-200 opacity-75 grayscale-[30%]"
                }`}
              >
                {/* Left Colored Ticket Stub */}
                <div
                  className={`flex w-28 shrink-0 flex-col items-center justify-center gap-1 p-3 text-center text-white sm:w-32 ${
                    !usable
                      ? "bg-slate-400"
                      : isFreeship
                        ? "bg-gradient-to-b from-emerald-600 to-teal-700"
                        : "bg-gradient-to-b from-[#C83226] to-[#8F1F17]"
                  }`}
                >
                  {isFreeship ? (
                    <Truck className="size-6 opacity-90" />
                  ) : isPersonal ? (
                    <Gift className="size-6 opacity-90" />
                  ) : (
                    <Tag className="size-6 opacity-90" />
                  )}
                  <span className="text-lg font-extrabold leading-tight">
                    {v.discount_type === "PERCENT"
                      ? `${v.discount_value}%`
                      : `${Math.round(v.discount_value / 1000)}K`}
                  </span>
                  <span className="text-[10px] font-semibold uppercase tracking-wider opacity-90">
                    {isFreeship ? "FREESHIP" : "GIẢM GIÁ"}
                  </span>
                </div>

                {/* Right Ticket Body */}
                <div className="flex flex-1 flex-col justify-between p-3.5 sm:p-4">
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-[#2A1914]">
                          {v.name || v.code}
                        </p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                          <span className="rounded bg-[#FFF4E5] px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#9A2E1F]">
                            {v.code}
                          </span>
                          {item.status_bucket === "EXPIRING_SOON" && (
                            <Badge className="bg-amber-500 text-[10px] text-white">
                              Sắp hết hạn
                            </Badge>
                          )}
                          {item.status_bucket === "USED" && (
                            <Badge variant="secondary" className="text-[10px]">
                              Đã sử dụng
                            </Badge>
                          )}
                          {item.status_bucket === "EXPIRED" && (
                            <Badge variant="destructive" className="text-[10px]">
                              Đã hết hạn
                            </Badge>
                          )}
                          {usable && v.is_stackable !== false && (
                            <Badge
                              variant="outline"
                              className="border-emerald-300 bg-emerald-50 text-[10px] text-emerald-700"
                            >
                              Kết hợp được
                            </Badge>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedVoucher(item)}
                        className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-[#2A1914]"
                        title="Xem điều kiện chi tiết"
                      >
                        <Info className="size-4" />
                      </button>
                    </div>

                    <div className="space-y-0.5 text-[11px] text-muted-foreground">
                      <p>
                        Đơn tối thiểu:{" "}
                        <strong className="text-[#2A1914]">
                          {v.min_order_amount > 0
                            ? formatVnd(v.min_order_amount)
                            : "Không giới hạn"}
                        </strong>
                        {v.max_discount ? (
                          <> · Giảm tối đa {formatVnd(v.max_discount)}</>
                        ) : null}
                      </p>
                      <p className="flex items-center gap-1">
                        <Clock className="size-3 shrink-0" />
                        <span>{formatExpiry(item)}</span>
                      </p>
                      {!v.unlimited_usage && item.remaining_uses !== null && (
                        <p>
                          Còn lại:{" "}
                          <strong className="text-[#C83226]">
                            {item.remaining_uses} lượt
                          </strong>{" "}
                          (Bạn đã dùng {item.used_by_me}/{v.max_uses_per_user})
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="mt-3 flex items-center justify-end gap-2 border-t border-dashed pt-2.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 gap-1 text-xs"
                      onClick={() => handleCopy(v.code)}
                    >
                      <Copy className="size-3" />
                      Sao chép
                    </Button>
                    {usable ? (
                      <Button
                        type="button"
                        size="sm"
                        className="h-7 bg-[#C83226] text-xs font-semibold text-white hover:bg-[#A8271D]"
                        onClick={() => handleUseNow(item)}
                      >
                        Sử dụng ngay
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled
                        className="h-7 text-xs"
                      >
                        {statusLabel(item.status_bucket)}
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Detail Modal */}
      <Dialog
        open={Boolean(selectedVoucher)}
        onOpenChange={(open) => {
          if (!open) setSelectedVoucher(null)
        }}
      >
        <DialogContent className="sm:max-w-md">
          {selectedVoucher && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-[#2A1914]">
                  <TicketPercent className="size-5 text-[#C83226]" />
                  {selectedVoucher.voucher.name || selectedVoucher.voucher.code}
                </DialogTitle>
                <DialogDescription>
                  Mã ưu đãi:{" "}
                  <strong className="font-mono text-[#C83226]">
                    {selectedVoucher.voucher.code}
                  </strong>
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-3 text-sm">
                {selectedVoucher.voucher.description && (
                  <p className="rounded-lg bg-[#FFF8F0] p-3 text-xs text-[#4A352A]">
                    {selectedVoucher.voucher.description}
                  </p>
                )}

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-md border p-2.5">
                    <p className="text-muted-foreground">Giá trị ưu đãi</p>
                    <p className="mt-0.5 font-bold text-[#C83226]">
                      {selectedVoucher.voucher.discount_type === "PERCENT"
                        ? `Giảm ${selectedVoucher.voucher.discount_value}%`
                        : selectedVoucher.voucher.discount_type === "FREESHIP"
                          ? `Freeship tới ${formatVnd(selectedVoucher.voucher.discount_value)}`
                          : `Giảm ${formatVnd(selectedVoucher.voucher.discount_value)}`}
                    </p>
                  </div>
                  <div className="rounded-md border p-2.5">
                    <p className="text-muted-foreground">Đơn tối thiểu</p>
                    <p className="mt-0.5 font-bold">
                      {selectedVoucher.voucher.min_order_amount > 0
                        ? formatVnd(selectedVoucher.voucher.min_order_amount)
                        : "0đ (Không giới hạn)"}
                    </p>
                  </div>
                  <div className="rounded-md border p-2.5">
                    <p className="text-muted-foreground">Giảm tối đa</p>
                    <p className="mt-0.5 font-bold">
                      {selectedVoucher.voucher.max_discount
                        ? formatVnd(selectedVoucher.voucher.max_discount)
                        : "Không giới hạn"}
                    </p>
                  </div>
                  <div className="rounded-md border p-2.5">
                    <p className="text-muted-foreground">Kết hợp mã khác</p>
                    <p className="mt-0.5 font-bold">
                      {selectedVoucher.voucher.is_stackable !== false
                        ? "Có (Giảm giá + Freeship)"
                        : "Không kết hợp"}
                    </p>
                  </div>
                </div>

                <div className="space-y-1.5 rounded-lg border bg-muted/20 p-3 text-xs">
                  <p>
                    <strong>Đối tượng:</strong>{" "}
                    {AUDIENCE_LABEL[
                      selectedVoucher.voucher.target_audience ?? "ALL"
                    ] ?? selectedVoucher.voucher.target_audience}
                  </p>
                  <p>
                    <strong>Nguồn phát hành:</strong>{" "}
                    {SOURCE_LABEL[
                      selectedVoucher.voucher.voucher_source ?? "CAMPAIGN"
                    ] ?? selectedVoucher.voucher.voucher_source}
                  </p>
                  <p>
                    <strong>Thời hạn:</strong> {formatExpiry(selectedVoucher)}
                  </p>
                  <p>
                    <strong>Lượt dùng của bạn:</strong>{" "}
                    {selectedVoucher.used_by_me} /{" "}
                    {selectedVoucher.voucher.max_uses_per_user} lượt
                  </p>
                  <p>
                    <strong>Chi nhánh áp dụng:</strong>{" "}
                    {selectedVoucher.applicable_store_names &&
                    selectedVoucher.applicable_store_names.length > 0
                      ? selectedVoucher.applicable_store_names.join(", ")
                      : "Tất cả chi nhánh UnoPizza"}
                  </p>
                  <p>
                    <strong>Hoàn lượt khi hủy đơn:</strong>{" "}
                    {selectedVoucher.voucher.restore_on_cancel !== false
                      ? "Có hoàn lại lượt dùng"
                      : "Không hoàn lượt"}
                  </p>
                  <p className="flex items-center gap-1 pt-1 font-semibold">
                    {isItemUsable(selectedVoucher) ? (
                      <>
                        <CheckCircle2 className="size-3.5 text-emerald-600" />
                        <span className="text-emerald-700">
                          Trạng thái:{" "}
                          {statusLabel(selectedVoucher.status_bucket)}
                        </span>
                      </>
                    ) : (
                      <>
                        <XCircle className="size-3.5 text-destructive" />
                        <span className="text-destructive">
                          Trạng thái:{" "}
                          {statusLabel(selectedVoucher.status_bucket)}
                        </span>
                      </>
                    )}
                  </p>
                </div>
              </div>

              <DialogFooter className="gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => handleCopy(selectedVoucher.voucher.code)}
                >
                  <Copy className="mr-1.5 size-3.5" />
                  Sao chép mã
                </Button>
                {isItemUsable(selectedVoucher) && (
                  <Button
                    type="button"
                    className="bg-[#C83226] text-white hover:bg-[#A8271D]"
                    onClick={() => {
                      const item = selectedVoucher
                      setSelectedVoucher(null)
                      handleUseNow(item)
                    }}
                  >
                    Sử dụng ngay
                  </Button>
                )}
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
