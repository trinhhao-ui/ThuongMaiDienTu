import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { createFileRoute } from "@tanstack/react-router"
import { AxiosError } from "axios"
import { CheckCircle2, ReceiptText, Star, XCircle } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import { OrdersService, ReviewsService } from "@/client"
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
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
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

function OrdersPage() {
  const queryClient = useQueryClient()
  const [reviewSubOrderId, setReviewSubOrderId] = useState<string | null>(null)
  const [rating, setRating] = useState(5)
  const [comment, setComment] = useState("")

  const ordersQuery = useQuery({
    queryKey: ["my-orders"],
    queryFn: async () => (await OrdersService.listMyOrders()).data,
  })

  const cancelMutation = useMutation({
    mutationFn: (subOrderId: string) =>
      OrdersService.customerCancelSubOrder({
        path: { sub_order_id: subOrderId },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["my-orders"] })
      toast.success("Đã hủy đơn con (tồn kho & voucher đã được hoàn trả)")
    },
    onError: (err) => {
      const detail =
        err instanceof AxiosError
          ? (err.response?.data as { detail?: string })?.detail
          : undefined
      toast.error(detail || "Không thể hủy đơn ở trạng thái hiện tại")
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
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <ReceiptText className="size-6 text-orange-600" />
          Đơn hàng của tôi
        </h1>
        <p className="text-sm text-muted-foreground">
          Theo dõi trạng thái từng đơn con theo gian hàng và gửi đánh giá khi
          hoàn tất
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
                        ? "Pizza Giao Ngay"
                        : "Nguyên Liệu & DIY"}
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-2">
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
              <CardContent className="space-y-3">
                {(order.sub_orders ?? []).map((so) => (
                  <div
                    key={so.id}
                    className="rounded-lg border bg-muted/20 p-3 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-sm">
                        Gian hàng: {so.store_name}
                      </span>
                      <div className="flex items-center gap-2">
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
                            onClick={() => cancelMutation.mutate(so.id)}
                          >
                            <XCircle className="size-3.5" />
                            Hủy đơn
                          </Button>
                        )}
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
                        {formatVnd(so.platform_discount_allocated)} · Ship:{" "}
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
