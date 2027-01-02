import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Megaphone, Video, Zap } from "lucide-react"
import { toast } from "sonner"

import {
  type FlashSalesPublic,
  MarketingService,
  type ProductVideosPublic,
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
import { api } from "@/lib/api"
import { formatVnd } from "@/lib/format"

export function AdminMarketingTab() {
  const queryClient = useQueryClient()

  const campaignsQuery = useQuery({
    queryKey: ["admin-campaigns"],
    queryFn: async () => (await MarketingService.adminListCampaigns()).data,
  })
  const flashQuery = useQuery({
    queryKey: ["admin-flash-sales"],
    queryFn: async () =>
      (await api.get<FlashSalesPublic>("/admin/flash-sales")).data,
  })
  const videosQuery = useQuery({
    queryKey: ["admin-videos"],
    queryFn: async () =>
      (await api.get<ProductVideosPublic>("/admin/videos")).data,
  })

  const toggleCampaignMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      MarketingService.adminUpdateCampaign({
        path: { campaign_id: id },
        body: { is_active: isActive },
      }),
    onSuccess: () => {
      toast.success("Đã cập nhật trạng thái chiến dịch!")
      queryClient.invalidateQueries({ queryKey: ["admin-campaigns"] })
      queryClient.invalidateQueries({ queryKey: ["campaigns"] })
      queryClient.invalidateQueries({ queryKey: ["hero-campaigns"] })
      queryClient.invalidateQueries({ queryKey: ["home-campaigns-bento"] })
      queryClient.invalidateQueries({ queryKey: ["welcome-popup-campaign"] })
    },
  })

  const toggleFlashMutation = useMutation({
    mutationFn: (id: string) =>
      MarketingService.adminToggleFlashSale({ path: { flash_sale_id: id } }),
    onSuccess: () => {
      toast.success("Đã cập nhật Flash Sale!")
      queryClient.invalidateQueries({ queryKey: ["admin-flash-sales"] })
      queryClient.invalidateQueries({ queryKey: ["flash-sales"] })
    },
  })

  return (
    <div className="space-y-6">
      {/* Campaigns & Banners */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Megaphone className="size-4 text-red-600" />
            Quản lý Chiến dịch &amp; Banner Quảng cáo (
            {campaignsQuery.data?.count ?? 0})
          </CardTitle>
          <CardDescription>
            Bật/tắt banner chiến dịch hiển thị tại trang chủ và trang Khuyến mãi
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-3">
          {(campaignsQuery.data?.data ?? []).map((c) => (
            <div
              key={c.id}
              className="flex flex-col justify-between gap-3 rounded-xl border p-3.5 text-xs"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Badge variant={c.is_active ? "default" : "secondary"}>
                    {c.is_active ? "Đang chạy" : "Tạm dừng"}
                  </Badge>
                  <span className="font-mono text-muted-foreground">
                    Ngân sách: {formatVnd(c.budget_vnd ?? 0)}
                  </span>
                </div>
                <p className="text-sm font-bold">{c.title}</p>
                <p className="text-muted-foreground">
                  Vị trí: {c.placement} · Link: {c.link_url}
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  c.id &&
                  toggleCampaignMutation.mutate({
                    id: c.id,
                    isActive: !c.is_active,
                  })
                }
              >
                {c.is_active ? "Tạm dừng chiến dịch" : "Kích hoạt lại"}
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Flash Sales */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Zap className="size-4 text-red-600" />
            Quản lý Flash Sale ({flashQuery.data?.count ?? 0})
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          {(flashQuery.data?.data ?? []).map((fs) => (
            <div
              key={fs.id}
              className="flex items-center justify-between gap-3 rounded-xl border p-3.5 text-xs"
            >
              <div>
                <p className="text-sm font-bold">{fs.product_name}</p>
                <p className="text-muted-foreground">
                  Giá sốc:{" "}
                  <strong className="text-red-600">
                    {formatVnd(fs.flash_price)}
                  </strong>{" "}
                  (-{fs.discount_percent}%) · Đã bán {fs.sold_count}/
                  {fs.stock_limit}
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => toggleFlashMutation.mutate(fs.id)}
              >
                {fs.is_active ? "Tắt" : "Bật"}
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Short Videos */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Video className="size-4 text-red-600" />
            Video ngắn gắn sản phẩm ({videosQuery.data?.count ?? 0})
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {(videosQuery.data?.data ?? []).map((v) => (
            <div key={v.id} className="rounded-xl border p-3 text-xs">
              <p className="font-bold line-clamp-2">{v.title}</p>
              <p className="mt-1 text-muted-foreground">
                Món gắn: {v.product_name} · {v.view_count} lượt xem
              </p>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  )
}
