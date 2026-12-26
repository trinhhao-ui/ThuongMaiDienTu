import { useQuery, useQueryClient } from "@tanstack/react-query"
import { createFileRoute, Link } from "@tanstack/react-router"
import { CheckCircle2, Clock, XCircle } from "lucide-react"
import { useEffect } from "react"

import type { PaymentStatusResponse } from "@/client"
import { client } from "@/client/client.gen"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"

export const Route = createFileRoute("/_layout/payment/vnpay-return")({
  component: VNPayReturnPage,
  head: () => ({
    meta: [{ title: "Kết quả thanh toán VNPay - Unopizza" }],
  }),
})

function VNPayReturnPage() {
  const queryClient = useQueryClient()
  const searchStr = typeof window !== "undefined" ? window.location.search : ""

  const verifyQuery = useQuery<PaymentStatusResponse>({
    queryKey: ["vnpay-return", searchStr],
    queryFn: async () => {
      const res = await client.get({
        url: `/api/v1/payments/vnpay/return${searchStr}`,
      })
      return res.data as PaymentStatusResponse
    },
    enabled: searchStr.length > 0,
    retry: false,
  })

  useEffect(() => {
    if (verifyQuery.data) {
      queryClient.invalidateQueries({ queryKey: ["my-orders"] })
    }
  }, [verifyQuery.data, queryClient])

  return (
    <div className="mx-auto max-w-lg py-10">
      <Card>
        <CardHeader>
          <CardTitle>Kết quả thanh toán VNPay Sandbox</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {verifyQuery.isLoading ? (
            <p className="text-sm text-muted-foreground">
              Đang xác thực chữ ký HMAC-SHA512 từ VNPay...
            </p>
          ) : verifyQuery.isError ? (
            <div className="flex items-center gap-2 text-destructive">
              <XCircle className="size-5" />
              <span>
                Chữ ký không hợp lệ hoặc giao dịch chưa được xác nhận.
              </span>
            </div>
          ) : verifyQuery.data ? (
            <div className="space-y-2">
              {verifyQuery.data.payment_status === "PAID" ? (
                <div className="flex items-center gap-2 font-semibold text-emerald-600">
                  <CheckCircle2 className="size-5" />
                  <span>
                    Thanh toán thành công: {verifyQuery.data.payment_status} (
                    {verifyQuery.data.txn_ref})
                  </span>
                </div>
              ) : verifyQuery.data.payment_status === "FAILED" ? (
                <div className="flex items-center gap-2 font-semibold text-destructive">
                  <XCircle className="size-5" />
                  <span>
                    Thanh toán thất bại / đã hủy:{" "}
                    {verifyQuery.data.payment_status} (
                    {verifyQuery.data.txn_ref})
                  </span>
                </div>
              ) : (
                <div className="flex items-center gap-2 font-semibold text-amber-600">
                  <Clock className="size-5" />
                  <span>
                    Đang chờ xác nhận: {verifyQuery.data.payment_status} (
                    {verifyQuery.data.txn_ref})
                  </span>
                </div>
              )}
              <p className="text-sm text-muted-foreground">
                {verifyQuery.data.message}
              </p>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Không có tham số trả về từ cổng thanh toán.
            </p>
          )}
          <Button asChild className="w-full">
            <Link to="/orders">Xem danh sách đơn hàng</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
