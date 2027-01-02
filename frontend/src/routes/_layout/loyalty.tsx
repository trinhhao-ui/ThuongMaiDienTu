import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { createFileRoute, Link, redirect } from "@tanstack/react-router"
import { AxiosError } from "axios"
import { Award, Copy, Gift, History, Share2, Sparkles } from "lucide-react"
import { toast } from "sonner"

import { EngagementService } from "@/client"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import useAuth, { isLoggedIn } from "@/hooks/useAuth"
import { formatDateTime, formatVnd } from "@/lib/format"

export const Route = createFileRoute("/_layout/loyalty")({
  beforeLoad: async () => {
    if (!isLoggedIn()) throw redirect({ to: "/login" })
  },
  component: LoyaltyPage,
  head: () => ({
    meta: [{ title: "Điểm thưởng & Hạng thành viên - Unopizza" }],
  }),
})

function LoyaltyPage() {
  const queryClient = useQueryClient()
  const { user: currentUser } = useAuth()
  const isOpsUser = Boolean(
    currentUser?.is_superuser ||
      ["ADMIN", "STAFF", "STORE_MANAGER"].includes(currentUser?.role ?? ""),
  )
  const loyaltyQuery = useQuery({
    queryKey: ["loyalty-me"],
    queryFn: async () => (await EngagementService.getMyLoyalty()).data,
    enabled: !isOpsUser,
  })

  const redeemMutation = useMutation({
    mutationFn: (points: number) =>
      EngagementService.redeemLoyaltyPoints({
        body: { points_to_redeem: points },
      }),
    onSuccess: (res) => {
      toast.success(
        `Đổi điểm thành công! Mã voucher của bạn: ${res.data.voucher_code} (-${formatVnd(res.data.discount_amount)})`,
      )
      navigator.clipboard?.writeText(res.data.voucher_code)
      queryClient.invalidateQueries({ queryKey: ["loyalty-me"] })
      queryClient.invalidateQueries({ queryKey: ["notifications"] })
      queryClient.invalidateQueries({ queryKey: ["voucher-wallet"] })
      queryClient.invalidateQueries({ queryKey: ["active-vouchers"] })
    },
    onError: (err) => {
      const detail =
        (err instanceof AxiosError
          ? (err.response?.data as { detail?: string } | undefined)?.detail
          : undefined) ?? "Không thể đổi điểm"
      toast.error(detail)
    },
  })

  const data = loyaltyQuery.data
  const progressPct =
    data?.next_tier_spend && data.next_tier_spend > 0
      ? Math.min(100, Math.round((data.total_completed_spend / data.next_tier_spend) * 100))
      : 100

  if (isOpsUser) {
    return (
      <Card className="mx-auto max-w-xl border-amber-300 bg-amber-50/60">
        <CardHeader>
          <CardTitle className="text-lg text-amber-950">
            Chương trình Điểm thưởng chỉ dành cho Khách hàng
          </CardTitle>
          <CardDescription className="text-amber-900">
            Tài khoản nội bộ ({currentUser?.role}) không tích hoặc đổi điểm
            thành viên. Vui lòng quản lý khách hàng tại trang Quản trị.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild className="bg-[#D9362B] text-white hover:bg-[#B4271D]">
            <Link to="/admin">Mở trang Quản trị</Link>
          </Button>
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="rounded-3xl bg-gradient-to-r from-stone-900 via-red-900 to-amber-700 p-6 text-white shadow-lg sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-2">
            <Badge className="bg-amber-400 font-bold text-stone-950">
              <Award className="mr-1 size-3.5" />
              {data?.tier_label ?? "Thành viên UnoPizza"}
            </Badge>
            <h1 className="text-3xl font-black">
              {(data?.points_balance ?? 0).toLocaleString("vi-VN")} điểm thưởng
            </h1>
            <p className="text-sm text-amber-100">
              Tích lũy thực tế: {formatVnd(data?.total_completed_spend ?? 0)} từ{" "}
              {data?.completed_orders_count ?? 0} đơn hàng hoàn thành (1 điểm / 10.000đ).
            </p>
          </div>

          {data?.referral_code && (
            <div className="max-w-sm rounded-2xl border border-white/20 bg-black/30 p-4 backdrop-blur">
              <p className="flex items-center gap-1.5 text-xs text-amber-200">
                <Share2 className="size-3.5" />
                Mã giới thiệu bạn bè của bạn
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <span className="font-mono text-xl font-black tracking-wider">
                  {data.referral_code}
                </span>
                <Button
                  size="sm"
                  variant="secondary"
                  className="h-7 gap-1 text-xs"
                  onClick={() => {
                    navigator.clipboard?.writeText(data.referral_code)
                    toast.success("Đã sao chép mã giới thiệu!")
                  }}
                >
                  <Copy className="size-3" />
                  Chép mã
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1 border-amber-300/60 bg-transparent text-xs text-amber-100 hover:bg-white/10"
                  onClick={() => {
                    const inviteUrl = `${window.location.origin}/signup?ref=${encodeURIComponent(data.referral_code)}`
                    navigator.clipboard?.writeText(inviteUrl)
                    toast.success("Đã sao chép link mời đăng ký!")
                  }}
                >
                  <Share2 className="size-3" />
                  Chép link mời
                </Button>
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-amber-100/90">
                Bạn mới nhận ngay <strong>+50 điểm</strong> khi đăng ký; bạn nhận{" "}
                <strong>+100 điểm</strong> khi bạn mới hoàn thành đơn hàng đầu tiên.
              </p>
            </div>
          )}
        </div>

        {/* Tier Progress Bar */}
        <div className="mt-5 space-y-1.5">
          <div className="flex justify-between text-xs text-amber-100">
            <span>Tiến độ lên hạng tiếp theo</span>
            <span>
              {data?.next_tier_spend
                ? `${formatVnd(data.total_completed_spend)} / ${formatVnd(data.next_tier_spend)}`
                : "Đã đạt hạng cao nhất (Kim Cương)"}
            </span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/20">
            <div
              className="h-full rounded-full bg-amber-400 transition-all"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Redeem Points into Real Vouchers */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Gift className="size-5 text-red-600" />
            Đổi điểm lấy Voucher giảm giá thật
          </CardTitle>
          <CardDescription>
            Điểm được trừ trực tiếp trên server và cấp mã voucher sử dụng ngay khi
            thanh toán.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          {[
            { pts: 100, val: 10_000, label: "Voucher 10.000đ" },
            { pts: 250, val: 25_000, label: "Voucher 25.000đ" },
            { pts: 500, val: 50_000, label: "Voucher 50.000đ" },
          ].map((opt) => (
            <div
              key={opt.pts}
              className="flex flex-col justify-between gap-3 rounded-xl border p-4"
            >
              <div>
                <Badge variant="outline" className="text-red-600">
                  <Sparkles className="mr-1 size-3" />
                  {opt.pts} điểm
                </Badge>
                <p className="mt-2 text-lg font-extrabold">{opt.label}</p>
                <p className="text-xs text-muted-foreground">
                  Áp dụng đơn từ {formatVnd(opt.val * 2)} · Hạn 30 ngày
                </p>
              </div>
              <Button
                size="sm"
                className="bg-red-600 text-white hover:bg-red-700"
                disabled={
                  redeemMutation.isPending ||
                  (data?.points_balance ?? 0) < opt.pts
                }
                onClick={() => redeemMutation.mutate(opt.pts)}
              >
                Đổi ngay
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Point History */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <History className="size-4 text-red-600" />
            Lịch sử tích &amp; đổi điểm
          </CardTitle>
        </CardHeader>
        <CardContent>
          {(data?.transactions ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Chưa có giao dịch điểm thưởng nào. Hoàn thành đơn hàng để bắt đầu
              tích điểm!
            </p>
          ) : (
            <div className="divide-y text-sm">
              {(data?.transactions ?? []).map((t) => (
                <div
                  key={t.id}
                  className="flex items-center justify-between gap-3 py-2.5"
                >
                  <div>
                    <p className="font-medium">{t.reason}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatDateTime(t.created_at)}
                    </p>
                  </div>
                  <Badge
                    className={
                      t.points_delta > 0
                        ? "bg-emerald-600 text-white"
                        : "bg-stone-700 text-white"
                    }
                  >
                    {t.points_delta > 0 ? `+${t.points_delta}` : t.points_delta}{" "}
                    điểm
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
