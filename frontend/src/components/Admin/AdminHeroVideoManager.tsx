import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Loader2, Save, Upload, Video } from "lucide-react"
import { useEffect, useState } from "react"
import { toast } from "sonner"

import type { HeroVideoConfigData } from "@/components/Marketing/HeroBrandVideo"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

function authHeaders(): Record<string, string> {
  const token = localStorage.getItem("access_token")
  return token ? { Authorization: `Bearer ${token}` } : {}
}

export function AdminHeroVideoManager() {
  const queryClient = useQueryClient()
  const [title, setTitle] = useState("")
  const [subtitle, setSubtitle] = useState("")
  const [videoUrl, setVideoUrl] = useState("")
  const [posterUrl, setPosterUrl] = useState("")
  const [ctaPrimaryLabel, setCtaPrimaryLabel] = useState("Đặt hàng ngay")
  const [ctaPrimaryUrl, setCtaPrimaryUrl] = useState("/menu")
  const [ctaSecondaryLabel, setCtaSecondaryLabel] = useState("Khám phá thực đơn")
  const [ctaSecondaryUrl, setCtaSecondaryUrl] = useState("/promotions")
  const [isActive, setIsActive] = useState(true)
  const [startsAt, setStartsAt] = useState("")
  const [endsAt, setEndsAt] = useState("")
  const [uploading, setUploading] = useState<"video" | "poster" | null>(null)

  const heroQuery = useQuery<HeroVideoConfigData>({
    queryKey: ["admin-hero-video"],
    queryFn: async () => {
      const res = await fetch("/api/v1/admin/hero-video", {
        headers: authHeaders(),
      })
      if (!res.ok) throw new Error("Không tải được cấu hình Video Trang Chủ")
      return (await res.json()) as HeroVideoConfigData
    },
  })

  useEffect(() => {
    const d = heroQuery.data
    if (!d) return
    setTitle(d.title)
    setSubtitle(d.subtitle)
    setVideoUrl(d.video_url || "")
    setPosterUrl(d.poster_url)
    setCtaPrimaryLabel(d.cta_primary_label)
    setCtaPrimaryUrl(d.cta_primary_url)
    setCtaSecondaryLabel(d.cta_secondary_label)
    setCtaSecondaryUrl(d.cta_secondary_url)
    setIsActive(d.is_active)
    setStartsAt(d.starts_at ? d.starts_at.slice(0, 16) : "")
    setEndsAt(d.ends_at ? d.ends_at.slice(0, 16) : "")
  }, [heroQuery.data])

  const saveMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/v1/admin/hero-video", {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({
          title,
          subtitle,
          video_url: videoUrl.trim() || null,
          poster_url: posterUrl.trim(),
          cta_primary_label: ctaPrimaryLabel,
          cta_primary_url: ctaPrimaryUrl,
          cta_secondary_label: ctaSecondaryLabel,
          cta_secondary_url: ctaSecondaryUrl,
          is_active: isActive,
          starts_at: startsAt ? new Date(startsAt).toISOString() : null,
          ends_at: endsAt ? new Date(endsAt).toISOString() : null,
        }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.detail || "Lưu cấu hình video thất bại")
      }
      return (await res.json()) as HeroVideoConfigData
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-hero-video"] })
      queryClient.invalidateQueries({ queryKey: ["public-hero-video"] })
      toast.success("Đã lưu cấu hình Video đầu trang chủ!")
    },
    onError: (err: Error) => toast.error(err.message),
  })

  const handleUpload = async (
    file: File | undefined,
    kind: "video" | "poster",
  ) => {
    if (!file) return
    setUploading(kind)
    try {
      const fd = new FormData()
      fd.append("file", file)
      const res = await fetch("/api/v1/admin/hero-video/upload", {
        method: "POST",
        headers: authHeaders(),
        body: fd,
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.detail || "Tải tệp lên thất bại")
      }
      const data = (await res.json()) as { url: string; kind: string }
      if (kind === "video") {
        setVideoUrl(data.url)
        toast.success("Đã tải video lên máy chủ! Bấm Lưu thay đổi để áp dụng.")
      } else {
        setPosterUrl(data.url)
        toast.success("Đã tải ảnh poster lên máy chủ! Bấm Lưu thay đổi để áp dụng.")
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Tải tệp thất bại")
    } finally {
      setUploading(null)
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-xl">
              <Video className="size-5 text-red-600" />
              Quản lý Video Giới Thiệu Đầu Trang Chủ (Hero Video)
            </CardTitle>
            <CardDescription className="mt-1">
              Tải lên video thương hiệu UnoPizza (.mp4/.webm), ảnh poster, tiêu đề,
              nút điều hướng và lịch hiển thị theo chiến dịch.
            </CardDescription>
          </div>
          <Badge variant={isActive ? "default" : "secondary"} className={isActive ? "bg-emerald-600 text-white" : ""}>
            {isActive ? "Đang bật trên Trang chủ" : "Đang tắt"}
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
          <div className="space-y-1.5">
            <Label>Tiêu đề chính (H1)</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Mô tả ngắn</Label>
            <Input value={subtitle} onChange={(e) => setSubtitle(e.target.value)} />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Đường dẫn Video (MP4 / WebM)</Label>
              <div className="flex gap-2">
                <Input
                  value={videoUrl}
                  onChange={(e) => setVideoUrl(e.target.value)}
                  placeholder="/uploads/hero/unopizza-brand.mp4"
                />
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-3 text-xs font-semibold hover:bg-muted">
                  {uploading === "video" ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Upload className="size-4" />
                  )}
                  Tải MP4
                  <input
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime"
                    className="hidden"
                    onChange={(e) => handleUpload(e.target.files?.[0], "video")}
                  />
                </label>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Ảnh Poster khi chờ tải</Label>
              <div className="flex gap-2">
                <Input
                  value={posterUrl}
                  onChange={(e) => setPosterUrl(e.target.value)}
                  placeholder="/uploads/hero/poster.jpg"
                />
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-3 text-xs font-semibold hover:bg-muted">
                  {uploading === "poster" ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Upload className="size-4" />
                  )}
                  Tải ảnh
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleUpload(e.target.files?.[0], "poster")}
                  />
                </label>
              </div>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Nút chính (Label &amp; Link)</Label>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  value={ctaPrimaryLabel}
                  onChange={(e) => setCtaPrimaryLabel(e.target.value)}
                />
                <Input
                  value={ctaPrimaryUrl}
                  onChange={(e) => setCtaPrimaryUrl(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Nút phụ (Label &amp; Link)</Label>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  value={ctaSecondaryLabel}
                  onChange={(e) => setCtaSecondaryLabel(e.target.value)}
                />
                <Input
                  value={ctaSecondaryUrl}
                  onChange={(e) => setCtaSecondaryUrl(e.target.value)}
                />
              </div>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Thời gian bắt đầu chiến dịch (tùy chọn)</Label>
              <Input
                type="datetime-local"
                value={startsAt}
                onChange={(e) => setStartsAt(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Thời gian kết thúc chiến dịch (tùy chọn)</Label>
              <Input
                type="datetime-local"
                value={endsAt}
                onChange={(e) => setEndsAt(e.target.value)}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="size-4 accent-red-600"
              />
              Hiển thị khu vực Video ngay đầu Trang chủ
            </label>

            <Button
              onClick={() => saveMutation.mutate()}
              disabled={saveMutation.isPending}
              className="gap-2 bg-red-600 font-bold text-white hover:bg-red-700"
            >
              {saveMutation.isPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Save className="size-4" />
              )}
              Lưu thay đổi Video Hero
            </Button>
          </div>
        </div>

        {/* Live Preview */}
        <div className="space-y-2 lg:col-span-5">
          <Label>Xem trước khung Video Hero</Label>
          <div className="relative aspect-video overflow-hidden rounded-2xl border bg-stone-950">
            {videoUrl ? (
              <video
                src={videoUrl}
                poster={posterUrl}
                muted
                controls
                playsInline
                className="h-full w-full object-cover"
              />
            ) : (
              <img
                src={posterUrl || "/images/pizza-margherita.svg"}
                alt="Hero Poster Preview"
                className="h-full w-full object-cover opacity-80"
              />
            )}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent p-4 text-white">
              <p className="text-base font-extrabold">{title || "Chưa có tiêu đề"}</p>
              <p className="line-clamp-2 text-xs text-stone-200">{subtitle}</p>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Tệp video tải lên được lưu thực tế tại thư mục{" "}
            <code className="rounded bg-muted px-1">backend/uploads/hero/</code> và phục
            vụ tại <code className="rounded bg-muted px-1">/uploads/hero/...</code>.
          </p>
        </div>
      </CardContent>
    </Card>
  )
}
