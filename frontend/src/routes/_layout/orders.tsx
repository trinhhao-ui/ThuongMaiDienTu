import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { AxiosError } from "axios"
import {
  CheckCircle2,
  Clock,
  Phone,
  ReceiptText,
  RotateCcw,
  Star,
  Truck,
  User,
  XCircle,
} from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import {
  type FulfillmentType,
  type OrderStatus,
  OrdersService,
  ReviewsService,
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
  CARRIER_LABELS,
  CARRIER_STATUS_LABELS,
  formatEta,
  formatVnd,
  ORDER_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
} from "@/lib/format"

export const Route = createFileRoute("/_layout/orders")({
  component: OrdersPage,
  head: () => ({
    meta: [{ title: "Đơn hàng của tôi - Unopizza" }],
  }),
})

const PRESET_CANCEL_REASONS = [
  "Đổi ý không muốn đặt nữa",
  "Muốn thay đổi món ăn / số lượng",
  "Muốn cập nhật địa chỉ giao hàng",
  "Thời gian giao dự kiến quá lâu",
]

function OrderStepper({
  status,
  fulfillmentType,
}: {
  status: OrderStatus
  fulfillmentType: FulfillmentType | null | undefined
}) {
  if (status === "CANCELLED") {
    return null
  }
  const isInstant = fulfillmentType === "INSTANT"
  const steps = [
    { key: "PENDING", label: "Chờ xác nhận" },
    {
      key: isInstant ? "PREPARING" : "PACKING",
      label: isInstant ? "Bếp đang nướng" : "Đang đóng gói",
    },
    {
      key: "DELIVERING",
      label: isInstant ? "Đang giao (AhaMove)" : "Đang giao (GHN)",
    },
    { key: "COMPLETED", label: "Hoàn tất" },
  ]
  const currentIdx = Math.max(
    0,
    steps.findIndex((s) => s.key === status),
  )

  return (
    <div
      data-testid="order-stepper"
      className="grid grid-cols-4 gap-2 rounded-md border bg-background/80 p-3"
    >
      {steps.map((step, idx) => {
        const reached = idx <= currentIdx
        const active = idx === currentIdx
        return (
          <div
            key={step.key}
            className="flex flex-col items-center text-center"
          >
            <div className="flex w-full items-center">
              <div
                className={`h-0.5 flex-1 ${
                  idx === 0
                    ? "bg-transparent"
                    : reached
                      ? "bg-orange-500"
                      : "bg-muted"
                }`}
              />
              <span
                className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                  reached
                    ? "bg-orange-600 text-white"
                    : "border bg-muted text-muted-foreground"
                } ${active ? "ring-2 ring-orange-300 ring-offset-1" : ""}`}
              >
                {idx + 1}
              </span>
              <div
                className={`h-0.5 flex-1 ${
                  idx === steps.length - 1
                    ? "bg-transparent"
                    : idx < currentIdx
                      ? "bg-orange-500"
                      : "bg-muted"
                }`}
              />
            </div>
            <span
              className={`mt-1.5 text-[11px] leading-tight ${
                reached
                  ? "font-semibold text-foreground"
                  : "text-muted-foreground"
              }`}
            >
              {step.label}
            </span>
          </div>
        )
      })}
    </div>
  )
}

function OrdersPage() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  const [reviewSubOrderId, setReviewSubOrderId] = useState<string | null>(null)
  const [rating, setRating] = useState(5)
  const [comment, setComment] = useState("")

  const [cancelSubOrderId, setCancelSubOrderId] = useState<string | null>(null)
  const [selectedCancelReason, setSelectedCancelReason] = useState(
    PRESET_CANCEL_REASONS[0],
  )
  const [customCancelReason, setCustomCancelReason] = useState("")

  const ordersQuery = useQuery({
    queryKey: ["my-orders"],
    queryFn: async () => (await OrdersService.listMyOrders()).data,
  })

  const cancelMutation = useMutation({
    mutationFn: ({
      subOrderId,
      reason,
    }: {
      subOrderId: string
      reason: string
    }) =>
      OrdersService.customerCancelSubOrder({
        path: { sub_order_id: subOrderId },
        body: { cancel_reason: reason || null },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["my-orders"] })
      toast.success("Đã hủy đơn con (tồn kho & voucher đã được hoàn trả)")
      setCancelSubOrderId(null)
      setCustomCancelReason("")
      setSelectedCancelReason(PRESET_CANCEL_REASONS[0])
    },
    onError: (err) => {
      const detail =
        err instanceof AxiosError
          ? (err.response?.data as { detail?: string })?.detail
          : undefined
      toast.error(detail || "Không thể hủy đơn ở trạng thái hiện tại")
    },
  })

  const reorderMutation = useMutation({
    mutationFn: (subOrderId: string) =>
      OrdersService.reorderSubOrder({
        path: { sub_order_id: subOrderId },
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["cart"] })
      const data = res.data
      if (data.added_count === 0) {
        toast.error(
          data.skipped_items && data.skipped_items.length > 0
            ? `Không thể đặt lại: ${data.skipped_items.join(", ")}`
            : "Các món trong đơn cũ hiện không còn khả dụng",
        )
        return
      }
      if (data.skipped_items && data.skipped_items.length > 0) {
        toast.warning(
          `Đã thêm ${data.added_count} món vào giỏ. Bỏ qua: ${data.skipped_items.join(", ")}`,
        )
      } else {
        toast.success(`Đã thêm lại ${data.added_count} món vào giỏ hàng!`)
      }
      navigate({ to: "/checkout", search: { type: data.cart_type } })
    },
    onError: (err) => {
      const detail =
        err instanceof AxiosError
          ? (err.response?.data as { detail?: string })?.detail
          : undefined
      toast.error(detail || "Đặt lại đơn thất bại")
    },
  })

  const reviewMutation = useMutation({
    mutationFn: () =>
      ReviewsService.createReview({
        body: {
          sub_order_id: reviewSubOrderId!,
          rating,
          comment: comment.trim() || null,
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["store-reviews"] })
      toast.success("Cảm ơn bạn đã gửi đánh giá!")
      setReviewSubOrderId(null)
      setComment("")
      setRating(5)
    },
    onError: (err) => {
      const detail =
        err instanceof AxiosError
          ? (err.response?.data as { detail?: string })?.detail
          : undefined
      toast.error(detail || "Không thể gửi đánh giá")
    },
  })

  const orders = ordersQuery.data?.data ?? []

  return (
    <div className="flex w-full min-w-0 flex-col gap-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <ReceiptText className="size-6 text-orange-600" />
          Đơn hàng của tôi
        </h1>
        <p className="text-sm text-muted-foreground">
          Theo dõi tiến trình 4 bước, mã vận đơn 3PL (AhaMove / GHN), đặt lại
          đơn 1 chạm và gửi đánh giá
        </p>
      </div>

      {ordersQuery.isLoading ? (
        <p className="text-sm text-muted-foreground">Đang tải đơn hàng...</p>
      ) : orders.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            Bạn chưa có đơn hàng nào.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => (
            <Card key={order.id}>
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">
                      Mã giao dịch: {order.payment_txn_ref}
                    </CardTitle>
                    <CardDescription>
                      {new Date(order.created_at).toLocaleString("vi-VN")} ·{" "}
                      {order.fulfillment_type === "INSTANT"
                        ? "Pizza Giao Ngay (AhaMove)"
                        : "Nguyên Liệu & DIY (GHN)"}
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">{order.payment_method}</Badge>
                    <Badge
                      className={
                        order.payment_status === "PAID"
                          ? "bg-emerald-600 text-white"
                          : ""
                      }
                      variant={
                        order.payment_status === "FAILED"
                          ? "destructive"
                          : "secondary"
                      }
                    >
                      {PAYMENT_STATUS_LABELS[order.payment_status] ??
                        order.payment_status}
                    </Badge>
                    <span className="font-bold text-orange-600">
                      {formatVnd(order.grand_total)}
                    </span>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {(order.sub_orders ?? []).map((so) => (
                  <div
                    key={so.id}
                    className="space-y-3 rounded-lg border bg-muted/20 p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-sm">
                        Gian hàng: {so.store_name}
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
                            disabled={cancelMutation.isPending}
                            onClick={() => setCancelSubOrderId(so.id)}
                          >
                            <XCircle className="size-3.5" />
                            Hủy đơn
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 gap-1 text-xs"
                          disabled={reorderMutation.isPending}
                          onClick={() => reorderMutation.mutate(so.id)}
                        >
                          <RotateCcw className="size-3.5" />
                          Đặt lại đơn
                        </Button>
                        {so.status === "COMPLETED" && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 gap-1 text-xs"
                            onClick={() => setReviewSubOrderId(so.id)}
                          >
                            <Star className="size-3.5 text-amber-500" />
                            Đánh giá
                          </Button>
                        )}
                      </div>
                    </div>

                    {/* 4-Step Visual Stepper Timeline */}
                    <OrderStepper
                      status={so.status}
                      fulfillmentType={
                        so.fulfillment_type ?? order.fulfillment_type
                      }
                    />

                    {/* Cancel Reason Banner */}
                    {so.status === "CANCELLED" && (
                      <div className="flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                        <XCircle className="size-4 shrink-0" />
                        <span>
                          Đơn đã hủy
                          {so.cancel_reason
                            ? ` — Lý do: ${so.cancel_reason}`
                            : ""}
                        </span>
                      </div>
                    )}

                    {/* 3PL Shipment Info Card */}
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
                            {CARRIER_STATUS_LABELS[
                              so.shipment.carrier_status
                            ] ?? so.shipment.carrier_status}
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

                    {/* Order Items */}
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
                          <span className="font-medium">
                            {formatVnd(item.line_total)}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-wrap justify-between border-t pt-2 text-xs text-muted-foreground">
                      <span>
                        Giảm quán: -{formatVnd(so.store_discount)} · Giảm sàn: -
                        {formatVnd(so.platform_discount_allocated)} · Ship 3PL:{" "}
                        {formatVnd(so.shipping_fee)}
                      </span>
                      <span className="font-semibold text-foreground">
                        Khách trả: {formatVnd(so.customer_paid)}
                      </span>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Cancel Reason Modal */}
      <Dialog
        open={Boolean(cancelSubOrderId)}
        onOpenChange={(o) => !o && setCancelSubOrderId(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <XCircle className="size-5" />
              Chọn lý do hủy đơn hàng
            </DialogTitle>
            <DialogDescription>
              Tồn kho và mã giảm giá (nếu có) sẽ tự động hoàn trả ngay sau khi
              hủy.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-2">
              {PRESET_CANCEL_REASONS.map((reason) => (
                <label
                  key={reason}
                  className="flex cursor-pointer items-center gap-2 rounded-md border p-2.5 text-sm hover:bg-muted/50"
                >
                  <input
                    type="radio"
                    name="cancelReason"
                    checked={selectedCancelReason === reason}
                    onChange={() => setSelectedCancelReason(reason)}
                  />
                  <span>{reason}</span>
                </label>
              ))}
            </div>
            <div>
              <Label>Hoặc nhập lý do khác (tùy chọn)</Label>
              <Input
                placeholder="Nhập chi tiết lý do hủy đơn..."
                value={customCancelReason}
                onChange={(e) => setCustomCancelReason(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="outline"
                onClick={() => setCancelSubOrderId(null)}
              >
                Quay lại
              </Button>
              <Button
                variant="destructive"
                disabled={cancelMutation.isPending}
                onClick={() => {
                  const finalReason =
                    customCancelReason.trim() || selectedCancelReason
                  cancelMutation.mutate({
                    subOrderId: cancelSubOrderId!,
                    reason: finalReason,
                  })
                }}
              >
                Xác nhận hủy đơn
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Review Modal */}
      <Dialog
        open={Boolean(reviewSubOrderId)}
        onOpenChange={(o) => !o && setReviewSubOrderId(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CheckCircle2 className="size-5 text-emerald-600" />
              Đánh giá đơn hàng hoàn tất
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label>Số sao (1 – 5)</Label>
              <Input
                type="number"
                min={1}
                max={5}
                value={rating}
                onChange={(e) => {
                  const parsed = Number(e.target.value)
                  setRating(
                    Number.isNaN(parsed)
                      ? 1
                      : Math.min(5, Math.max(1, Math.round(parsed))),
                  )
                }}
              />
            </div>
            <div>
              <Label>Nhận xét của bạn</Label>
              <Input
                placeholder="Bánh nóng giòn, giao hàng nhanh..."
                value={comment}
                onChange={(e) => setComment(e.target.value)}
              />
            </div>
            <Button
              className="w-full"
              disabled={reviewMutation.isPending}
              onClick={() => reviewMutation.mutate()}
            >
              Gửi đánh giá
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
