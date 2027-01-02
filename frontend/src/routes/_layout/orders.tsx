import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  createFileRoute,
  Link,
  redirect,
  useNavigate,
} from "@tanstack/react-router"
import { AxiosError } from "axios"
import { Headphones, ReceiptText } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import { OrdersService, PaymentsService, ReviewsService } from "@/client"
import { client as apiClient } from "@/client/client.gen"
import {
  CardGridSkeleton,
  QueryEmptyState,
  QueryErrorState,
} from "@/components/Common/QueryState"
import { CancelOrderDialog } from "@/components/Orders/CancelOrderDialog"
import { OrderCard } from "@/components/Orders/OrderCard"
import { ReviewOrderDialog } from "@/components/Orders/ReviewOrderDialog"
import { openSupportChat } from "@/components/Support/SupportChatWidget"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import useAuth, { isLoggedIn } from "@/hooks/useAuth"
import { formatVnd } from "@/lib/format"

export const Route = createFileRoute("/_layout/orders")({
  beforeLoad: async () => {
    if (!isLoggedIn()) {
      throw redirect({ to: "/login" })
    }
  },
  component: OrdersPage,
  head: () => ({
    meta: [{ title: "Đơn hàng của tôi - Unopizza" }],
  }),
})

type StatusFilter = "ALL" | "ACTIVE" | "COMPLETED" | "CANCELLED"

