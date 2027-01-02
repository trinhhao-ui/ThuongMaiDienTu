import { Link } from "@tanstack/react-router"
import {
  CheckCircle2,
  Clock,
  CreditCard,
  MapPin,
  Phone,
  Radio,
  RotateCcw,
  Star,
  Truck,
  User,
  XCircle,
} from "lucide-react"

import type { OrderPublic } from "@/client"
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
import {
  CARRIER_LABELS,
  CARRIER_STATUS_LABELS,
  formatEta,
  formatVnd,
  ORDER_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
} from "@/lib/format"

interface OrderCardProps {
  order: OrderPublic
  isRetryVnpayPending: boolean
  isCancelPending: boolean
  isReorderPending: boolean
  onRetryVnpay: (orderId: string) => void
  onRequestCancel: (subOrderId: string) => void
  onReorder: (subOrderId: string) => void
  onRequestReview: (subOrderId: string) => void
  onRequestRefund?: (payload: {
    orderId: string
    subOrderId: string
    maxAmount: number
    txnRef: string
  }) => void
}

export function OrderCard({
  order,
  isRetryVnpayPending,
  isCancelPending,
  isReorderPending,
  onRetryVnpay,
  onRequestCancel,
  onReorder,
  onRequestReview,
  onRequestRefund,
}: OrderCardProps) {
  const addr = order.shipping_address_snapshot as
    | Record<string, string>
    | undefined
  const canRetryVnpay =
    order.payment_method === "VNPAY" &&
    order.payment_status === "UNPAID" &&
    (order.sub_orders ?? []).some((so) => so.status !== "CANCELLED")

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base">
              Mã giao dịch: {order.payment_txn_ref}
            </CardTitle>
            <CardDescription className="flex flex-wrap items-center gap-1.5">
              <span>{new Date(order.created_at).toLocaleString("vi-VN")}</span>
              <span>·</span>
              <span>
                {order.delivery_mode === "PICKUP"
                  ? "Nhận tại cửa hàng"
                  : order.fulfillment_type === "INSTANT"
                    ? "Pizza Giao Ngay (AhaMove)"
                    : "Nguyên Liệu & DIY (GHN)"}
              </span>
              {order.scheduled_at && (
                <Badge variant="outline" className="text-[10px]">
                  Hẹn giờ: {new Date(order.scheduled_at).toLocaleString("vi-VN")}
                </Badge>
              )}
            </CardDescription>
            {addr?.address_line && (
              <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                <MapPin className="size-3.5 shrink-0" />
                {addr.recipient_name} · {addr.phone} · {addr.address_line},{" "}
                {addr.district}, {addr.city}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" asChild className="h-7 gap-1 text-xs">
              <Link to="/track" search={{ code: order.payment_txn_ref }}>
                <Radio className="size-3 text-red-600" />
                Pizza Tracker
              </Link>
            </Button>
            <Badge variant="outline">{order.payment_method}</Badge>
            <Badge
              className={
                order.payment_status === "PAID"
                  ? "bg-emerald-600 text-white"
                  : order.payment_status === "REFUND_REQUIRED" ||
                      order.payment_status === "PARTIALLY_REFUNDED"
                    ? "bg-amber-600 text-white"
                    : ""
              }
              variant={
                order.payment_status === "FAILED" ? "destructive" : "secondary"
              }
            >
              {PAYMENT_STATUS_LABELS[order.payment_status] ??
                order.payment_status}
            </Badge>
            {canRetryVnpay && (
              <Button
                size="sm"
                className="h-7 gap-1 bg-orange-600 text-xs hover:bg-orange-700"
                disabled={isRetryVnpayPending}
                onClick={() => onRetryVnpay(order.id)}
              >
                <CreditCard className="size-3.5" />
                Thanh toán lại VNPay
              </Button>
            )}
            <span className="whitespace-nowrap font-bold text-orange-600">
              {formatVnd(order.grand_total)}
            </span>
          </div>
        </div>
        {(order.refund_required_amount ?? 0) > 0 && (
          <p className="mt-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
            Số tiền chờ hoàn về tài khoản thanh toán:{" "}
            <strong>{formatVnd(order.refund_required_amount ?? 0)}</strong>
          </p>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {(order.sub_orders ?? []).map((so) => (
          <div
            key={so.id}
            className="space-y-3 rounded-lg border bg-muted/20 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold">
                Chi nhánh: {so.store_name}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <Badge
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
                {so.status === "PENDING" && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 gap-1 text-xs text-destructive"
                    disabled={isCancelPending}
                    onClick={() => onRequestCancel(so.id)}
                  >
                    <XCircle className="size-3.5" />
                    Hủy đơn
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1 text-xs"
                  disabled={isReorderPending}
                  onClick={() => onReorder(so.id)}
                >
                  <RotateCcw className="size-3.5" />
                  Đặt lại đơn
                </Button>
                {so.status === "COMPLETED" &&
                  (order.payment_status === "PAID" ||
                    order.payment_status === "PARTIALLY_REFUNDED") &&
                  onRequestRefund && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 gap-1 border-amber-300 text-xs text-amber-800 hover:bg-amber-50 dark:text-amber-300"
                      onClick={() =>
                        onRequestRefund({
                          orderId: order.id,
                          subOrderId: so.id,
                          maxAmount: so.customer_paid,
                          txnRef: order.payment_txn_ref,
                        })
                      }
                    >
                      <CreditCard className="size-3.5" />
                      Yêu cầu hoàn tiền
                    </Button>
                  )}
                {so.status === "COMPLETED" &&
                  (so.has_reviewed ? (
                    <Badge
                      variant="outline"
                      className="gap-1 border-emerald-400 text-xs text-emerald-700"
                    >
                      <CheckCircle2 className="size-3" />
                      Đã đánh giá
                    </Badge>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 gap-1 text-xs"
                      onClick={() => onRequestReview(so.id)}
                    >
                      <Star className="size-3.5 text-amber-500" />
                      Đánh giá
                    </Button>
                  ))}
              </div>
            </div>

            <OrderStepper
              status={so.status}
              trackerStage={so.tracker_stage}
              fulfillmentType={so.fulfillment_type ?? order.fulfillment_type}
              statusHistory={so.status_history}
            />

            {so.status === "CANCELLED" && (
              <div className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                <XCircle className="size-4 shrink-0" />
                <span>
                  Đơn đã hủy
                  {so.cancel_reason ? ` — Lý do: ${so.cancel_reason}` : ""}
                </span>
              </div>
            )}

            {so.shipment && (
              <div
                data-testid="shipment-card"
                className="rounded-md border border-orange-200/80 bg-orange-50/40 p-3 text-xs dark:border-orange-900/40 dark:bg-orange-950/20"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      className={
                        so.shipment.carrier === "AHAMOVE"
                          ? "bg-orange-600 text-white"
                          : "bg-blue-600 text-white"
                      }
                    >
                      <Truck className="mr-1 size-3" />
                      {CARRIER_LABELS[so.shipment.carrier] ??
                        so.shipment.carrier}
                    </Badge>
                    <span className="font-mono font-semibold">
                      {so.shipment.tracking_code}
                    </span>
                    {so.shipment.is_mock && (
                      <Badge variant="outline" className="text-[10px]">
                        Sandbox 3PL
                      </Badge>
                    )}
                  </div>
                  <Badge variant="secondary">
                    {CARRIER_STATUS_LABELS[so.shipment.carrier_status] ??
                      so.shipment.carrier_status}
                  </Badge>
                </div>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
                  {so.shipment.driver_name && (
                    <span className="flex items-center gap-1">
                      <User className="size-3.5" />
                      Tài xế: {so.shipment.driver_name}
                    </span>
                  )}
                  {so.shipment.driver_phone && (
                    <span className="flex items-center gap-1">
                      <Phone className="size-3.5" />
                      {so.shipment.driver_phone}
                    </span>
                  )}
                  <span className="flex items-center gap-1">
                    <Clock className="size-3.5" />
                    Dự kiến: {formatEta(so.shipment.eta_minutes)}
                  </span>
                </div>
              </div>
            )}

            <div className="space-y-1 text-xs">
              {(so.items ?? []).map((item) => (
                <div key={item.id} className="flex justify-between">
                  <span>
                    {item.quantity}x {item.product_name_snapshot}
                    {item.second_half_name_snapshot
                      ? ` / ½ ${item.second_half_name_snapshot}`
                      : ""}
                    {item.modifiers && item.modifiers.length > 0
                      ? ` (${item.modifiers
                          .map((m) => m.modifier_name_snapshot)
                          .join(", ")})`
                      : ""}
                  </span>
                  <span className="shrink-0 whitespace-nowrap font-medium">
                    {formatVnd(item.line_total)}
                  </span>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap justify-between border-t pt-2 text-xs text-muted-foreground">
              <span>
                Ưu đãi chi nhánh: -{formatVnd(so.store_discount)} · Ưu đãi hệ
                thống: -{formatVnd(so.platform_discount_allocated)} · Phí giao
                hàng: {formatVnd(so.shipping_fee)}
              </span>
              <span className="whitespace-nowrap font-semibold text-foreground">
                Khách trả: {formatVnd(so.customer_paid)}
              </span>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}
