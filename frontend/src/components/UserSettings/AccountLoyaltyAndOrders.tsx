import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Link, useNavigate } from "@tanstack/react-router"
import { AxiosError } from "axios"
import {
  ArrowRight,
  Award,
  Copy,
  History,
  Pizza,
  ReceiptText,
  RotateCcw,
  Share2,
  TicketPercent,
} from "lucide-react"
import { toast } from "sonner"

import {
  type LoyaltySummaryPublic,
  type OrderPublic,
  OrdersService,
} from "@/client"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { formatDateTime, formatVnd } from "@/lib/format"

interface UsableVoucherPreview {
  code: string
  name?: string | null
  discount_type: string
  discount_value: number
}

interface AccountLoyaltyAndOrdersProps {
  loyalty?: LoyaltySummaryPublic
  orders: OrderPublic[]
  usableVouchers: UsableVoucherPreview[]
}

const ORDER_STATUS_META: Record<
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

export function AccountLoyaltyAndOrders({
  loyalty,
  orders,
  usableVouchers,
}: AccountLoyaltyAndOrdersProps) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  const reorderMutation = useMutation({
    mutationFn: (subOrderId: string) =>
      OrdersService.reorderSubOrder({ path: { sub_order_id: subOrderId } }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["cart"] })
      const data = res.data
      if (data.added_count === 0) {
        toast.error("Các món trong đơn cũ hiện không còn khả dụng")
        return
      }
      toast.success(`Đã thêm lại ${data.added_count} món vào giỏ hàng!`)
      navigate({ to: "/checkout", search: { type: data.cart_type } })
    },
    onError: (err) => {
      const detail =
        err instanceof AxiosError
          ? (err.response?.data as { detail?: string })?.detail
          : undefined
      toast.error(detail || "Đặt lại đơn thất bại")
    },
  })

  const progressPct =
    loyalty?.next_tier_spend && loyalty.next_tier_spend > 0
      ? Math.min(
          100,
          Math.round(
            (loyalty.total_completed_spend / loyalty.next_tier_spend) * 100,
          ),
        )
      : 100

  const recentOrders = orders.slice(0, 4)

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Loyalty Program Showcase */}
      <Card className="border-[#E6D3BF] bg-white shadow-sm lg:col-span-5">
        <CardHeader className="border-b border-[#F3E5D5] pb-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex size-10 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 text-[#29211D] shadow-sm">
                <Award className="size-5" />
              </div>
              <div>
                <CardTitle className="text-base font-bold text-[#29211D]">
                  Quyền lợi thành viên
                </CardTitle>
                <CardDescription className="text-xs">
                  UnoPizza Rewards · Tích điểm đổi voucher
                </CardDescription>
              </div>
            </div>
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="gap-1 text-xs font-bold text-[#D9362B] hover:bg-[#FFF4E5] hover:text-[#B4271D]"
            >
              <Link to="/loyalty">
                Đổi điểm
                <ArrowRight className="size-3.5" />
              </Link>
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-4 pt-5">
          {/* Tier Card */}
          <div className="rounded-2xl bg-gradient-to-br from-[#241B18] via-[#4A1C16] to-[#922820] p-4 text-white shadow-md">
            <div className="flex items-center justify-between gap-2">
              <Badge className="bg-amber-400 font-extrabold text-[#241B18] hover:bg-amber-400">
                {loyalty?.tier_label ?? "Thành viên Mới"}
              </Badge>
              <span className="text-xs text-amber-100/90">
                {loyalty?.completed_orders_count ?? 0} đơn hoàn thành
              </span>
            </div>
            <p className="mt-3 text-2xl font-black tracking-tight">
              {(loyalty?.points_balance ?? 0).toLocaleString("vi-VN")}{" "}
              <span className="text-sm font-semibold text-amber-200">
                điểm thưởng
              </span>
            </p>
            <div className="mt-3 space-y-1.5">
              <div className="flex justify-between text-[11px] text-amber-100/90">
                <span>Tiến độ lên hạng tiếp theo</span>
                <span className="font-bold">
                  {loyalty?.next_tier_spend
                    ? `${formatVnd(loyalty.total_completed_spend)} / ${formatVnd(loyalty.next_tier_spend)}`
                    : "Hạng cao nhất"}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/20">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-amber-300 to-orange-400 transition-all duration-500"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            {loyalty?.referral_code && (
              <div className="mt-3 flex items-center justify-between rounded-xl border border-white/15 bg-black/25 px-3 py-2">
                <div className="flex items-center gap-1.5 text-xs">
                  <Share2 className="size-3.5 text-amber-300" />
                  <span className="text-amber-100/80">Mã giới thiệu:</span>
                  <span className="font-mono font-bold text-white">
                    {loyalty.referral_code}
                  </span>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-6 px-2 text-[11px] text-amber-200 hover:bg-white/10 hover:text-white"
                  onClick={() => {
                    navigator.clipboard?.writeText(loyalty.referral_code)
                    toast.success("Đã sao chép mã giới thiệu!")
                  }}
                >
                  <Copy className="mr-1 size-3" />
                  Chép
                </Button>
              </div>
            )}
          </div>

          {/* Usable Vouchers Quick Strip */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="flex items-center gap-1.5 text-xs font-bold text-[#29211D]">
                <TicketPercent className="size-4 text-[#D9362B]" />
                Voucher đang có ({usableVouchers.length})
              </p>
              <Link
                to="/vouchers"
                className="text-xs font-semibold text-[#D9362B] hover:underline"
              >
                Mở Kho Voucher →
              </Link>
            </div>
            {usableVouchers.length === 0 ? (
              <p className="rounded-xl border border-dashed p-3 text-center text-xs text-muted-foreground">
                Chưa có voucher khả dụng.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {usableVouchers.slice(0, 4).map((v) => (
                  <Link
                    key={v.code}
                    to="/vouchers"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6D3BF] bg-[#FFF8F0] px-2.5 py-1.5 text-xs transition hover:border-[#D9362B]"
                  >
                    <span className="font-mono font-bold text-[#D9362B]">
                      {v.code}
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      {v.discount_type === "PERCENT"
                        ? `-${v.discount_value}%`
                        : v.discount_type === "FREESHIP"
                          ? "Freeship"
                          : `-${Math.round(v.discount_value / 1000)}K`}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </div>

          {/* Recent Points History */}
          <div className="space-y-2">
            <p className="flex items-center gap-1.5 text-xs font-bold text-[#29211D]">
              <History className="size-4 text-[#C99A56]" />
              Lịch sử tích &amp; đổi điểm gần đây
            </p>
            {(loyalty?.transactions ?? []).length === 0 ? (
              <p className="rounded-xl border border-dashed p-3 text-center text-xs text-muted-foreground">
                Đặt đơn Pizza đầu tiên để bắt đầu tích điểm thưởng (1 điểm /
                10.000đ).
              </p>
            ) : (
              <div className="space-y-1.5">
                {(loyalty?.transactions ?? []).slice(0, 4).map((tx) => (
                  <div
                    key={tx.id}
                    className="flex items-center justify-between rounded-xl border border-[#F3E5D5] bg-[#FFFBF7] px-3 py-2 text-xs"
                  >
                    <div className="min-w-0 pr-2">
                      <p className="truncate font-semibold text-[#29211D]">
                        {tx.reason}
                      </p>
                      <p className="text-[10.5px] text-muted-foreground">
                        {tx.created_at ? formatDateTime(tx.created_at) : ""}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 font-bold ${
                        tx.points_delta >= 0
                          ? "text-emerald-600"
                          : "text-[#D9362B]"
                      }`}
                    >
                      {tx.points_delta >= 0 ? "+" : ""}
                      {tx.points_delta} điểm
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Recent Orders Showcase */}
      <Card className="border-[#E6D3BF] bg-white shadow-sm lg:col-span-7">
        <CardHeader className="border-b border-[#F3E5D5] pb-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex size-10 items-center justify-center rounded-xl bg-[#FFF4E5] text-[#D9362B]">
                <ReceiptText className="size-5" />
              </div>
              <div>
                <CardTitle className="text-base font-bold text-[#29211D]">
                  Đơn hàng gần đây
                </CardTitle>
                <CardDescription className="text-xs">
                  Theo dõi trạng thái &amp; đặt lại các món Pizza bạn yêu thích
                </CardDescription>
              </div>
            </div>
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="gap-1 text-xs font-bold text-[#D9362B] hover:bg-[#FFF4E5] hover:text-[#B4271D]"
            >
              <Link to="/orders">
                Xem tất cả ({orders.length})
                <ArrowRight className="size-3.5" />
              </Link>
            </Button>
          </div>
        </CardHeader>

        <CardContent className="pt-5">
          {recentOrders.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed border-[#E6D3BF] bg-[#FFFBF7] py-12 text-center">
              <Pizza className="size-10 text-[#D9362B]/60" />
              <p className="text-sm font-bold text-[#29211D]">
                Bạn chưa có đơn hàng nào
              </p>
              <p className="max-w-xs text-xs text-muted-foreground">
                Khám phá thực đơn Pizza nướng củi thủ công &amp; nhận ngay ưu
                đãi thành viên mới.
              </p>
              <Button
                asChild
                size="sm"
                className="mt-1 bg-[#D9362B] font-bold text-white hover:bg-[#B4271D]"
              >
                <Link to="/menu">Đặt Pizza ngay</Link>
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              {recentOrders.map((order) => {
                const firstSub = order.sub_orders?.[0]
                const firstItem = firstSub?.items?.[0]
                const itemCount =
                  order.sub_orders?.reduce(
                    (sum, so) =>
                      sum +
                      (so.items?.reduce((s2, i) => s2 + i.quantity, 0) ?? 0),
                    0,
                  ) ?? 0
                const statusKey = firstSub?.status ?? "PENDING"
                const statusBadge =
                  ORDER_STATUS_META[statusKey] ?? ORDER_STATUS_META.PENDING
                const canReorder = Boolean(firstSub?.id)

                return (
                  <div
                    key={order.id}
                    className="flex flex-col gap-3 rounded-2xl border border-[#EFE1D1] bg-[#FFFDFB] p-4 transition-all hover:border-[#D9362B]/50 hover:shadow-sm sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <div className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#FFF4E5] to-[#FDE4CF] text-[#D9362B]">
                        <Pizza className="size-6" />
                      </div>
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-xs font-extrabold text-[#29211D]">
                            {order.payment_txn_ref}
                          </span>
                          <Badge
                            variant="outline"
                            className={`text-[10.5px] font-bold ${statusBadge.className}`}
                          >
                            {statusBadge.label}
                          </Badge>
                        </div>
                        <p className="truncate text-sm font-bold text-[#29211D]">
                          {firstItem?.product_name_snapshot ?? "Đơn hàng UnoPizza"}
                          {itemCount > 1 ? ` (+${itemCount - 1} món)` : ""}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {formatDateTime(order.created_at)}
                          {firstSub?.store_name
                            ? ` · ${firstSub.store_name}`
                            : ""}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center justify-between gap-3 border-t border-dashed pt-2.5 sm:flex-col sm:items-end sm:border-t-0 sm:pt-0">
                      <p className="text-base font-extrabold text-[#D9362B]">
                        {formatVnd(order.grand_total)}
                      </p>
                      <div className="flex items-center gap-1.5">
                        <Button
                          asChild
                          size="sm"
                          variant="outline"
                          className="h-7 px-2.5 text-xs"
                        >
                          <Link to="/orders">Xem chi tiết</Link>
                        </Button>
                        {canReorder && firstSub && (
                          <Button
                            type="button"
                            size="sm"
                            className="h-7 gap-1 bg-[#D9362B] px-2.5 text-xs font-semibold text-white hover:bg-[#B4271D]"
                            disabled={reorderMutation.isPending}
                            onClick={() => reorderMutation.mutate(firstSub.id)}
                          >
                            <RotateCcw className="size-3" />
                            Đặt lại
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