function OrdersPage() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { user: currentUser } = useAuth()
  const isOpsUser = Boolean(
    currentUser?.is_superuser ||
      ["ADMIN", "STAFF", "STORE_MANAGER"].includes(currentUser?.role ?? ""),
  )

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL")
  const [reviewSubOrderId, setReviewSubOrderId] = useState<string | null>(null)
  const [cancelSubOrderId, setCancelSubOrderId] = useState<string | null>(null)
  const [refundTarget, setRefundTarget] = useState<{
    orderId: string
    subOrderId: string
    maxAmount: number
    txnRef: string
  } | null>(null)
  const [refundAmount, setRefundAmount] = useState("")
  const [refundReason, setRefundReason] = useState("")
  const [refundEvidenceUrl, setRefundEvidenceUrl] = useState("")

  const ordersQuery = useQuery({
    queryKey: ["my-orders"],
    queryFn: async () => (await OrdersService.listMyOrders()).data,
    enabled: !isOpsUser,
    refetchInterval: (query) => {
      const list = query.state.data?.data ?? []
      const hasActive = list.some((o) =>
        (o.sub_orders ?? []).some(
          (so) => so.status !== "COMPLETED" && so.status !== "CANCELLED",
        ),
      )
      return hasActive ? 15_000 : false
    },
  })

  const retryVnpayMutation = useMutation({
    mutationFn: (orderId: string) =>
      PaymentsService.createVnpayPaymentUrl({ body: { order_id: orderId } }),
    onSuccess: (res) => {
      toast.success("Đang chuyển hướng sang cổng VNPay Sandbox...")
      window.location.href = res.data.payment_url
    },
    onError: (err) => {
      const detail =
        err instanceof AxiosError
          ? (err.response?.data as { detail?: string })?.detail
          : undefined
      toast.error(detail || "Không thể khởi tạo lại liên kết VNPay")
    },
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
      OrdersService.reorderSubOrder({ path: { sub_order_id: subOrderId } }),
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
    mutationFn: ({
      rating,
      comment,
    }: {
      rating: number
      comment: string | null
    }) =>
      ReviewsService.createReview({
        body: { sub_order_id: reviewSubOrderId!, rating, comment },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["store-reviews"] })
      queryClient.invalidateQueries({ queryKey: ["my-orders"] })
      toast.success("Cảm ơn bạn đã gửi đánh giá!")
      setReviewSubOrderId(null)
    },
    onError: (err) => {
      const detail =
        err instanceof AxiosError
          ? (err.response?.data as { detail?: string })?.detail
          : undefined
      toast.error(detail || "Không thể gửi đánh giá")
    },
  })

  const refundRequestMutation = useMutation({
    mutationFn: async (payload: {
      orderId: string
      subOrderId: string
      amount: number
      reason: string
      evidenceUrl: string
    }) => {
      const res = await apiClient.post({
        url: `/api/v1/orders/${payload.orderId}/refund-request`,
        body: {
          sub_order_id: payload.subOrderId,
          amount: payload.amount,
          reason: payload.reason,
          evidence_url: payload.evidenceUrl || null,
        },
        headers: { "Content-Type": "application/json" },
      })
      if (res.error) {
        const errObj = res.error as { detail?: string }
        throw new Error(errObj?.detail || "Không thể gửi yêu cầu hoàn tiền")
      }
      return res.data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["my-orders"] })
      toast.success("Đã gửi yêu cầu hoàn tiền! Admin sẽ đối soát và phản hồi sớm.")
      setRefundTarget(null)
      setRefundAmount("")
      setRefundReason("")
      setRefundEvidenceUrl("")
    },
    onError: (err) => {
      const msg =
        err instanceof AxiosError
          ? (err.response?.data as { detail?: string })?.detail
          : err instanceof Error
            ? err.message
            : undefined
      toast.error(msg || "Không thể gửi yêu cầu hoàn tiền")
    },
  })

  const allOrders = ordersQuery.data?.data ?? []
  const orders = allOrders.filter((order) => {
    const subs = order.sub_orders ?? []
    if (statusFilter === "ALL") return true
    if (statusFilter === "ACTIVE") {
      return subs.some(
        (so) => so.status !== "COMPLETED" && so.status !== "CANCELLED",
      )
    }
    if (statusFilter === "COMPLETED") {
      return subs.some((so) => so.status === "COMPLETED")
    }
    return subs.some((so) => so.status === "CANCELLED")
  })

  if (isOpsUser) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-amber-300 bg-amber-50/70 p-6 space-y-4">
        <h1 className="text-lg font-extrabold text-amber-950">
          Trang Đơn hàng của tôi chỉ dành cho Khách hàng
        </h1>
        <p className="text-sm text-amber-900">
          Tài khoản nội bộ (<strong>{currentUser?.role}</strong>) quản lý toàn
          bộ đơn hàng tại khu vực Quản trị.
        </p>
        <Button asChild className="bg-[#D9362B] text-white hover:bg-[#B4271D]">
          <Link to="/admin">Mở Quản lý đơn hàng (/admin)</Link>
        </Button>
      </div>
    )
  }

  return (
    <div className="flex w-full min-w-0 flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <ReceiptText className="size-6 text-orange-600" />
            Đơn hàng của tôi
          </h1>
          <p className="text-sm text-muted-foreground">
            Theo dõi tiến trình 4 bước, mã vận đơn 3PL (AhaMove / GHN), thanh
            toán lại VNPay và đặt lại đơn 1 chạm
          </p>
        </div>
        <Tabs
          value={statusFilter}
          onValueChange={(v) => setStatusFilter(v as StatusFilter)}
        >
          <TabsList className="flex h-auto flex-wrap">
            <TabsTrigger value="ALL">Tất cả ({allOrders.length})</TabsTrigger>
            <TabsTrigger value="ACTIVE">Đang xử lý</TabsTrigger>
            <TabsTrigger value="COMPLETED">Hoàn thành</TabsTrigger>
            <TabsTrigger value="CANCELLED">Đã hủy</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {ordersQuery.isLoading ? (
        <CardGridSkeleton count={3} />
      ) : ordersQuery.isError ? (
        <QueryErrorState
          title="Không tải được lịch sử đơn hàng"
          onRetry={() => ordersQuery.refetch()}
        />
      ) : orders.length === 0 ? (
        <QueryEmptyState
          icon={<ReceiptText className="size-10 text-muted-foreground/50" />}
          title="Không có đơn hàng nào trong mục này"
        />
      ) : (
        <div className="space-y-4">
          {orders.map((order) => (
            <div key={order.id} className="space-y-2">
              <OrderCard
                order={order}
                isRetryVnpayPending={retryVnpayMutation.isPending}
                isCancelPending={cancelMutation.isPending}
                isReorderPending={reorderMutation.isPending}
                onRetryVnpay={(id) => retryVnpayMutation.mutate(id)}
                onRequestCancel={(id) => setCancelSubOrderId(id)}
                onReorder={(id) => reorderMutation.mutate(id)}
                onRequestReview={(id) => setReviewSubOrderId(id)}
                onRequestRefund={(target) => {
                  setRefundTarget(target)
                  setRefundAmount(String(target.maxAmount))
                  setRefundReason("")
                  setRefundEvidenceUrl("")
                }}
              />
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-stone-200 bg-muted/30 px-3.5 py-2 dark:border-stone-800">
                <span className="flex items-center gap-1.5 text-[13px] font-semibold text-muted-foreground">
                  <Headphones className="size-3.5 text-red-600" />
                  Hỗ trợ nhanh đơn #{order.id.slice(0, 8).toUpperCase()}:
                </span>
                {[
                  {
                    label: "Cần hỗ trợ đơn hàng này",
                    msg: `Tôi cần hỗ trợ về đơn hàng #${order.id.slice(0, 8).toUpperCase()}.`,
                  },
                  {
                    label: "Báo giao hàng chậm",
                    msg: `Đơn hàng #${order.id.slice(0, 8).toUpperCase()} đang giao chậm hơn dự kiến, nhờ nhân viên kiểm tra giúp.`,
                  },
                  {
                    label: "Báo thiếu món",
                    msg: `Đơn hàng #${order.id.slice(0, 8).toUpperCase()} bị thiếu món so với đơn đặt.`,
                  },
                  {
                    label: "Báo sản phẩm không đúng",
                    msg: `Đơn hàng #${order.id.slice(0, 8).toUpperCase()} bị giao sai sản phẩm.`,
                  },
                  {
                    label: "Liên hệ nhân viên",
                    msg: `Cho tôi kết nối nhân viên CSKH về đơn #${order.id.slice(0, 8).toUpperCase()}.`,
                  },
                ].map((action) => (
                  <Button
                    key={action.label}
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 rounded-lg border-red-200 bg-background text-[12.5px] font-medium hover:border-red-500 hover:bg-red-50 hover:text-red-700"
                    onClick={() =>
                      openSupportChat({
                        mode: "STAFF",
                        orderId: order.id,
                        initialMessage: action.msg,
                      })
                    }
                  >
                    {action.label}
                  </Button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      <CancelOrderDialog
        open={Boolean(cancelSubOrderId)}
        onClose={() => setCancelSubOrderId(null)}
        isPending={cancelMutation.isPending}
        onConfirm={(reason) =>
          cancelMutation.mutate({ subOrderId: cancelSubOrderId!, reason })
        }
      />

      <Dialog
        open={Boolean(refundTarget)}
        onOpenChange={(open) => !open && setRefundTarget(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Yêu cầu hoàn tiền đơn hàng</DialogTitle>
            <DialogDescription>
              Mã giao dịch: <strong>{refundTarget?.txnRef}</strong> · Hạn mức
              tối đa:{" "}
              <strong>{formatVnd(refundTarget?.maxAmount ?? 0)}</strong>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="refund-amount">Số tiền yêu cầu hoàn (VND)</Label>
              <Input
                id="refund-amount"
                type="number"
                min={1000}
                max={refundTarget?.maxAmount ?? 0}
                value={refundAmount}
                onChange={(e) => setRefundAmount(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="refund-reason">Lý do yêu cầu hoàn tiền</Label>
              <textarea
                id="refund-reason"
                rows={3}
                className="flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                placeholder="Mô tả chi tiết tình trạng đơn hàng (thiếu món, bánh hỏng, sai topping...)"
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="refund-evidence">
                Link ảnh bằng chứng (tùy chọn)
              </Label>
              <Input
                id="refund-evidence"
                placeholder="https://..."
                value={refundEvidenceUrl}
                onChange={(e) => setRefundEvidenceUrl(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRefundTarget(null)}>
              Hủy
            </Button>
            <Button
              disabled={
                refundRequestMutation.isPending ||
                refundReason.trim().length < 5 ||
                Number(refundAmount) <= 0
              }
              onClick={() => {
                if (!refundTarget) return
                refundRequestMutation.mutate({
                  orderId: refundTarget.orderId,
                  subOrderId: refundTarget.subOrderId,
                  amount: Number(refundAmount),
                  reason: refundReason.trim(),
                  evidenceUrl: refundEvidenceUrl.trim(),
                })
              }}
            >
              Gửi yêu cầu hoàn tiền
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ReviewOrderDialog
        open={Boolean(reviewSubOrderId)}
        onClose={() => setReviewSubOrderId(null)}
        isPending={reviewMutation.isPending}
        onSubmit={(rating, comment) =>
          reviewMutation.mutate({ rating, comment })
        }
      />
    </div>
  )
}
