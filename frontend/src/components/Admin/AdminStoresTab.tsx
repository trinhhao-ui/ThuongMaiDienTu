import { AlertTriangle } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import type { StorePublic, StoreStatus } from "@/client"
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { STORE_STATUS_LABELS } from "@/lib/format"

interface AdminStoresTabProps {
  stores: StorePublic[]
  isPending: boolean
  onUpdateStore: (payload: {
    storeId: string
    status: StoreStatus
    commissionRate?: number
  }) => void
}

export function AdminStoresTab({
  stores,
  isPending,
  onUpdateStore,
}: AdminStoresTabProps) {
  const [commissionEdits, setCommissionEdits] = useState<
    Record<string, string>
  >({})
  const [suspendTarget, setSuspendTarget] = useState<StorePublic | null>(null)

  const handleApprove = (storeId: string, rawPct: string) => {
    const pct = Number(rawPct)
    if (Number.isNaN(pct) || pct < 0 || pct > 100) {
      toast.error("Tỷ lệ hoa hồng phải nằm trong khoảng 0% đến 100%")
      return
    }
    onUpdateStore({
      storeId,
      status: "APPROVED",
      commissionRate: pct / 100,
    })
  }

  return (
    <>
      <Card>
        <CardContent className="overflow-x-auto pt-6">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Tên cửa hàng</TableHead>
                <TableHead>Khu vực</TableHead>
                <TableHead>Trạng thái</TableHead>
                <TableHead>Hoa hồng (%)</TableHead>
                <TableHead className="text-right">Phê duyệt</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {stores.map((st) => {
                const rateVal =
                  commissionEdits[st.id] ??
                  String(Math.round((st.commission_rate ?? 0.15) * 100))
                return (
                  <TableRow key={st.id}>
                    <TableCell className="font-medium">{st.name}</TableCell>
                    <TableCell>{st.district}</TableCell>
                    <TableCell>
                      <Badge
                        className={
                          st.status === "APPROVED"
                            ? "bg-emerald-600 text-white"
                            : ""
                        }
                        variant={
                          st.status === "SUSPENDED"
                            ? "destructive"
                            : "secondary"
                        }
                      >
                        {STORE_STATUS_LABELS[st.status] ?? st.status}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Input
                        className="w-20"
                        type="number"
                        min={0}
                        max={100}
                        value={rateVal}
                        onChange={(e) =>
                          setCommissionEdits((prev) => ({
                            ...prev,
                            [st.id]: e.target.value,
                          }))
                        }
                      />
                    </TableCell>
                    <TableCell className="space-x-2 text-right">
                      <Button
                        size="sm"
                        disabled={isPending}
                        className="bg-emerald-600 hover:bg-emerald-700"
                        onClick={() => handleApprove(st.id, rateVal)}
                      >
                        Duyệt / Lưu %
                      </Button>
                      {st.status !== "SUSPENDED" && (
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={isPending}
                          onClick={() => setSuspendTarget(st)}
                        >
                          Tạm khóa
                        </Button>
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
        open={Boolean(suspendTarget)}
        onOpenChange={(o) => !o && setSuspendTarget(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="size-5" />
              Xác nhận tạm khóa gian hàng
            </DialogTitle>
            <DialogDescription>
              Gian hàng <strong>{suspendTarget?.name}</strong> sẽ bị ẩn khỏi
              trang chủ và không thể nhận thêm đơn hàng mới.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setSuspendTarget(null)}>
              Hủy
            </Button>
            <Button
              variant="destructive"
              disabled={isPending}
              onClick={() => {
                if (suspendTarget) {
                  onUpdateStore({
                    storeId: suspendTarget.id,
                    status: "SUSPENDED",
                  })
                  setSuspendTarget(null)
                }
              }}
            >
              Xác nhận tạm khóa
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
