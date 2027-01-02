import { BarChart3, Clock, Flame, Truck, Users, XCircle } from "lucide-react"

import type { AdminDashboardPublic, OrderPublic } from "@/client"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  CARRIER_STATUS_LABELS,
  formatVnd,
  ORDER_STATUS_LABELS,
} from "@/lib/format"

interface AdminAnalyticsTabProps {
  dash: AdminDashboardPublic | undefined
  orders: OrderPublic[]
  isExpiring: boolean
  onExpireUnpaid: () => void
}

export function AdminAnalyticsTab({
  dash,
  orders,
  isExpiring,
  onExpireUnpaid,
}: AdminAnalyticsTabProps) {
  const recentSubOrders = orders
    .flatMap((o) =>
      (o.sub_orders ?? []).map((so) => ({
        ...so,
        payment_txn_ref: o.payment_txn_ref,
        order_fulfillment: o.fulfillment_type,
      })),
    )
    .slice(0, 15)

  const maxDailyRev = Math.max(
    1,
    ...(dash?.daily_revenue ?? []).map((d) => d.revenue),
  )

  return (
    <div className="space-y-6">
      {/* Operational & Unit Economics KPI Strip from real DB */}
      {dash && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center gap-1 text-xs">
                <Users className="size-3.5 text-red-600" />
                Khách hàng đăng ký
              </CardDescription>
              <CardTitle className="text-2xl font-extrabold">
                {dash.total_customers ?? 0}
              </CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="text-xs">
                Đơn mới (Chờ xác nhận)
              </CardDescription>
              <CardTitle className="text-2xl font-extrabold text-amber-600">
                {dash.pending_sub_orders ?? 0}
              </CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="text-xs">
                Đơn đang xử lý / giao
              </CardDescription>
              <CardTitle className="text-2xl font-extrabold text-blue-600">
                {dash.processing_sub_orders ?? 0}
              </CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="text-xs">
                Đơn hoàn thành
              </CardDescription>
              <CardTitle className="text-2xl font-extrabold text-emerald-600">
                {dash.completed_sub_orders ?? 0}
              </CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="text-xs">
                Giá vốn BOM (COGS)
              </CardDescription>
              <CardTitle className="text-xl font-extrabold text-orange-600">
                {formatVnd(
                  (dash as AdminDashboardPublic & { total_cogs?: number })
                    .total_cogs ?? 0,
                )}
              </CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="text-xs">
                Lợi nhuận gộp (Gross Margin)
              </CardDescription>
              <CardTitle className="text-xl font-extrabold text-emerald-700">
                {formatVnd(
                  (
                    dash as AdminDashboardPublic & {
                      gross_margin_vnd?: number
                    }
                  ).gross_margin_vnd ?? dash.gmv,
                )}
              </CardTitle>
            </CardHeader>
          </Card>
        </div>
      )}

      {/* Daily Revenue Chart & Top Selling Products (Real SQL Data) */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <BarChart3 className="size-4 text-red-600" />
              Biểu đồ Doanh thu theo ngày
            </CardTitle>
            <CardDescription>
              Tổng hợp trực tiếp từ bảng đơn hàng trong PostgreSQL
            </CardDescription>
          </CardHeader>
          <CardContent>
            {(dash?.daily_revenue ?? []).length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                Chưa có dữ liệu doanh thu theo ngày.
              </p>
            ) : (
              <div className="space-y-3">
                {(dash?.daily_revenue ?? []).map((pt) => {
                  const pct = Math.max(
                    6,
                    Math.round((pt.revenue / maxDailyRev) * 100),
                  )
                  return (
                    <div key={pt.date} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-semibold">
                          {pt.date}
                        </span>
                        <span className="text-muted-foreground">
                          {pt.orders} đơn ·{" "}
                          <strong className="text-foreground">
                            {formatVnd(pt.revenue)}
                          </strong>
                        </span>
                      </div>
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-red-600 to-orange-500"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Flame className="size-4 text-orange-600" />
              Sản phẩm bán chạy nhất
            </CardTitle>
            <CardDescription>
              Thống kê số lượng bán thực tế từ đơn hàng đã hoàn tất (đối soát
              khớp GMV)
            </CardDescription>
          </CardHeader>
          <CardContent>
            {(dash?.top_products ?? []).length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                Chưa có dữ liệu món bán chạy.
              </p>
            ) : (
              <div className="space-y-2.5">
                {(dash?.top_products ?? []).map((prod, idx) => (
                  <div
                    key={`${prod.product_id}-${prod.product_name}`}
                    className="flex items-center justify-between rounded-lg border px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-red-100 font-bold text-red-700">
                        {idx + 1}
                      </span>
                      <span className="truncate font-semibold">
                        {prod.product_name}
                      </span>
                    </div>
                    <div className="shrink-0 text-right">
                      <span className="font-bold text-red-600">
                        {prod.quantity_sold} phần
                      </span>
                      <p className="text-[11px] text-muted-foreground">
                        {formatVnd(prod.revenue)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="min-w-0 lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">
              Xếp hạng cửa hàng theo GMV hoàn tất
            </CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Cửa hàng</TableHead>
                  <TableHead>Đơn hoàn tất</TableHead>
                  <TableHead>GMV</TableHead>
                  <TableHead>Hoa hồng sàn</TableHead>
                  <TableHead>Chi trả Merchant</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(dash?.top_stores ?? []).map((st) => (
                  <TableRow key={st.store_id}>
                    <TableCell className="font-medium">
                      {st.store_name}
                    </TableCell>
                    <TableCell>{st.completed_orders}</TableCell>
                    <TableCell>{formatVnd(st.gmv)}</TableCell>
                    <TableCell className="text-orange-600">
                      {formatVnd(st.platform_fee)}
                    </TableCell>
                    <TableCell className="text-emerald-600">
                      {formatVnd(st.merchant_payout)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <XCircle className="size-4 text-destructive" />
              Thống kê lý do hủy đơn
            </CardTitle>
            <CardDescription>
              Tổng {dash?.cancelled_sub_orders ?? 0} đơn con bị hủy (
              {Math.round((dash?.cancellation_rate ?? 0) * 100)}%)
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {(dash?.cancel_reasons ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Chưa ghi nhận đơn hàng nào bị hủy.
              </p>
            ) : (
              (dash?.cancel_reasons ?? []).map((item) => {
                const totalCancelled = Math.max(
                  1,
                  dash?.cancelled_sub_orders ?? 1,
                )
                const pct = Math.round((item.count / totalCancelled) * 100)
                return (
                  <div key={item.reason} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">{item.reason}</span>
                      <span className="shrink-0 text-muted-foreground">
                        {item.count} đơn ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-destructive/80"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                )
              })
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="min-w-0">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Truck className="size-4 text-orange-600" />
            Giám sát Đơn hàng &amp; Vận đơn 3PL gần nhất
          </CardTitle>
          <Button
            size="sm"
            variant="outline"
            className="gap-1.5 text-xs"
            disabled={isExpiring}
            onClick={onExpireUnpaid}
          >
            <Clock className="size-3.5" />
            Hủy đơn online quá hạn (TTL 15p)
          </Button>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table className="[&_td]:px-2 [&_th]:px-2">
            <TableHeader>
              <TableRow>
                <TableHead>Mã GD</TableHead>
                <TableHead>Gian hàng</TableHead>
                <TableHead>Trạng thái đơn</TableHead>
                <TableHead>Đối tác 3PL</TableHead>
                <TableHead>Mã vận đơn</TableHead>
                <TableHead>Trạng thái 3PL</TableHead>
                <TableHead className="text-right">Phí ship</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {recentSubOrders.map((so) => (
                <TableRow key={so.id}>
                  <TableCell className="max-w-[130px] truncate font-mono text-xs">
                    {so.payment_txn_ref}
                  </TableCell>
                  <TableCell className="max-w-[160px] truncate font-medium">
                    {so.store_name}
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        so.status === "CANCELLED" ? "destructive" : "secondary"
                      }
                    >
                      {ORDER_STATUS_LABELS[so.status] ?? so.status}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {so.shipment ? (
                      <Badge
                        className={
                          so.shipment.carrier === "AHAMOVE"
                            ? "bg-orange-600 text-white"
                            : "bg-blue-600 text-white"
                        }
                      >
                        {so.shipment.carrier}
                      </Badge>
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        Chưa bàn giao
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="font-mono text-xs whitespace-nowrap">
                    {so.shipment?.tracking_code ?? "—"}
                  </TableCell>
                  <TableCell className="text-xs">
                    {so.shipment
                      ? (CARRIER_STATUS_LABELS[so.shipment.carrier_status] ??
                        so.shipment.carrier_status)
                      : "—"}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    {formatVnd(so.shipping_fee)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}
