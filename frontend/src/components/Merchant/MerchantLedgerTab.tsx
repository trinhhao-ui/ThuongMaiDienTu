import type { PayoutLedgerRow } from "@/client"
import { QueryEmptyState } from "@/components/Common/QueryState"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { formatVnd, ORDER_STATUS_LABELS } from "@/lib/format"

export function MerchantLedgerTab({ rows }: { rows: PayoutLedgerRow[] }) {
  if (rows.length === 0) {
    return (
      <QueryEmptyState
        title="Chưa có dữ liệu đối soát"
        description="Các đơn hàng trong khoảng thời gian đã chọn sẽ xuất hiện tại đây."
      />
    )
  }

  return (
    <Card className="w-full min-w-0">
      <CardContent className="w-full min-w-0 overflow-x-auto pt-6">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Đơn con</TableHead>
              <TableHead>Trạng thái</TableHead>
              <TableHead>Tạm tính</TableHead>
              <TableHead>Giảm quán</TableHead>
              <TableHead>Trợ giá ship</TableHead>
              <TableHead>Hoa hồng</TableHead>
              <TableHead>Phí sàn</TableHead>
              <TableHead>Thực nhận</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => {
              const isCancelled = row.status === "CANCELLED"
              return (
                <TableRow
                  key={row.sub_order_id}
                  className={isCancelled ? "opacity-60" : ""}
                >
                  <TableCell className="font-mono text-xs">
                    {row.sub_order_id.slice(0, 8)}
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        isCancelled
                          ? "destructive"
                          : row.status === "COMPLETED"
                            ? "default"
                            : "secondary"
                      }
                    >
                      {ORDER_STATUS_LABELS[row.status] ?? row.status}
                    </Badge>
                  </TableCell>
                  <TableCell>{formatVnd(row.subtotal)}</TableCell>
                  <TableCell>-{formatVnd(row.store_discount)}</TableCell>
                  <TableCell>
                    -{formatVnd(row.store_shipping_subsidy ?? 0)}
                  </TableCell>
                  <TableCell>
                    {Math.round(row.commission_rate_snapshot * 100)}%
                  </TableCell>
                  <TableCell className="text-amber-600">
                    -{formatVnd(row.platform_fee)}
                  </TableCell>
                  <TableCell
                    className={
                      isCancelled
                        ? "font-medium text-muted-foreground line-through"
                        : "font-semibold text-emerald-600"
                    }
                  >
                    {isCancelled ? "0 ₫" : formatVnd(row.merchant_payout)}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}
