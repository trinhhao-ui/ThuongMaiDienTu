import { useMutation, useQueryClient } from "@tanstack/react-query"
import { ArrowRight, Search, Store, Truck, XCircle } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import {
  type OrderPublic,
  OrdersService,
  type TrackerStage,
} from "@/client"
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
import { api, getApiErrorDetail } from "@/lib/api"
import { PIZZA_TRACKER_STAGES } from "@/lib/categories"
import { formatDateTime, formatVnd, PAYMENT_STATUS_LABELS } from "@/lib/format"

interface AdminOrdersTabProps {
  orders: OrderPublic[]
  isLoading: boolean
  canDispatch3PL?: boolean
  canCancelPaid?: boolean
}

const NEXT_STAGE: Record<string, { stage: TrackerStage; label: string }> = {
  PENDING: { stage: "CONFIRMED", label: "Xác nhận đơn" },
  CONFIRMED: { stage: "PREPPING", label: "Chuẩn bị nguyên liệu" },
  PREPPING: { stage: "MAKING", label: "Bắt đầu làm bánh" },
  MAKING: { stage: "BAKING", label: "Đưa vào lò nướng" },
  BAKING: { stage: "READY", label: "Hoàn thành ra lò" },
  READY: { stage: "DELIVERING", label: "Bắt đầu giao hàng" },
  DELIVERING: { stage: "COMPLETED", label: "Xác nhận đã giao" },
}

