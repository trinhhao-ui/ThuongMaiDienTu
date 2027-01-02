import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { Flame, Sparkles, TicketPercent, X } from "lucide-react"
import { useCallback, useEffect, useState } from "react"

import { MarketingService } from "@/client"
import { Badge } from "@/components/ui/badge"

const SESSION_KEY = "unopizza_welcome_promo_seen_v1"

export function PromoWelcomeModal() {
  const [open, setOpen] = useState(false)

  const campaignsQuery = useQuery({
    queryKey: ["welcome-popup-campaign"],
    queryFn: async () => (await MarketingService.listActiveCampaigns()).data,
    staleTime: 60_000,
  })

  // Show welcome promotional popup automatically on first visit of the session
  useEffect(() => {
    try {
      if (sessionStorage.getItem(SESSION_KEY)) return
    } catch {
      // ignore storage errors
    }
    const timer = window.setTimeout(() => {
      setOpen(true)
    }, 600)
    return () => window.clearTimeout(timer)
  }, [])

  const handleClose = useCallback(() => {
    setOpen(false)
    try {
      sessionStorage.setItem(SESSION_KEY, "1")
    } catch {
      // ignore
    }
  }, [])

  // Allow closing with Escape key
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") handleClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open, handleClose])

  if (!open) return null

  const campaigns = campaignsQuery.data?.data ?? []
  const featured = campaigns[0]

  const title =
    featured?.title || "Combo Gia Đình Siêu No — Tiết Kiệm Đến 111.000đ"
  const subtitle =
    featured?.subtitle ||
    "2 Pizza Size M nướng lò củi 400°C + Mì Ý Bò Bằm + 4 Cánh Gà BBQ + Coca 1.5L · Nhập mã NEWUSER50K giảm thêm 50.000đ đơn đầu!"
  const badge = featured?.badge_text || "ƯU ĐÃI ĐỘC QUYỀN"
  const imageUrl =
    featured?.banner_image_url ||
    "https://images.unsplash.com/photo-1604382354936-07c5d9983bd3?auto=format&fit=crop&w=1200&q=85"
  const targetUrl = (featured?.link_url as "/") || "/promotions"

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Ưu đãi nổi bật UnoPizza"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-in fade-in duration-200"
    >
      <button
        type="button"
        aria-label="Đóng quảng cáo"
        onClick={handleClose}
        className="fixed inset-0 bg-black/65 backdrop-blur-[3px]"
      />
      <div className="relative z-10 w-full max-w-[780px] animate-in zoom-in-95 duration-200">
        {/* Floating Circular Close Button at top-right corner */}
        <button
          type="button"
          onClick={handleClose}
          aria-label="Đóng quảng cáo"
          className="absolute -top-4 -right-4 z-20 flex size-12 items-center justify-center rounded-full border-2 border-white bg-[#D9362B] text-white shadow-xl transition hover:scale-110 hover:bg-[#922820]"
        >
          <X className="size-6 stroke-[2.75]" />
        </button>

        {/* Large Impactful Poster Card */}
        <div className="relative h-[min(86vh,680px)] w-full overflow-hidden rounded-[30px] border-2 border-[#F4B860]/55 bg-[#1F1714] text-white shadow-2xl">
          <img
            src={imageUrl}
            alt={title}
            className="absolute inset-0 h-full w-full object-cover"
          />

          {/* Warm Gourmet Editorial Overlay */}
          <div className="absolute inset-0 bg-gradient-to-b from-[#1F1714]/85 via-[#1F1714]/20 to-[#1F1714]/92" />

          <div className="relative z-10 flex h-full flex-col justify-between p-7 sm:p-10">
            {/* Top Brand & Campaign Headline */}
            <div className="space-y-3 text-center">
              <div className="flex items-center justify-center gap-2">
                <Badge className="rounded-full bg-[#D9362B] px-4 py-1.5 text-[13px] font-extrabold text-white shadow">
                  <Flame className="mr-1.5 size-4" />
                  UNOPIZZA · {badge}
                </Badge>
                <Badge className="rounded-full bg-[#F4B860] px-3 py-1.5 text-[13px] font-black text-[#1F1714] shadow">
                  <Sparkles className="mr-1 size-3.5" />
                  MỚI
                </Badge>
              </div>
              <h2 className="font-display text-[28px] font-black leading-tight tracking-tight text-[#FFF4E5] drop-shadow sm:text-[38px]">
                {title}
              </h2>
            </div>

            {/* Bottom Promo Details & Prominent Corner CTA Ribbon */}
            <div className="space-y-4">
              <p className="rounded-2xl border border-white/15 bg-black/60 px-5 py-3.5 text-center text-[15.5px] leading-relaxed text-[#FFF4E5] backdrop-blur-md sm:text-[17px]">
                {subtitle}
              </p>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-2 rounded-xl bg-[#F4B860] px-4 py-2.5 text-[15px] font-black text-[#1F1714] shadow-md">
                  <TicketPercent className="size-5" />
                  <span>Mã: NEWUSER50K</span>
                </div>

                <Link
                  to={targetUrl}
                  onClick={handleClose}
                  className="inline-flex h-14 items-center justify-center rounded-2xl bg-gradient-to-r from-[#D9362B] to-[#B8251C] px-8 text-[18px] font-black uppercase tracking-wide text-white shadow-xl shadow-[#D9362B]/45 transition hover:scale-[1.03] hover:from-[#B8251C] hover:to-[#922820] active:scale-[0.98]"
                >
                  Đặt hàng ngay
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
