import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { ArrowRight, Clock, Flame, Zap } from "lucide-react"
import { useEffect, useState } from "react"

import { MarketingService } from "@/client"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { formatVnd } from "@/lib/format"

function formatCountdown(msLeft: number): { h: string; m: string; s: string } {
  const totalSec = Math.max(0, Math.floor(msLeft / 1000))
  const h = String(Math.floor(totalSec / 3600)).padStart(2, "0")
  const m = String(Math.floor((totalSec % 3600) / 60)).padStart(2, "0")
  const s = String(totalSec % 60).padStart(2, "0")
  return { h, m, s }
}

export function FlashSaleStrip({ showHeaderLink = true }: { showHeaderLink?: boolean }) {
  const flashQuery = useQuery({
    queryKey: ["flash-sales"],
    queryFn: async () => (await MarketingService.listActiveFlashSales()).data,
    refetchInterval: 30_000,
  })

  const [nowMs, setNowMs] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])

  const items = flashQuery.data?.data ?? []
  if (items.length === 0) return null

  const earliestEnd = Math.min(...items.map((i) => new Date(i.ends_at).getTime()))
  const cd = formatCountdown(earliestEnd - nowMs)

  return (
    <section className="space-y-4 rounded-3xl border border-red-200/80 bg-gradient-to-br from-red-50/90 via-amber-50/60 to-background p-5 shadow-sm dark:border-red-950/60 dark:from-red-950/25 dark:via-stone-900">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5 text-red-600">
            <Zap className="size-6 fill-red-600" />
            <h2 className="text-xl font-black uppercase tracking-tight sm:text-2xl">
              Flash Sale Giờ Vàng
            </h2>
          </div>
          <div className="flex items-center gap-1 font-mono text-xs font-bold text-white">
            <Clock className="mr-0.5 size-3.5 text-red-600" />
            <span className="rounded bg-stone-900 px-2 py-1">{cd.h}</span>
            <span className="text-stone-900 dark:text-white">:</span>
            <span className="rounded bg-stone-900 px-2 py-1">{cd.m}</span>
            <span className="text-stone-900 dark:text-white">:</span>
            <span className="rounded bg-red-600 px-2 py-1">{cd.s}</span>
          </div>
        </div>

        {showHeaderLink && (
          <Button variant="link" size="sm" asChild className="gap-1 text-red-600">
            <Link to="/promotions">
              Xem tất cả ưu đãi <ArrowRight className="size-4" />
            </Link>
          </Button>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {items.map((fs) => {
          const soldPct = Math.min(
            100,
            Math.round((fs.sold_count / Math.max(1, fs.stock_limit)) * 100),
          )
          const soldOut = fs.remaining_qty <= 0
          return (
            <Card
              key={fs.id}
              className="group flex flex-col overflow-hidden border-red-200/60 pt-0 transition hover:-translate-y-0.5 hover:shadow-md"
            >
              <div className="relative aspect-[4/3] w-full overflow-hidden bg-muted">
                <img
                  src={fs.product_image_url || "/images/pizza-margherita.svg"}
                  alt={fs.product_name}
                  className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                />
                <Badge className="absolute top-2 left-2 bg-red-600 font-extrabold text-white shadow">
                  -{fs.discount_percent}%
                </Badge>
                {!fs.allow_voucher_stack && (
                  <Badge
                    variant="secondary"
                    className="absolute bottom-2 left-2 bg-black/70 text-[10px] text-amber-200"
                  >
                    Giá sốc độc quyền
                  </Badge>
                )}
              </div>

              <CardContent className="flex flex-1 flex-col justify-between gap-2.5 p-3.5">
                <div>
                  <p className="line-clamp-2 text-sm font-bold leading-snug">
                    {fs.product_name}
                  </p>
                  <div className="mt-1.5 flex items-baseline gap-2">
                    <span className="text-lg font-black text-red-600">
                      {formatVnd(fs.flash_price)}
                    </span>
                    <span className="text-xs text-muted-foreground line-through">
                      {formatVnd(fs.original_price)}
                    </span>
                  </div>
                </div>

                {/* Real Server Quota Progress Bar */}
                <div className="space-y-1.5">
                  <div className="relative h-4 w-full overflow-hidden rounded-full bg-red-100 dark:bg-red-950/60">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-red-600 to-orange-500 transition-all"
                      style={{ width: `${Math.max(12, soldPct)}%` }}
                    />
                    <span className="absolute inset-0 flex items-center justify-center gap-1 text-[10px] font-bold text-white drop-shadow">
                      <Flame className="size-3" />
                      {soldOut
                        ? "Đã hết suất ưu đãi"
                        : `Còn ${fs.remaining_qty}/${fs.stock_limit} suất`}
                    </span>
                  </div>

                  <Button
                    size="sm"
                    disabled={soldOut}
                    asChild={!soldOut}
                    className="w-full bg-red-600 text-xs font-bold text-white hover:bg-red-700"
                  >
                    {soldOut ? (
                      <span>Hết hàng Flash Sale</span>
                    ) : (
                      <Link
                        to="/products/$productId"
                        params={{ productId: fs.product_id }}
                      >
                        Mua ngay giá sốc
                      </Link>
                    )}
                  </Button>
                </div>
              </CardContent>
            </Card>
          )
        })}
      </div>
    </section>
  )
}
