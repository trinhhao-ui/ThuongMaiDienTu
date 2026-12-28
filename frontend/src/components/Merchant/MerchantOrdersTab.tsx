import { CheckCircle2, MapPin, Send, Truck, XCircle } from "lucide-react"
import { useState } from "react"

import type { CarrierStatus, OrderStatus, SubOrderPublic } from "@/client"
import { QueryEmptyState } from "@/components/Common/QueryState"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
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
  PAYMENT_STATUS_LABELS,
} from "@/lib/format"

const PAID_ONLINE_STATUSES = new Set([
  "PAID",
  "PARTIALLY_REFUNDED",
  "REFUND_REQUIRED",
])

const MERCHANT_CANCEL_REASONS = [
  "Hết nguyên liệu / món tạm ngưng",
  "Bếp đang quá tải không thể đáp ứng đúng giờ",
  "Không liên hệ được khách hàng xác nhận",
  "Khu vực giao hàng ngoài phạm vi hỗ trợ",
]

interface MerchantOrdersTabProps {
  subOrders: SubOrderPublic[]
  enableMockShipping: boolean
  pendingSubOrderId: string | null
  isAdmin?: boolean
  onUpdateStatus: (id: string, status: OrderStatus, reason?: string) => void
  onDispatch3pl: (id: string) => void
  onSimulateWebhook: (id: string, eventStatus: CarrierStatus) => void
}

