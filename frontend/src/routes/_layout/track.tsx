import { useQuery } from "@tanstack/react-query"
import { createFileRoute } from "@tanstack/react-router"
import {
  Clock,
  Flame,
  Package,
  RefreshCw,
  Search,
  Store,
  Truck,
} from "lucide-react"
import { useState } from "react"

import { OrdersService } from "@/client"
import { QueryEmptyState } from "@/components/Common/QueryState"
import { OrderStepper } from "@/components/Orders/OrderStepper"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { formatDateTime, formatVnd } from "@/lib/format"

export const Route = createFileRoute("/_layout/track")({
  validateSearch: (search: Record<string, unknown>): { code?: string } => ({
    code: typeof search.code === "string" ? search.code : undefined,
  }),
  component: TrackOrderPage,
  head: () => ({
    meta: [{ title: "Pizza Tracker - Tra cứu đơn hàng - Unopizza" }],
  }),
})

function TrackOrderPage() {
  const { code: initialCode } = Route.useSearch()
  const [inputCode, setInputCode] = useState(initialCode ?? "")
  const [activeCode, setActiveCode] = useState(initialCode ?? "")

  const trackQuery = useQuery({
    queryKey: ["track-order", activeCode],
    queryFn: async () =>
      (
        await OrdersService.trackOrderByCode({
          path: { order_code: activeCode.trim() },
        })
      ).data,
    enabled: activeCode.trim().length > 0,
    refetchInterval: 5000,
    retry: false,
  })

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (inputCode.trim()) setActiveCode(inputCode.trim())
  }

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <div className="rounded-2xl bg-gradient-to-r from-red-700 to-orange-600 p-6 text-white shadow-md">
        <Badge className="mb-2 bg-amber-400 font-bold text-stone-950">
          <Flame className="mr-1 size-3.5" />
          UnoPizza Live Tracker (Tự động cập nhật mỗi 5 giây)
        </Badge>
        <h1 className="text-2xl font-extrabold sm:text-3xl">
          Theo Dõi Tiến Trình Làm &amp; Giao Bánh
        </h1>
        <p className="mt-1 text-sm text-red-100">
          Nhập mã đơn hàng (ví dụ: UNO2026...) để theo dõi từng bước từ lúc xác
          nhận, nhào bột, nướng lò đến khi giao tận tay bạn.
        </p>

        <form onSubmit={handleSubmit} className="mt-4 flex gap-2">
          <Input
            className="bg-white text-stone-900 placeholder:text-stone-400"
            placeholder="Nhập mã đơn hàng (vd: UNO20261227...)"
            value={inputCode}
            onChange={(e) => setInputCode(e.target.value)}
          />
          <Button
            type="submit"
            className="shrink-0 gap-1.5 bg-amber-400 font-bold text-stone-950 hover:bg-amber-300"
          >
            <Search className="size-4" />
            Tra cứu
          </Button>
        </form>
      </div>

      {activeCode && trackQuery.isLoading && (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Đang tìm kiếm mã đơn hàng {activeCode}...
          </CardContent>
        </Card>
      )}

      {activeCode && trackQuery.isError && (
        <QueryEmptyState
          icon={<Package className="size-10 text-muted-foreground/50" />}
          title={`Không tìm thấy đơn hàng "${activeCode}"`}
          description="Vui lòng kiểm tra lại mã đơn hàng trên trang Đơn hàng của tôi hoặc màn hình xác nhận."
        />
      )}

      {trackQuery.data && (
        <Card className="border-red-200/80 shadow-md">
          <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-3 border-b bg-muted/20">
            <div>
              <CardTitle className="flex items-center gap-2 font-mono text-lg">
                Mã đơn: {trackQuery.data.payment_txn_ref}
                <Badge variant="outline">
                  {trackQuery.data.delivery_mode === "PICKUP"
                    ? "Nhận tại quán"
                    : "Giao tận nơi"}
                </Badge>
              </CardTitle>
              <CardDescription className="flex items-center gap-2 pt-1 text-xs">
                <Clock className="size-3.5" />
                Đặt lúc {formatDateTime(trackQuery.data.created_at)} · Tổng:{" "}
                <strong className="text-foreground">
                  {formatVnd(trackQuery.data.grand_total)}
                </strong>
              </CardDescription>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => trackQuery.refetch()}
              className="gap-1.5"
            >
              <RefreshCw className="size-3.5" />
              Làm mới
            </Button>
          </CardHeader>
          <CardContent className="space-y-6 pt-5">
            {(trackQuery.data.sub_orders ?? []).map((so) => (
              <div key={so.id} className="space-y-4 rounded-xl border p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-bold">
                    <Store className="size-4 text-red-600" />
                    {so.store_name}
                  </div>
                  <Badge className="bg-red-600 text-white">
                    {so.tracker_stage || so.status}
                  </Badge>
                </div>

                {so.shipment && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2 text-xs text-blue-950">
                    <span className="inline-flex items-center gap-1 font-bold">
                      <Truck className="size-3.5 text-blue-600" />
                      Vận chuyển {so.shipment.carrier}
                    </span>
                    <span className="font-mono">
                      Mã vận đơn: {so.shipment.tracking_code}
                    </span>
                    <span>Trạng thái 3PL: {so.shipment.carrier_status}</span>
                    {so.shipment.driver_name && (
                      <span>
                        Tài xế: {so.shipment.driver_name}
                        {so.shipment.driver_phone
                          ? ` (${so.shipment.driver_phone})`
                          : ""}
                      </span>
                    )}
                  </div>
                )}

                <OrderStepper
                  status={so.status}
                  trackerStage={so.tracker_stage}
                  fulfillmentType={so.fulfillment_type}
                  statusHistory={so.status_history}
                />

                <div className="space-y-1.5 border-t pt-3 text-sm">
                  {(so.items ?? []).map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between"
                    >
                      <span>
                        <strong>{item.quantity}x</strong>{" "}
                        {item.product_name_snapshot}
                        {item.note && (
                          <span className="ml-2 text-xs italic text-muted-foreground">
                            ({item.note})
                          </span>
                        )}
                      </span>
                      <span className="font-medium">
                        {formatVnd(item.line_total)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
