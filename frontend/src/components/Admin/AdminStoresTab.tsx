import { AlertTriangle, MapPin } from "lucide-react"
import { useState } from "react"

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
  }) => void
}

export function AdminStoresTab({
  stores,
  isPending,
  onUpdateStore,
}: AdminStoresTabProps) {
  const [suspendTarget, setSuspendTarget] = useState<StorePublic | null>(null)

  return (
    <>
      <Card>
        <CardContent className="overflow-x-auto pt-6">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Tên chi nhánh UnoPizza</TableHead>
                <TableHead>Địa chỉ &amp; Khu vực</TableHead>
                <TableHead>Trạng thái chi nhánh</TableHead>
                <TableHead>Nhận đơn bếp</TableHead>
                <TableHead className="text-right">Điều hành</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {stores.map((st) => (
                <TableRow key={st.id}>
                  <TableCell className="font-semibold">{st.name}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="size-3.5 text-[#D9362B]" />
                      {st.address}, {st.district}
                    </span>
                  </TableCell>
                  <TableCell>
                    <Badge
                      className={
                        st.status === "APPROVED"
                          ? "bg-emerald-600 text-white"
                          : ""
                      }
                      variant={
                        st.status === "SUSPENDED" ? "destructive" : "secondary"
                      }
                    >
                      {STORE_STATUS_LABELS[st.status] ?? st.status}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant="outline"
                      className={
                        st.is_accepting_orders
                          ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                          : "border-amber-300 bg-amber-50 text-amber-800"
                      }
                    >
                      {st.is_accepting_orders ? "Đang nhận đơn" : "Tạm ngưng bếp"}
                    </Badge>
                  </TableCell>
                  <TableCell className="space-x-2 text-right">
                    {st.status !== "APPROVED" && (
                      <Button
                        size="sm"
                        disabled={isPending}
                        className="bg-emerald-600 hover:bg-emerald-700"
                        onClick={() =>
                          onUpdateStore({
                            storeId: st.id,
                            status: "APPROVED",
                          })
                        }
                      >
                        Mở hoạt động
                      </Button>
                    )}
                    {st.status !== "SUSPENDED" && (
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={isPending}
                        onClick={() => setSuspendTarget(st)}
                      >
                        Tạm đóng
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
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
              Xác nhận tạm đóng chi nhánh
            </DialogTitle>
            <DialogDescription>
              Chi nhánh <strong>{suspendTarget?.name}</strong> sẽ tạm ẩn khỏi hệ
              thống đặt hàng và tự động định tuyến đơn sang các chi nhánh khác.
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
              Xác nhận tạm đóng
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