export function MerchantOrdersTab({
  subOrders,
  enableMockShipping,
  pendingSubOrderId,
  isAdmin = false,
  onUpdateStatus,
  onDispatch3pl,
  onSimulateWebhook,
}: MerchantOrdersTabProps) {
  const [cancelTargetId, setCancelTargetId] = useState<string | null>(null)
  const [selectedReason, setSelectedReason] = useState(
    MERCHANT_CANCEL_REASONS[0],
  )
  const [customReason, setCustomReason] = useState("")

  if (subOrders.length === 0) {
    return (
      <QueryEmptyState
        title="Chưa có đơn hàng nào"
        description="Các đơn hàng mới từ khách hàng sẽ xuất hiện tại đây."
      />
    )
  }

  return (
    <>
      <Card className="w-full min-w-0">
        <CardContent className="w-full min-w-0 overflow-x-auto pt-4">
          <Table className="[&_td]:px-2 [&_th]:px-2">
            <TableHeader>
              <TableRow>
                <TableHead className="w-[110px]">Đơn con</TableHead>
                <TableHead className="w-[120px]">Luồng &amp; TT</TableHead>
                <TableHead>Món đặt</TableHead>
                {isAdmin && (
                  <TableHead className="w-[100px] whitespace-nowrap">
                    Thực nhận
                  </TableHead>
                )}
                <TableHead className="w-[170px]">
                  Trạng thái &amp; 3PL
                </TableHead>
                <TableHead className="w-[175px] text-right">
                  Hành động
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {subOrders.map((so) => {
                const isInstant = so.fulfillment_type === "INSTANT"
                const ship = so.shipment
                const rowBusy = pendingSubOrderId === so.id
                const isUnpaidOnline =
                  so.payment_method &&
                  so.payment_method !== "COD" &&
                  !PAID_ONLINE_STATUSES.has(so.payment_status ?? "")
                const addr = so.shipping_address_snapshot as
                  | Record<string, string>
                  | undefined

                return (
                  <TableRow key={so.id}>
                    <TableCell className="align-top">
                      <div className="font-mono text-xs">
                        {so.id.slice(0, 8)}
                      </div>
                      <div className="mt-1 text-[11px] text-muted-foreground">
                        {new Date(so.created_at).toLocaleString("vi-VN")}
                      </div>
                      {addr?.district && (
                        <div className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground">
                          <MapPin className="size-3 shrink-0" />
                          {addr.district}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="align-top">
                      <div className="flex flex-col gap-1">
                        <Badge
                          variant="outline"
                          className={
                            isInstant
                              ? "w-fit border-orange-400 text-orange-600"
                              : "w-fit border-blue-400 text-blue-600"
                          }
                        >
                          {so.fulfillment_type}
                        </Badge>
                        {so.payment_method && (
                          <span className="text-[11px] text-muted-foreground">
                            {so.payment_method} ·{" "}
                            {PAYMENT_STATUS_LABELS[so.payment_status ?? ""] ??
                              so.payment_status}
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="max-w-[220px] align-top whitespace-normal text-xs leading-relaxed">
                      {(so.items ?? [])
                        .map((i) => {
                          const half = i.second_half_name_snapshot
                            ? ` / ½ ${i.second_half_name_snapshot}`
                            : ""
                          const mods =
                            i.modifiers && i.modifiers.length > 0
                              ? ` (${i.modifiers
                                  .map((m) => m.modifier_name_snapshot)
                                  .join(", ")})`
                              : ""
                          return `${i.quantity}x ${i.product_name_snapshot}${half}${mods}`
                        })
                        .join(", ")}
                    </TableCell>
                    {isAdmin && (
                      <TableCell
                        className={`align-top whitespace-nowrap font-semibold ${
                          so.status === "CANCELLED"
                            ? "text-muted-foreground line-through"
                            : "text-emerald-600"
                        }`}
                      >
                        {formatVnd(so.merchant_payout)}
                      </TableCell>
                    )}
                    <TableCell className="max-w-[180px] align-top whitespace-normal">
                      <div className="flex flex-col gap-1">
                        <Badge
                          className="w-fit"
                          variant={
                            so.status === "CANCELLED"
                              ? "destructive"
                              : so.status === "COMPLETED"
                                ? "default"
                                : "secondary"
                          }
                        >
                          {ORDER_STATUS_LABELS[so.status] ?? so.status}
                        </Badge>
                        {isUnpaidOnline && so.status !== "CANCELLED" && (
                          <Badge
                            variant="outline"
                            className="w-fit border-amber-400 text-[10px] text-amber-700"
                          >
                            Chờ khách thanh toán online
                          </Badge>
                        )}
                        {ship && (
                          <div className="rounded border bg-muted/40 px-2 py-1 text-[11px] leading-tight">
                            <div className="flex items-center gap-1 font-semibold">
                              <Truck className="size-3 text-orange-600" />
                              <span>{ship.carrier}</span>
                              <span className="font-mono text-muted-foreground">
                                {ship.tracking_code}
                              </span>
                            </div>
                            <div className="text-muted-foreground">
                              {CARRIER_STATUS_LABELS[ship.carrier_status] ??
                                ship.carrier_status}
                            </div>
                          </div>
                        )}
                        {so.cancel_reason && (
                          <span className="text-[11px] text-destructive">
                            Lý do: {so.cancel_reason}
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="max-w-[185px] align-top whitespace-normal text-right">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {so.status === "PENDING" && (
                          <>
                            <Button
                              size="sm"
                              disabled={rowBusy || Boolean(isUnpaidOnline)}
                              title={
                                isUnpaidOnline
                                  ? "Chưa thể xử lý đơn online chưa thanh toán"
                                  : undefined
                              }
                              onClick={() =>
                                onUpdateStatus(
                                  so.id,
                                  isInstant ? "PREPARING" : "PACKING",
                                )
                              }
                            >
                              →{" "}
                              {isInstant ? "Đang nướng bánh" : "Đang đóng gói"}
                            </Button>
                            <Button
                              size="sm"
                              variant="destructive"
                              disabled={rowBusy}
                              onClick={() => setCancelTargetId(so.id)}
                            >
                              Hủy
                            </Button>
                          </>
                        )}

                        {(so.status === "PREPARING" ||
                          so.status === "PACKING") && (
                          <>
                            <Button
                              size="sm"
                              className={
                                isInstant
                                  ? "gap-1 bg-orange-600 hover:bg-orange-700"
                                  : "gap-1 bg-blue-600 hover:bg-blue-700"
                              }
                              disabled={rowBusy || Boolean(isUnpaidOnline)}
                              onClick={() => onDispatch3pl(so.id)}
                            >
                              <Send className="size-3.5" />
                              {isInstant ? "Gọi AhaMove" : "Gọi GHN"}
                            </Button>
                            <Button
                              size="sm"
                              variant="destructive"
                              disabled={rowBusy}
                              onClick={() => setCancelTargetId(so.id)}
                            >
                              Hủy
                            </Button>
                          </>
                        )}

                        {so.status === "DELIVERING" &&
                          ship &&
                          enableMockShipping && (
                            <>
                              {ship.carrier_status !== "PICKED_UP" && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="gap-1 text-xs"
                                  disabled={rowBusy}
                                  onClick={() =>
                                    onSimulateWebhook(so.id, "PICKED_UP")
                                  }
                                >
                                  <Truck className="size-3.5" />
                                  Webhook: Đã lấy hàng
                                </Button>
                              )}
                              <Button
                                size="sm"
                                className="gap-1 bg-emerald-600 text-xs hover:bg-emerald-700"
                                disabled={rowBusy}
                                onClick={() =>
                                  onSimulateWebhook(so.id, "DELIVERED")
                                }
                              >
                                <CheckCircle2 className="size-3.5" />
                                Webhook: Giao thành công
                              </Button>
                            </>
                          )}

                        {so.status === "DELIVERING" &&
                          ship?.carrier_status === "DELIVERY_FAILED" && (
                            <Button
                              size="sm"
                              variant="destructive"
                              className="text-xs"
                              disabled={rowBusy}
                              onClick={() => setCancelTargetId(so.id)}
                            >
                              Hủy hoàn đơn
                            </Button>
                          )}

                        {so.status === "DELIVERING" &&
                          (!ship || !enableMockShipping) && (
                            <Button
                              size="sm"
                              disabled={rowBusy}
                              onClick={() => onUpdateStatus(so.id, "COMPLETED")}
                            >
                              → Hoàn thành
                            </Button>
                          )}
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog
        open={Boolean(cancelTargetId)}
        onOpenChange={(o) => !o && setCancelTargetId(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <XCircle className="size-5" />
              Xác nhận hủy đơn hàng
            </DialogTitle>
            <DialogDescription>
              Lý do hủy sẽ được hiển thị cho khách hàng và ghi nhận vào thống kê
              chất lượng vận hành.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-2">
              {MERCHANT_CANCEL_REASONS.map((reason) => (
                <label
                  key={reason}
                  className="flex cursor-pointer items-center gap-2 rounded-md border p-2.5 text-sm hover:bg-muted/50"
                >
                  <input
                    type="radio"
                    name="merchantCancelReason"
                    checked={selectedReason === reason}
                    onChange={() => setSelectedReason(reason)}
                  />
                  <span>{reason}</span>
                </label>
              ))}
            </div>
            <div>
              <Label>Lý do cụ thể khác (tùy chọn)</Label>
              <Input
                placeholder="Nhập chi tiết lý do hủy..."
                value={customReason}
                onChange={(e) => setCustomReason(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setCancelTargetId(null)}>
                Quay lại
              </Button>
              <Button
                variant="destructive"
                disabled={pendingSubOrderId === cancelTargetId}
                onClick={() => {
                  const finalReason = customReason.trim() || selectedReason
                  onUpdateStatus(cancelTargetId!, "CANCELLED", finalReason)
                  setCancelTargetId(null)
                  setCustomReason("")
                }}
              >
                Xác nhận hủy đơn
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
