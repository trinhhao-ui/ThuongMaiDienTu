import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import {
  ArrowDown,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Flame,
  Maximize2,
  Pause,
  Play,
  Sparkles,
  Volume2,
  VolumeX,
} from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"

import { MarketingService } from "@/client"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"

export interface HeroVideoConfigData {
  id: string
  title: string
  subtitle: string
  video_url: string | null
  poster_url: string
  cta_primary_label: string
  cta_primary_url: string
  cta_secondary_label: string
  cta_secondary_url: string
  is_active: boolean
  starts_at: string | null
  ends_at: string | null
  updated_at: string
}

interface HeroSlide {
  id: string
  kind: "video" | "campaign"
  badge: string
  highlightTag?: string
  title: string
  subtitle: string
  videoUrl?: string | null
  imageUrl: string
  primaryLabel: string
  primaryUrl: string
  secondaryLabel?: string
  secondaryUrl?: string
  accentGradient: string
}

export function HeroBrandVideo() {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const containerRef = useRef<HTMLElement | null>(null)
  const [activeIdx, setActiveIdx] = useState(0)
  const [isPlaying, setIsPlaying] = useState(true)
  const [isMuted, setIsMuted] = useState(true)
  const [isHovered, setIsHovered] = useState(false)
  const [reducedMotion, setReducedMotion] = useState(false)

  const heroQuery = useQuery<HeroVideoConfigData | null>({
    queryKey: ["public-hero-video"],
    queryFn: async () => {
      const res = await fetch("/api/v1/hero-video")
      if (!res.ok) return null
      return (await res.json()) as HeroVideoConfigData | null
    },
    staleTime: 60_000,
  })

  const campaignsQuery = useQuery({
    queryKey: ["hero-campaigns"],
    queryFn: async () => (await MarketingService.listActiveCampaigns()).data,
    staleTime: 60_000,
  })

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)")
    setReducedMotion(mq.matches)
    const handler = (e: MediaQueryListEvent) => setReducedMotion(e.matches)
    mq.addEventListener?.("change", handler)
    return () => mq.removeEventListener?.("change", handler)
  }, [])

  const cfg = heroQuery.data

  const slides = useMemo<HeroSlide[]>(() => {
    const list: HeroSlide[] = []

    // Slide 1: Flagship Brand Video (Admin-managed)
    if (cfg !== null) {
      list.push({
        id: "hero-video-main",
        kind: "video",
        badge: "UnoPizza Craft Studio · Video",
        highlightTag: "NƯỚNG LÒ CỦI 400°C",
        title: cfg?.title || "Pizza Thủ Công Nướng Lò Củi 400°C",
        subtitle:
          cfg?.subtitle ||
          "Bột tươi ủ lạnh 48 giờ, phô mai Mozzarella kéo sợi cùng công nghệ tùy chỉnh Pizza 3D trực tiếp trước khi nướng.",
        videoUrl: cfg?.video_url || "/uploads/hero/unopizza-hero.mp4",
        imageUrl:
          cfg?.poster_url ||
          "https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=1600&q=85",
        primaryLabel: cfg?.cta_primary_label || "Đặt hàng ngay",
        primaryUrl: cfg?.cta_primary_url || "/menu",
        secondaryLabel: cfg?.cta_secondary_label || "Khám phá thực đơn",
        secondaryUrl: cfg?.cta_secondary_url || "/promotions",
        accentGradient:
          "from-[#29211D]/90 via-[#29211D]/55 to-[#29211D]/20",
      })
    }

    // Slide 2: Second Real Pizza Craft Video
    list.push({
      id: "hero-video-craft",
      kind: "video",
      badge: "Bếp Thủ Công UnoPizza · Video HD",
      highlightTag: "BỘT TƯƠI Ủ LẠNH 48H",
      title: "Nhào Bột Thủ Công — Phô Mai Kéo Sợi Cực Đã",
      subtitle:
        "Từng chiếc đế bánh được nhào tay mỗi sáng, phủ sốt cà chua San Marzano và nướng chín vàng giòn chỉ trong 90 giây.",
      videoUrl: "/uploads/hero/unopizza-dough.mp4",
      imageUrl:
        "https://images.unsplash.com/photo-1574071318508-1cdbab80d002?auto=format&fit=crop&w=1600&q=85",
      primaryLabel: "Tùy chỉnh Pizza 3D",
      primaryUrl: "/menu",
      secondaryLabel: "Xem ưu đãi hôm nay",
      secondaryUrl: "/promotions",
      accentGradient:
        "from-[#5C1A14]/90 via-[#29211D]/55 to-[#29211D]/20",
    })

    // Slides 3..5: Live Promotional Campaign Banners from PostgreSQL
    const campaigns = campaignsQuery.data?.data ?? []
    const promoGradients = [
      "from-[#29211D]/92 via-[#5C1A14]/55 to-[#29211D]/25",
      "from-[#6B1D16]/90 via-[#29211D]/55 to-[#29211D]/25",
      "from-[#263825]/92 via-[#29211D]/55 to-[#29211D]/25",
    ]
    campaigns.forEach((c, idx) => {
      list.push({
        id: `campaign-${c.id}`,
        kind: "campaign",
        badge: c.badge_text || "ƯU ĐÃI ĐỘC QUYỀN",
        highlightTag: c.is_sponsored ? "CHIẾN DỊCH NỔI BẬT" : "KHUYẾN MÃI HOT",
        title: c.title,
        subtitle:
          c.subtitle ||
          "Ưu đãi chính thức từ hệ thống UnoPizza — áp dụng tự động khi đặt hàng trực tuyến.",
        imageUrl: c.banner_image_url,
        primaryLabel: "Săn ưu đãi ngay",
        primaryUrl: c.link_url || "/promotions",
        secondaryLabel: "Xem tất cả khuyến mãi",
        secondaryUrl: "/promotions",
        accentGradient: promoGradients[idx % promoGradients.length],
      })
    })

    // Slide 6: 3rd Real Video (Pizza Trio Party)
    list.push({
      id: "hero-video-trio",
      kind: "video",
      badge: "Tiệc Pizza Nhóm Bạn · Video",
      highlightTag: "COMBO TIẾT KIỆM ĐẾN 111K",
      title: "Bộ Tứ Hương Vị — Tiệc Pizza Siêu No Cho Gia Đình",
      subtitle:
        "Hải sản Pesto, Pepperoni cổ điển, Bò BBQ khói và Phô mai 4 vị — giao nóng tận bàn.",
      videoUrl: "/uploads/hero/unopizza-trio.mp4",
      imageUrl:
        "https://images.unsplash.com/photo-1604382354936-07c5d9983bd3?auto=format&fit=crop&w=1600&q=85",
      primaryLabel: "Chọn Combo ngay",
      primaryUrl: "/menu?category=COMBO",
      secondaryLabel: "Xem thực đơn",
      secondaryUrl: "/menu",
      accentGradient:
        "from-[#29211D]/92 via-[#5C1A14]/50 to-[#29211D]/20",
    })

    return list
  }, [cfg, campaignsQuery.data])

  const safeIdx = activeIdx % Math.max(1, slides.length)
  const currentSlide = slides[safeIdx]
  const prevSlide = slides[(safeIdx - 1 + slides.length) % slides.length]
  const nextSlide = slides[(safeIdx + 1) % slides.length]

  const goPrev = () =>
    setActiveIdx((i) => (i - 1 + slides.length) % slides.length)
  const goNext = () => setActiveIdx((i) => (i + 1) % slides.length)

  useEffect(() => {
    if (reducedMotion || isHovered || slides.length <= 1) return
    const timer = window.setInterval(() => {
      setActiveIdx((i) => (i + 1) % slides.length)
    }, 8000)
    return () => window.clearInterval(timer)
  }, [reducedMotion, isHovered, slides.length])

  useEffect(() => {
    const video = videoRef.current
    if (
      !video ||
      currentSlide?.kind !== "video" ||
      !currentSlide.videoUrl ||
      reducedMotion
    ) {
      return
    }
    video.currentTime = 0
    video
      .play()
      .then(() => setIsPlaying(true))
      .catch(() => setIsPlaying(false))
  }, [safeIdx, currentSlide?.kind, currentSlide?.videoUrl, reducedMotion])

  if (!currentSlide) return null

  const togglePlay = () => {
    const video = videoRef.current
    if (!video) return
    if (video.paused) {
      video
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false))
    } else {
      video.pause()
      setIsPlaying(false)
    }
  }

  const toggleMute = () => {
    const video = videoRef.current
    if (!video) return
    video.muted = !video.muted
    setIsMuted(video.muted)
  }

  const toggleFullscreen = () => {
    const target = videoRef.current || containerRef.current
    if (!target) return
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {})
    } else {
      target.requestFullscreen?.().catch(() => {})
    }
  }

  const scrollToOrderBar = () => {
    document
      .getElementById("unopizza-order-bar")
      ?.scrollIntoView({ behavior: "smooth", block: "center" })
  }

  return (
    <section
      ref={containerRef}
      aria-label="Banner chiến dịch & Video giới thiệu thương hiệu UnoPizza"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className="relative -mx-2 sm:-mx-4"
    >
      {/* Floating "Đặt Hàng ↓" quick-jump pill */}
      <div className="pointer-events-none absolute top-3 left-1/2 z-30 -translate-x-1/2">
        <button
          type="button"
          onClick={scrollToOrderBar}
          className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-white/25 bg-[#29211D]/80 px-4 py-1.5 text-[13px] font-bold text-[#FFF4E5] shadow-lg backdrop-blur-md transition hover:bg-[#D9362B]"
        >
          <span>Đặt Hàng</span>
          <ArrowDown className="size-3.5" />
        </button>
      </div>

      {/* Full-Width Carousel Stage with Side Peek Previews */}
      <div className="relative flex items-stretch gap-3 overflow-hidden px-2 sm:px-4">
        {prevSlide && (
          <button
            type="button"
            onClick={goPrev}
            aria-label="Banner trước"
            className="relative hidden w-12 shrink-0 overflow-hidden rounded-2xl bg-[#29211D] opacity-70 transition hover:opacity-100 xl:block"
          >
            <img
              src={prevSlide.imageUrl}
              alt={prevSlide.title}
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-black/35" />
          </button>
        )}

        <div className="relative min-h-[430px] flex-1 overflow-hidden rounded-3xl bg-[#29211D] text-white shadow-2xl sm:min-h-[490px] lg:min-h-[530px]">
          {currentSlide.kind === "video" && currentSlide.videoUrl ? (
            <video
              key={currentSlide.id}
              ref={videoRef}
              src={currentSlide.videoUrl}
              poster={currentSlide.imageUrl}
              muted={isMuted}
              loop
              playsInline
              preload="metadata"
              onPlay={() => setIsPlaying(true)}
              onPause={() => setIsPlaying(false)}
              className="absolute inset-0 h-full w-full object-cover"
            />
          ) : (
            <img
              key={currentSlide.id}
              src={currentSlide.imageUrl}
              alt={currentSlide.title}
              className="absolute inset-0 h-full w-full object-cover transition-transform duration-700"
            />
          )}

          <div
            className={`absolute inset-0 bg-gradient-to-r ${currentSlide.accentGradient}`}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#29211D]/85 via-transparent to-[#29211D]/25" />

          {/* Left / Right Navigation Arrows */}
          <button
            type="button"
            onClick={goPrev}
            aria-label="Slide trước"
            className="absolute top-1/2 left-3 z-20 flex size-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/25 bg-[#FFFBF5]/92 text-[#29211D] shadow-lg transition hover:scale-105 hover:bg-[#D9362B] hover:text-white sm:left-4 sm:size-11"
          >
            <ChevronLeft className="size-5" />
          </button>
          <button
            type="button"
            onClick={goNext}
            aria-label="Slide tiếp theo"
            className="absolute top-1/2 right-3 z-20 flex size-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/25 bg-[#FFFBF5]/92 text-[#29211D] shadow-lg transition hover:scale-105 hover:bg-[#D9362B] hover:text-white sm:right-4 sm:size-11"
          >
            <ChevronRight className="size-5" />
          </button>

          {/* Foreground Brand Content */}
          <div className="relative z-10 flex min-h-[430px] flex-col justify-between px-14 py-7 sm:min-h-[490px] sm:px-16 sm:py-10 lg:min-h-[530px] lg:px-20 lg:py-12">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge className="rounded-full bg-[#D9362B] px-3.5 py-1 text-[13px] font-bold text-white shadow">
                  <Flame className="mr-1.5 size-3.5" />
                  {currentSlide.badge}
                </Badge>
                {currentSlide.highlightTag && (
                  <Badge className="rounded-full bg-[#FFF4E5] px-3 py-1 text-[12.5px] font-black text-[#922820] shadow">
                    {currentSlide.highlightTag}
                  </Badge>
                )}
              </div>

              {currentSlide.kind === "video" && currentSlide.videoUrl && (
                <div className="flex items-center gap-2 rounded-full border border-white/15 bg-black/55 p-1.5 backdrop-blur-md">
                  <button
                    type="button"
                    onClick={togglePlay}
                    aria-label={isPlaying ? "Tạm dừng video" : "Phát video"}
                    className="flex size-9 items-center justify-center rounded-full bg-white/15 text-white transition hover:bg-[#D9362B]"
                  >
                    {isPlaying ? (
                      <Pause className="size-4" />
                    ) : (
                      <Play className="size-4 fill-white" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={toggleMute}
                    aria-label={isMuted ? "Bật âm thanh" : "Tắt âm thanh"}
                    className="flex size-9 items-center justify-center rounded-full bg-white/15 text-white transition hover:bg-white/25"
                  >
                    {isMuted ? (
                      <VolumeX className="size-4" />
                    ) : (
                      <Volume2 className="size-4" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={toggleFullscreen}
                    aria-label="Xem toàn màn hình"
                    className="flex size-9 items-center justify-center rounded-full bg-white/15 text-white transition hover:bg-white/25"
                  >
                    <Maximize2 className="size-4" />
                  </button>
                </div>
              )}
            </div>

            <div className="my-auto max-w-2xl space-y-4 py-5">
              {safeIdx === 0 ? (
                <h1 className="uno-hero-title text-white drop-shadow">
                  {currentSlide.title}
                </h1>
              ) : (
                <h2 className="uno-hero-title text-white drop-shadow">
                  {currentSlide.title}
                </h2>
              )}
              <p className="max-w-xl text-[16px] leading-relaxed text-[#FFF4E5]/95 sm:text-[18px]">
                {currentSlide.subtitle}
              </p>

              <div className="flex flex-wrap items-center gap-3.5 pt-2">
                <Button
                  size="lg"
                  asChild
                  className="h-12 rounded-xl bg-[#D9362B] px-7 text-[16px] font-bold text-white shadow-lg shadow-[#D9362B]/35 hover:bg-[#922820] active:scale-[0.98]"
                >
                  <Link to={currentSlide.primaryUrl as "/"}>
                    {currentSlide.primaryLabel}
                    <ArrowRight className="ml-2 size-5" />
                  </Link>
                </Button>
                {currentSlide.secondaryLabel && currentSlide.secondaryUrl && (
                  <Button
                    size="lg"
                    variant="outline"
                    asChild
                    className="h-12 rounded-xl border-white/35 bg-white/12 px-6 text-[16px] font-semibold text-white backdrop-blur hover:bg-white/22 hover:text-white active:scale-[0.98]"
                  >
                    <Link to={currentSlide.secondaryUrl as "/"}>
                      <Sparkles className="mr-2 size-4 text-[#F4C27F]" />
                      {currentSlide.secondaryLabel}
                    </Link>
                  </Button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/15 pt-3.5 text-[13.5px] font-semibold text-[#FFF4E5]/90">
              <div className="flex flex-wrap items-center gap-4">
                <span className="text-[#F4C27F]">NƯỚNG MỚI MỖI NGÀY</span>
                <span>•</span>
                <span>TÙY CHỈNH PIZZA 3D</span>
                <span>•</span>
                <span>GIAO HÀNG TẬN NƠI</span>
              </div>
              <span className="font-mono text-white">
                HOTLINE: 1900 6868 · UNOPIZZA.VN
              </span>
            </div>
          </div>
        </div>

        {nextSlide && (
          <button
            type="button"
            onClick={goNext}
            aria-label="Banner tiếp theo"
            className="relative hidden w-12 shrink-0 overflow-hidden rounded-2xl bg-[#29211D] opacity-70 transition hover:opacity-100 xl:block"
          >
            <img
              src={nextSlide.imageUrl}
              alt={nextSlide.title}
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-black/35" />
          </button>
        )}
      </div>

      {/* Pagination Dots */}
      <div className="mt-3 flex items-center justify-center gap-2">
        {slides.map((s, idx) => {
          const active = idx === safeIdx
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setActiveIdx(idx)}
              aria-label={`Chuyển đến slide ${idx + 1}: ${s.title}`}
              className={`h-2.5 rounded-full transition-all ${
                active
                  ? "w-8 bg-[#D9362B]"
                  : "w-2.5 bg-[#D8C5B0] hover:bg-[#BB8050] dark:bg-stone-700"
              }`}
            />
          )
        })}
      </div>
    </section>
  )
}
