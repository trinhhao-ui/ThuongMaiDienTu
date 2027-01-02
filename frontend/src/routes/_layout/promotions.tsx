import { useQuery } from "@tanstack/react-query"
import { createFileRoute, Link } from "@tanstack/react-router"
import { Copy, Gift, Layers, Sparkles, TicketPercent } from "lucide-react"
import { toast } from "sonner"

import { CatalogService, MarketingService, VouchersService } from "@/client"
import { ProductCard } from "@/components/Catalog/ProductCard"
import { FlashSaleStrip } from "@/components/Marketing/FlashSaleStrip"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { useBranch } from "@/contexts/BranchContext"
import { formatVnd } from "@/lib/format"

export const Route = createFileRoute("/_layout/promotions")({
  component: PromotionsPage,
  head: () => ({
    meta: [{ title: "Khuyến mãi, Flash Sale & Voucher - Unopizza" }],
  }),
})

function PromotionsPage() {
  const { selectedBranch } = useBranch()
  const campaignsQuery = useQuery({
    queryKey: ["campaigns"],
    queryFn: async () => (await MarketingService.listActiveCampaigns()).data,
  })
  const vouchersQuery = useQuery({
    queryKey: ["active-vouchers-promo"],
    queryFn: async () => (await VouchersService.listActiveVouchers()).data,
  })
  const combosQuery = useQuery({
    queryKey: ["promo-combos", selectedBranch?.id ?? "all"],
    queryFn: async () =>
      (
        await CatalogService.listPublicProducts({
          query: {
            is_combo: true,
            limit: 8,
            ...(selectedBranch?.id ? { store_id: selectedBranch.id } : {}),
          },
        })
      ).data,
  })

  return (
    <div className="flex flex-col gap-8">
      {/* Header */}
      <div className="uno-woodfire-band rounded-[26px] border border-[#3B2C25] p-6 shadow-xl sm:p-9">
        <Badge className="mb-2.5 rounded-full bg-[#D9362B] px-3.5 py-1 text-[12.5px] font-extrabold text-white">
          <Sparkles className="mr-1.5 size-3.5" />
          Trung tâm Ưu đãi UnoPizza
        </Badge>
        <h1 className="uno-section-title text-[#FFF4E5]">
          Flash Sale, Mã Giảm Giá &amp; Combo Tiết Kiệm
        </h1>
        <p className="uno-body mt-2 max-w-2xl text-[#E7D8C9]">
          Mọi mã giảm giá và hạn mức Flash Sale đều được kiểm tra trực tiếp trên
          hệ thống máy chủ khi thanh toán.
        </p>
      </div>

      {/* Active Marketing Campaigns */}
      {(campaignsQuery.data?.data ?? []).length > 0 && (
        <section className="grid gap-4 md:grid-cols-3">
          {(campaignsQuery.data?.data ?? []).map((c) => (
            <Card key={c.id} className="overflow-hidden pt-0 shadow-sm">
              <div className="relative h-40 w-full overflow-hidden bg-stone-900">
                <img
                  src={c.banner_image_url}
                  alt={c.title}
                  className="h-full w-full object-cover opacity-85"
                />
                <div className="absolute top-2.5 left-2.5 flex gap-1.5">
                  {c.badge_text && (
                    <Badge className="bg-red-600 font-bold text-white">
                      {c.badge_text}
                    </Badge>
                  )}
                  {c.is_sponsored && (
                    <Badge variant="secondary" className="bg-black/70 text-[10px] text-amber-200">
                      Tài trợ
                    </Badge>
                  )}
                </div>
              </div>
              <CardContent className="space-y-2 p-4">
                <h3 className="font-bold leading-snug">{c.title}</h3>
                {c.subtitle && (
                  <p className="line-clamp-2 text-xs text-muted-foreground">
                    {c.subtitle}
                  </p>
                )}
                <Button size="sm" asChild className="mt-1 bg-red-600 text-white hover:bg-red-700">
                  <Link to={(c.link_url as "/") || "/menu"}>Xem ưu đãi</Link>
                </Button>
              </CardContent>
            </Card>
          ))}
        </section>
      )}

      {/* Live Flash Sale */}
      <FlashSaleStrip showHeaderLink={false} />

      {/* Buy More Save More Rules */}
      <Card className="border-amber-300/70 bg-amber-50/50 dark:bg-stone-900">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-lg">
            <Layers className="size-5 text-red-600" />
            Mua Nhiều Tiết Kiệm Nhiều (Buy More Save More)
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 text-xs sm:grid-cols-3">
          <div className="rounded-xl border bg-background p-3.5">
            <Badge className="bg-red-600 text-white">Đơn đầu tiên</Badge>
            <p className="mt-2 font-bold text-sm">Giảm ngay 50.000đ</p>
            <p className="mt-0.5 text-muted-foreground">
              Mã <strong className="font-mono text-red-600">NEWUSER50K</strong> cho
              đơn đầu từ 150.000đ (kiểm tra tự động trên hệ thống).
            </p>
          </div>
          <div className="rounded-xl border bg-background p-3.5">
            <Badge className="bg-orange-600 text-white">Mua 2 Pizza</Badge>
            <p className="mt-2 font-bold text-sm">Giảm 25% tối đa 100.000đ</p>
            <p className="mt-0.5 text-muted-foreground">
              Mã <strong className="font-mono text-red-600">PIZZA2GIAM50</strong> cho
              đơn từ 300.000đ.
            </p>
          </div>
          <div className="rounded-xl border bg-background p-3.5">
            <Badge className="bg-emerald-600 text-white">Freeship Nội Thành</Badge>
            <p className="mt-2 font-bold text-sm">Hỗ trợ ship đến 25.000đ</p>
            <p className="mt-0.5 text-muted-foreground">
              Mã <strong className="font-mono text-red-600">UNOFREESHIP</strong> cho
              đơn từ 100.000đ.
            </p>
          </div>
        </CardContent>
      </Card>

      {/* All Active Vouchers */}
      <section className="space-y-4">
        <h2 className="flex items-center gap-2 text-2xl font-extrabold">
          <TicketPercent className="size-6 text-red-600" />
          Kho Voucher Đang Hoạt Động ({vouchersQuery.data?.count ?? 0})
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {(vouchersQuery.data?.data ?? []).map((v) => (
            <Card key={v.id} className="border-dashed border-red-300">
              <CardContent className="flex items-center justify-between gap-3 p-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap gap-1">
                    <Badge className="bg-red-600 text-[10px] text-white">
                      {v.discount_type === "FREESHIP"
                        ? "FREESHIP"
                        : v.discount_type === "PERCENT"
                          ? `GIẢM ${v.discount_value}%`
                          : `GIẢM ${formatVnd(v.discount_value)}`}
                    </Badge>
                    {v.first_order_only && (
                      <Badge className="bg-amber-400 text-[10px] text-stone-950">
                        Khách mới
                      </Badge>
                    )}
                  </div>
                  <p className="font-mono text-base font-black text-red-700">
                    {v.code}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Đơn tối thiểu {formatVnd(v.min_order_amount)} · Đã dùng{" "}
                    {v.used_count}/{v.usage_limit}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="shrink-0 gap-1 border-red-300 text-red-700 hover:bg-red-600 hover:text-white"
                  onClick={() => {
                    navigator.clipboard?.writeText(v.code)
                    toast.success(`Đã sao chép mã ${v.code}`)
                  }}
                >
                  <Copy className="size-3.5" />
                  Lưu mã
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      {/* Value Combos */}
      <section className="space-y-4">
        <h2 className="flex items-center gap-2 text-2xl font-extrabold">
          <Gift className="size-6 text-red-600" />
          Combo Tiết Kiệm Nhất
        </h2>
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {(combosQuery.data?.data ?? []).map((c) => (
            <ProductCard key={c.id} product={c} />
          ))}
        </div>
      </section>
    </div>
  )
}
