import { Clock, Truck, XCircle } from "lucide-react"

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

  return (
    <div className="space-y-6">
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
