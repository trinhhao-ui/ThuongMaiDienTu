import { useQuery } from "@tanstack/react-query"
import { createFileRoute, Link } from "@tanstack/react-router"
import { Check, Copy, Flame, Sparkles, TicketPercent } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import { VouchersService } from "@/client"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { formatVnd } from "@/lib/format"

export const Route = createFileRoute("/_layout/promotions")({
  component: PromotionsPage,
  head: () => ({
    meta: [{ title: "Khuyến mãi & Mã giảm giá - UnoPizza" }],
  }),
})

function PromotionsPage() {
  const [copiedCode, setCopiedCode] = useState<string | null>(null)

  const vouchersQuery = useQuery({
    queryKey: ["active-vouchers"],
    queryFn: async () => (await VouchersService.listActiveVouchers()).data,
  })

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code)
      setCopiedCode(code)
      toast.success(`Đã sao chép mã ${code}! Áp dụng ngay tại bước thanh toán.`)
      window.setTimeout(() => setCopiedCode(null), 2000)
    } catch {
      toast.info(`Mã giảm giá: ${code}`)
    }
  }

  return (
    <div className="flex flex-col gap-8">
      {/* Hero Promo Spotlight */}
      <section className="overflow-hidden rounded-3xl bg-gradient-to-r from-[#2F1E16] via-[#5A2416] to-[#C83E2B] p-7 text-white shadow-lg sm:p-10">
        <div className="flex flex-wrap items-center justify-between gap-6">
          <div className="max-w-xl space-y-3">
            <Badge className="gap-1.5 bg-amber-400 text-[#2F1E16] hover:bg-amber-400">
              <Flame className="size-3.5" />
              HOT DEAL – PIZZA TIME!
            </Badge>
            <h1 className="font-serif text-3xl font-extrabold sm:text-5xl">
              GIẢM 30% TOÀN SÀN UNOPIZZA
            </h1>
            <p className="text-sm leading-relaxed text-amber-100">
              Ưu đãi đặc biệt dành riêng cho bạn khi đặt Pizza Tự Tạo hoặc Thực
              đơn nướng củi. Nhập mã <strong>UNOPIZZA30</strong> ở bước thanh
              toán (đơn từ 100.000đ, giảm tối đa 100.000đ).
            </p>
          </div>
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <Button
              size="lg"
              className="bg-amber-400 font-bold text-[#2F1E16] hover:bg-amber-300"
              onClick={() => copyCode("UNOPIZZA30")}
            >
              <Copy className="mr-2 size-4" />
              Sao chép UNOPIZZA30
            </Button>
            <Button
              size="lg"
              variant="outline"
              className="border-white/40 bg-transparent text-white hover:bg-white/15"
              onClick={() =>
                window.dispatchEvent(new CustomEvent("unopizza:show-promo"))
              }
            >
              <Sparkles className="mr-2 size-4" />
              Xem lại Popup 30%
            </Button>
          </div>
        </div>
      </section>

      {/* Active Vouchers Grid */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-serif text-2xl font-bold text-[#2F1E16]">
              Kho Mã Giảm Giá Đang Hoạt Động
            </h2>
            <p className="text-sm text-[#7A5C48]">
              Tất cả mã dưới đây đều kết nối trực tiếp với hệ thống thanh toán
              UnoPizza.
            </p>
          </div>
          <Button asChild className="bg-[#C83E2B] text-white hover:bg-[#A93120]">
            <Link to="/builder" search={{ editItemId: undefined }}>
              Đặt Pizza ngay →
            </Link>
          </Button>
        </div>

        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {(vouchersQuery.data?.data ?? []).map((v) => (
            <Card
              key={v.id}
              className="flex flex-col justify-between border-[#E6D8C5] bg-[#FFFDF9]"
            >
              <CardHeader>
                <div className="flex items-center justify-between">
                  <Badge
                    variant="outline"
                    className="border-[#C83E2B] text-[#C83E2B]"
                  >
                    {v.scope === "PLATFORM" ? "Toàn sàn UnoPizza" : "Mã Cửa hàng"}
                  </Badge>
                  <TicketPercent className="size-5 text-[#E8922D]" />
                </div>
                <CardTitle className="mt-2 font-mono text-xl font-extrabold text-[#2F1E16]">
                  {v.code}
                </CardTitle>
                <CardDescription>
                  {v.discount_type === "PERCENT"
                    ? `Giảm ${v.discount_value}%${v.max_discount ? ` (tối đa ${formatVnd(v.max_discount)})` : ""}`
                    : v.discount_type === "FREESHIP"
                      ? `Miễn phí giao hàng đến ${formatVnd(v.discount_value)}`
                      : `Giảm thẳng ${formatVnd(v.discount_value)}`}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex items-center justify-between border-t border-[#EFE3D3] pt-4">
                <span className="text-xs text-[#7A5C48]">
                  Đơn tối thiểu: <strong>{formatVnd(v.min_order_amount)}</strong>
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => copyCode(v.code)}
                  className="gap-1.5 border-[#E8922D] text-[#B85E00] hover:bg-amber-50"
                >
                  {copiedCode === v.code ? (
                    <>
                      <Check className="size-3.5" />
                      Đã chép
                    </>
                  ) : (
                    <>
                      <Copy className="size-3.5" />
                      Lưu mã
                    </>
                  )}
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>
    </div>
  )
}
