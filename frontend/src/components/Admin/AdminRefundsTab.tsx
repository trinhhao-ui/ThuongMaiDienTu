import { CheckCircle2, RotateCcw, XCircle } from "lucide-react"
import { useState } from "react"

import type { RefundRecordPublic, RefundStatus } from "@/client"
import { QueryEmptyState } from "@/components/Common/QueryState"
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
  DialogFooter,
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
import { formatVnd, REFUND_STATUS_LABELS } from "@/lib/format"

interface AdminRefundsTabProps {
  refunds: RefundRecordPublic[]
  isResolving: boolean
  onResolve: (payload: {
    refundId: string
    status: RefundStatus
    resolutionNote: string
    gatewayRefundId?: string
  }) => void
}

export function AdminRefundsTab({
  refunds,
  isResolving,
  onResolve,
}: AdminRefundsTabProps) {
  const [target, setTarget] = useState<{
    record: RefundRecordPublic
    nextStatus: RefundStatus
  } | null>(null)
  const [note, setNote] = useState("")
  const [gatewayRefundId, setGatewayRefundId] = useState("")

  if (refunds.length === 0) {
    return (
      <QueryEmptyState
        icon={<RotateCcw className="size-10 text-muted-foreground/50" />}
        title="Không có yêu cầu hoàn tiền nào"
        description="Các đơn online bị hủy sau thanh toán hoặc IPN VNPay đến trễ sẽ tự động ghi vào sổ cái hoàn tiền tại đây."
      />
    )
  }

  return (
    <>
      <Card className="w-full min-w-0">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <RotateCcw className="size-4 text-orange-600" />
            Sổ cái Hoàn tiền ({refunds.length})
          </CardTitle>
          <CardDescription>
            Đối soát và xác nhận hoàn tiền thủ công sau khi xử lý hoàn trả trên
            cổng VNPay / Ngân hàng
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Mã GD</TableHead>
                <TableHead>Số tiền hoàn</TableHead>
                <TableHead>Lý do</TableHead>
                <TableHead>Trạng thái</TableHead>
                <TableHead>Ghi chú đối soát</TableHead>
                <TableHead className="text-right">Thao tác</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {refunds.map((rec) => {
                const isPending = rec.status === "PENDING"
                return (
                  <TableRow key={rec.id}>
                    <TableCell className="align-top font-mono text-xs">
                      <div>
                        {rec.payment_txn_ref || rec.order_id.slice(0, 8)}
                      </div>
                      <div className="mt-0.5 text-[11px] text-muted-foreground">
                        {new Date(rec.created_at).toLocaleString("vi-VN")}
                      </div>
                    </TableCell>
                    <TableCell className="align-top whitespace-nowrap font-semibold text-orange-600">
                      {formatVnd(rec.amount)}
                    </TableCell>
                    <TableCell className="max-w-[260px] align-top whitespace-normal text-xs">
                      {rec.reason}
                    </TableCell>
                    <TableCell className="align-top">
                      <Badge
                        variant={
                          rec.status === "COMPLETED"
                            ? "default"
                            : rec.status === "REJECTED"
                              ? "destructive"
                              : "secondary"
                        }
                        className={
                          rec.status === "COMPLETED"
                            ? "bg-emerald-600 text-white"
                            : ""
                        }
                      >
                        {REFUND_STATUS_LABELS[rec.status] ?? rec.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="max-w-[200px] align-top whitespace-normal text-xs text-muted-foreground">
                      {(rec as RefundRecordPublic & { gateway_refund_id?: string | null })
                        .gateway_refund_id && (
                        <div className="mb-0.5 font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                          Ref:{" "}
                          {
                            (
                              rec as RefundRecordPublic & {
                                gateway_refund_id?: string | null
                              }
                            ).gateway_refund_id
                          }
                        </div>
                      )}
                      {rec.resolution_note || "—"}
                      {rec.resolved_at && (
                        <div className="mt-0.5 text-[11px]">
                          {new Date(rec.resolved_at).toLocaleString("vi-VN")}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="align-top text-right">
                      {isPending ? (
                        <div className="flex flex-wrap justify-end gap-1.5">
                          <Button
                            size="sm"
                            className="h-7 gap-1 bg-emerald-600 text-xs hover:bg-emerald-700"
                            disabled={isResolving}
                            onClick={() => {
                              setNote("")
                              setGatewayRefundId("")
                              setTarget({
                                record: rec,
                                nextStatus: "COMPLETED",
                              })
                            }}
                          >
                            <CheckCircle2 className="size-3.5" />
                            Xác nhận đã hoàn
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 gap-1 text-xs text-destructive"
                            disabled={isResolving}
                            onClick={() => {
                              setNote("")
                              setGatewayRefundId("")
                              setTarget({
                                record: rec,
                                nextStatus: "REJECTED",
                              })
                            }}
                          >
                            <XCircle className="size-3.5" />
                            Từ chối
                          </Button>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          Đã chốt
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog
        open={Boolean(target)}
        onOpenChange={(o) => !o && setTarget(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {target?.nextStatus === "COMPLETED"
                ? "Xác nhận đã hoàn tiền cho khách"
                : "Từ chối yêu cầu hoàn tiền"}
            </DialogTitle>
            <DialogDescription>
              Mã giao dịch: {target?.record.payment_txn_ref} · Số tiền:{" "}
              <strong>{formatVnd(target?.record.amount ?? 0)}</strong>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            {target?.nextStatus === "COMPLETED" && (
              <div className="space-y-1.5">
                <Label htmlFor="refund-gateway-id">
                  Mã giao dịch hoàn tiền VNPay / Ngân hàng (Đối soát)
                </Label>
                <Input
                  id="refund-gateway-id"
                  placeholder="vd: VNPAY-REF-20270102-001"
                  value={gatewayRefundId}
                  onChange={(e) => setGatewayRefundId(e.target.value)}
                />
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="refund-resolution-note">Ghi chú đối soát</Label>
              <Input
                id="refund-resolution-note"
                placeholder="Đã xác nhận hoàn trả về tài khoản khách hàng"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTarget(null)}>
              Hủy
            </Button>
            <Button
              variant={
                target?.nextStatus === "REJECTED" ? "destructive" : "default"
              }
              disabled={isResolving}
              onClick={() => {
                if (!target) return
                onResolve({
                  refundId: target.record.id,
                  status: target.nextStatus,
                  resolutionNote: note.trim(),
                  gatewayRefundId: gatewayRefundId.trim() || undefined,
                })
                setTarget(null)
              }}
            >
              Xác nhận
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