export function AdminOrdersTab({
  orders,
  isLoading,
  canDispatch3PL = false,
  canCancelPaid = false,
}: AdminOrdersTabProps) {
  const queryClient = useQueryClient()
  const [searchCode, setSearchCode] = useState("")
  const [statusFilter, setStatusFilter] = useState("ALL")

  const updateStageMutation = useMutation({
    mutationFn: ({
      subOrderId,
      trackerStage,
      cancelReason,
    }: {
      subOrderId: string
      trackerStage: TrackerStage
      cancelReason?: string
    }) =>
      OrdersService.staffUpdateSubOrderStatus({
        path: { sub_order_id: subOrderId },
        body: {
          tracker_stage: trackerStage,
          cancel_reason: cancelReason,
        },
      }),
    onSuccess: () => {
      toast.success("Đã cập nhật trạng thái đơn hàng!")
      queryClient.invalidateQueries({ queryKey: ["admin-orders"] })
      queryClient.invalidateQueries({ queryKey: ["admin-dashboard"] })
      queryClient.invalidateQueries({ queryKey: ["branch-dashboard"] })
    },
    onError: (err) => {
      toast.error(
        getApiErrorDetail(err, "Không thể cập nhật trạng thái") ??
          "Không thể cập nhật trạng thái",
      )
    },
  })

  const dispatchMutation = useMutation({
    mutationFn: (subOrderId: string) =>
      api.post(`/admin/sub-orders/${subOrderId}/dispatch`),
    onSuccess: () => {
      toast.success("Đã điều phối đơn sang đối tác 3PL (AhaMove/GHN)!")
      queryClient.invalidateQueries({ queryKey: ["admin-orders"] })
    },
    onError: (err) => {
      toast.error(
        getApiErrorDetail(err, "Không thể điều phối tài xế 3PL") ??
          "Không thể điều phối tài xế 3PL",
      )
    },
  })

  const filtered = orders.filter((o) => {
    const matchCode =
      !searchCode.trim() ||
      o.payment_txn_ref.toLowerCase().includes(searchCode.trim().toLowerCase())
    const matchStatus =
      statusFilter === "ALL" ||
      (o.sub_orders ?? []).some((so) => so.status === statusFilter)
    return matchCode && matchStatus
  })

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
          <Input
            className="pl-9"
            placeholder="Tìm theo mã đơn hàng (vd: UNO2026...)"
            value={searchCode}
            onChange={(e) => setSearchCode(e.target.value)}
          />
        </div>
        <select
          className="rounded-md border bg-background px-3 py-2 text-sm"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="ALL">Tất cả trạng thái</option>
          <option value="PENDING">Chờ xác nhận</option>
          <option value="PREPARING">Đang chế biến</option>
          <option value="PACKING">Đang đóng gói</option>
          <option value="DELIVERING">Đang giao hàng</option>
          <option value="COMPLETED">Hoàn thành</option>
          <option value="CANCELLED">Đã hủy</option>
        </select>
      </div>

      {isLoading ? (
        <p className="py-8 text-center text-sm text-muted-foreground">
          Đang tải danh sách đơn hàng...
        </p>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center text-sm text-muted-foreground">
            Không có đơn hàng nào khớp bộ lọc.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {filtered.map((order) => (
            <Card key={order.id}>
              <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-2 pb-3">
                <div>
                  <CardTitle className="flex items-center gap-2 font-mono text-base">
                    {order.payment_txn_ref}
                    <Badge variant="outline">
                      {order.delivery_mode === "PICKUP"
                        ? "Nhận tại quán"
                        : "Giao tận nơi"}
                    </Badge>
                    <Badge variant="secondary">
                      {PAYMENT_STATUS_LABELS[order.payment_status] ??
                        order.payment_status}
                    </Badge>
                  </CardTitle>
                  <CardDescription className="text-xs">
                    {formatDateTime(order.created_at)} ·{" "}
                    {order.payment_method} · Tổng:{" "}
                    <strong>{formatVnd(order.grand_total)}</strong>
                    {order.customer_note && ` · Ghi chú: ${order.customer_note}`}
                  </CardDescription>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {(order.sub_orders ?? []).map((so) => {
                  const stage = so.tracker_stage || "PENDING"
                  const nextAction =
                    so.status !== "CANCELLED" && so.status !== "COMPLETED"
                      ? NEXT_STAGE[stage]
                      : undefined
                  const stageMeta = PIZZA_TRACKER_STAGES.find(
                    (s) => s.key === stage,
                  )
                  return (
                    <div
                      key={so.id}
                      className="space-y-3 rounded-xl border bg-muted/15 p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-sm font-bold">
                          <Store className="size-4 text-red-600" />
                          {so.store_name}
                          <Badge className="bg-red-600 text-white">
                            {stageMeta?.label ?? so.status}
                          </Badge>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {nextAction && (() => {
                            const awaitingOnlinePayment =
                              order.payment_method !== "COD" &&
                              order.payment_status !== "PAID" &&
                              order.payment_status !== "PARTIALLY_REFUNDED"
                            return awaitingOnlinePayment ? (
                              <Badge
                                variant="outline"
                                className="border-amber-400 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800"
                              >
                                Chờ khách thanh toán ({order.payment_method})
                              </Badge>
                            ) : (
                              <Button
                                size="sm"
                                className="gap-1 bg-red-600 text-white hover:bg-red-700"
                                disabled={updateStageMutation.isPending}
                                onClick={() =>
                                  updateStageMutation.mutate({
                                    subOrderId: so.id,
                                    trackerStage: nextAction.stage,
                                  })
                                }
                              >
                                {nextAction.label}
                                <ArrowRight className="size-3.5" />
                              </Button>
                            )
                          })()}
                          {canDispatch3PL &&
                            order.delivery_mode !== "PICKUP" &&
                            (so.status === "PREPARING" ||
                              so.status === "PACKING") &&
                            !so.shipment && (
                              <Button
                                size="sm"
                                variant="secondary"
                                className="gap-1 bg-blue-600 text-white hover:bg-blue-700"
                                disabled={dispatchMutation.isPending}
                                onClick={() => dispatchMutation.mutate(so.id)}
                              >
                                <Truck className="size-3.5" />
                                Gọi 3PL (AhaMove/GHN)
                              </Button>
                            )}
                          {order.delivery_mode === "PICKUP" &&
                            so.status === "PREPARING" && (
                              <Button
                                size="sm"
                                variant="secondary"
                                disabled={updateStageMutation.isPending}
                                onClick={() =>
                                  updateStageMutation.mutate({
                                    subOrderId: so.id,
                                    trackerStage: "COMPLETED",
                                  })
                                }
                              >
                                Khách đã lấy bánh
                              </Button>
                            )}
                          {(so.status === "PENDING" ||
                            so.status === "PREPARING" ||
                            so.status === "PACKING") &&
                            (canCancelPaid ||
                              order.payment_method === "COD" ||
                              (order.payment_status !== "PAID" &&
                                order.payment_status !==
                                  "PARTIALLY_REFUNDED")) && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="gap-1 text-destructive"
                              disabled={updateStageMutation.isPending}
                              onClick={() =>
                                updateStageMutation.mutate({
                                  subOrderId: so.id,
                                  trackerStage: "CANCELLED",
                                  cancelReason: "Nhân viên hủy đơn theo quy trình",
                                })
                              }
                            >
                              <XCircle className="size-3.5" />
                              Hủy đơn
                            </Button>
                          )}
                        </div>
                      </div>

                      <OrderStepper
                        status={so.status}
                        trackerStage={so.tracker_stage}
                        fulfillmentType={so.fulfillment_type}
                        statusHistory={so.status_history}
                      />

                      <div className="space-y-1 text-xs text-muted-foreground">
                        {(so.items ?? []).map((item) => (
                          <div key={item.id} className="flex justify-between">
                            <span>
                              <strong className="text-foreground">
                                {item.quantity}x {item.product_name_snapshot}
                              </strong>
                              {(item.modifiers ?? []).length > 0 &&
                                ` (${(item.modifiers ?? []).map((m) => m.modifier_name_snapshot).join(", ")})`}
                              {item.note && ` · Note: ${item.note}`}
                            </span>
                            <span className="font-medium text-foreground">
                              {formatVnd(item.line_total)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )
                })}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
