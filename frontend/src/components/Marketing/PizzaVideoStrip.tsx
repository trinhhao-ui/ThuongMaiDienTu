import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { Eye, Pause, Play, ShoppingBag, Video } from "lucide-react"
import { useState } from "react"

import { MarketingService } from "@/client"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { formatVnd } from "@/lib/format"

const VIDEO_CAT_LABELS: Record<string, string> = {
  CHEESE_PULL: "Kéo phô mai",
  BAKING: "Nướng lò củi",
  INGREDIENTS: "Nguyên liệu tươi",
  COMBO: "Review Combo",
}

export function PizzaVideoStrip() {
  const [playingId, setPlayingId] = useState<string | null>(null)
  const videosQuery = useQuery({
    queryKey: ["product-videos"],
    queryFn: async () => (await MarketingService.listProductVideos()).data,
  })

  const videos = videosQuery.data?.data ?? []
  if (videos.length === 0) return null

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2 text-red-600">
            <Video className="size-5" />
            <span className="text-[13px] font-bold uppercase tracking-wider">
              UnoPizza Shorts · Video Thực Tế Tại Bếp
            </span>
          </div>
          <h2 className="uno-section-title mt-0.5">
            Cận Cảnh Lò Nướng &amp; Đặt Ngay Qua Video
          </h2>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {videos.map((v) => {
          const isPlaying = playingId === v.id
          const hasRealMp4 = Boolean(v.video_url && v.video_url.endsWith(".mp4"))
          return (
            <Card
              key={v.id}
              onMouseEnter={() => {
                if (hasRealMp4) setPlayingId(v.id)
              }}
              onMouseLeave={() => {
                if (playingId === v.id) setPlayingId(null)
              }}
              className="group relative flex h-[370px] flex-col justify-between overflow-hidden rounded-2xl border-stone-800 bg-stone-950 p-0 text-white shadow-lg"
            >
              {hasRealMp4 && isPlaying ? (
                <video
                  src={v.video_url}
                  poster={v.thumbnail_url}
                  autoPlay
                  muted
                  loop
                  playsInline
                  className="absolute inset-0 h-full w-full object-cover"
                />
              ) : (
                <img
                  src={v.thumbnail_url}
                  alt={v.title}
                  className="absolute inset-0 h-full w-full object-cover opacity-85 transition duration-500 group-hover:scale-105"
                />
              )}
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/95 via-black/25 to-black/35" />

              {/* Top badges */}
              <div className="relative z-10 flex items-center justify-between p-3">
                <Badge className="bg-red-600/95 text-[11.5px] font-bold text-white shadow">
                  {VIDEO_CAT_LABELS[v.category] ?? v.category}
                </Badge>
                <span className="flex items-center gap-1 rounded-full bg-black/60 px-2.5 py-0.5 text-[12px] backdrop-blur">
                  <Eye className="size-3.5" />
                  {v.view_count.toLocaleString("vi-VN")}
                </span>
              </div>

              {/* Center Play/Pause Toggle */}
              <button
                type="button"
                onClick={() =>
                  setPlayingId((cur) => (cur === v.id ? null : v.id))
                }
                className={`relative z-10 mx-auto flex size-13 items-center justify-center rounded-full text-white backdrop-blur-md transition ${
                  isPlaying
                    ? "bg-black/45 opacity-0 group-hover:opacity-100"
                    : "bg-white/25 group-hover:scale-110 group-hover:bg-red-600"
                }`}
                aria-label={isPlaying ? `Tạm dừng ${v.title}` : `Phát ${v.title}`}
              >
                {isPlaying ? (
                  <Pause className="size-5" />
                ) : (
                  <Play className="ml-0.5 size-6 fill-white" />
                )}
              </button>

              {/* Bottom Product Card Overlay */}
              <div className="relative z-10 space-y-2.5 p-3.5">
                <p className="line-clamp-2 text-[15px] font-bold leading-snug">
                  {v.title}
                </p>
                <div className="flex items-center justify-between gap-2 rounded-xl bg-white/15 p-2.5 backdrop-blur-md">
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-semibold">
                      {v.product_name}
                    </p>
                    <p className="text-[14px] font-extrabold text-amber-300">
                      {formatVnd(v.product_price)}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    asChild
                    className="h-8 shrink-0 gap-1 rounded-lg bg-red-600 px-3 text-[12.5px] font-bold text-white hover:bg-red-700"
                  >
                    <Link
                      to="/products/$productId"
                      params={{ productId: v.product_id }}
                    >
                      <ShoppingBag className="size-3.5" />
                      Đặt ngay
                    </Link>
                  </Button>
                </div>
              </div>
            </Card>
          )
        })}
      </div>
    </section>
  )
}
