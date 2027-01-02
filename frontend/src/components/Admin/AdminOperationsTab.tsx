import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { AxiosError } from "axios"
import { AlertTriangle, Bike, Minus, Package, Plus, Send } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import { OperationsService, OrdersService } from "@/client"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { getApiErrorDetail } from "@/lib/api"
import { formatVnd } from "@/lib/format"

export function AdminOperationsTab({
  canManageInventory,
  canManageDrivers,
  canStockIn = false,
}: {
  canManageInventory: boolean
  canManageDrivers: boolean
  canStockIn?: boolean
}) {
  const queryClient = useQueryClient()
  const [selectedOrderByDriver, setSelectedOrderByDriver] = useState<
    Record<string, string>
  >({})

  const ingQuery = useQuery({
    queryKey: ["admin-kitchen-ingredients"],
    queryFn: async () => (await OperationsService.listIngredients()).data,
    enabled: canManageInventory,
  })

  const driversQuery = useQuery({
    queryKey: ["admin-drivers"],
    queryFn: async () => (await OperationsService.listDrivers()).data,
    enabled: canManageDrivers,
  })

  const ordersForDispatchQuery = useQuery({
    queryKey: ["admin-orders"],
    queryFn: async () => (await OrdersService.adminListOrders()).data,
    enabled: canManageDrivers,
  })

  const assignableSubOrders = (ordersForDispatchQuery.data?.data ?? []).flatMap(
    (order) =>
      order.delivery_mode === "PICKUP"
        ? []
        : (order.sub_orders ?? [])
            .filter(
              (so) =>
                (so.status === "PREPARING" || so.status === "PACKING") &&
                !so.shipment,
            )
            .map((so) => ({
              subOrderId: so.id,
              storeId: so.store_id,
              label: `${order.payment_txn_ref} · ${so.store_name} (${formatVnd(so.customer_paid)})`,
            })),
  )

  const adjustMutation = useMutation({
    mutationFn: ({
      id,
      action,
      qty,
    }: {
      id: string
      action: "IN" | "OUT"
      qty: number
    }) =>
      OperationsService.adjustIngredientStock({
        path: { ingredient_id: id },
        body: {
          action,
          qty,
          note: action === "IN" ? "Nhập bổ sung kho bếp" : "Xuất chế biến đơn hàng",
        },
      }),
    onSuccess: () => {
      toast.success("Đã cập nhật tồn kho nguyên liệu!")
      queryClient.invalidateQueries({ queryKey: ["admin-kitchen-ingredients"] })
      queryClient.invalidateQueries({ queryKey: ["admin-bom-consumption"] })
    },
    onError: (err) => {
      const detail =
        (err instanceof AxiosError
          ? (err.response?.data as { detail?: string } | undefined)?.detail
          : undefined) ?? "Không thể điều chỉnh tồn kho"
      toast.error(detail)
    },
  })

  const driverStatusMutation = useMutation({
    mutationFn: ({
      id,
      status,
      subOrderId,
    }: {
      id: string
      status: "AVAILABLE" | "BUSY" | "OFFLINE"
      subOrderId?: string | null
    }) =>
      OperationsService.assignDriverOrder({
        path: { driver_id: id },
        body: {
          status,
          ...(subOrderId ? { sub_order_id: subOrderId } : {}),
        },
      }),
    onSuccess: (_, vars) => {
      toast.success(
        vars.subOrderId
          ? "Đã giao đơn cho tài xế nội bộ & chuyển trạng thái Đang giao!"
          : "Đã cập nhật trạng thái tài xế!",
      )
      queryClient.invalidateQueries({ queryKey: ["admin-drivers"] })
      queryClient.invalidateQueries({ queryKey: ["admin-orders"] })
    },
    onError: (err) => {
      toast.error(
        getApiErrorDetail(err, "Không thể điều phối tài xế") ??
          "Không thể điều phối tài xế",
      )
    },
  })

  return (
    <div className="space-y-6">
      {canManageInventory && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Package className="size-4 text-red-600" />
                Quản lý Kho Nguyên Liệu Bếp Pizza ({ingQuery.data?.count ?? 0})
              </CardTitle>
              <CardDescription>
                Cảnh báo sắp hết hàng tự động, kiểm soát nhập/xuất không cho phép
                tồn kho âm
              </CardDescription>
            </div>
            {(ingQuery.data?.low_stock_count ?? 0) > 0 && (
              <Badge variant="destructive" className="gap-1">
                <AlertTriangle className="size-3.5" />
                {ingQuery.data?.low_stock_count} nguyên liệu sắp hết!
              </Badge>
            )}
          </CardHeader>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-left text-sm">
              <thead className="border-y bg-muted/40 text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5">Nguyên liệu</th>
                  <th className="px-4 py-2.5">Nhóm</th>
                  <th className="px-4 py-2.5 text-right">Tồn kho</th>
                  <th className="px-4 py-2.5 text-right">Ngưỡng cảnh báo</th>
                  <th className="px-4 py-2.5 text-right">Đơn giá vốn</th>
                  <th className="px-4 py-2.5 text-right">Nhập / Xuất nhanh</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {(ingQuery.data?.data ?? []).map((ing) => {
                  const qty = ing.stock_qty ?? 0
                  const minT = ing.min_threshold ?? 0
                  const isLow = qty <= minT
                  return (
                    <tr key={ing.id} className="hover:bg-muted/20">
                      <td className="px-4 py-2.5 font-semibold">
                        {ing.name}
                        {isLow && (
                          <Badge
                            variant="destructive"
                            className="ml-2 text-[10px]"
                          >
                            Sắp hết
                          </Badge>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-muted-foreground">
                        {ing.category}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-bold ${isLow ? "text-destructive" : "text-emerald-600"}`}
                      >
                        {qty} {ing.unit}
                      </td>
                      <td className="px-4 py-2.5 text-right text-xs text-muted-foreground">
                        {minT} {ing.unit}
                      </td>
                      <td className="px-4 py-2.5 text-right text-xs">
                        {formatVnd(ing.cost_per_unit ?? 0)}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="flex justify-end gap-1">
                          {canStockIn && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 gap-1 px-2 text-xs"
                              disabled={adjustMutation.isPending || !ing.id}
                              onClick={() =>
                                ing.id &&
                                adjustMutation.mutate({
                                  id: ing.id,
                                  action: "IN",
                                  qty: 5,
                                })
                              }
                            >
                              <Plus className="size-3" />
                              Nhập 5
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 gap-1 px-2 text-xs"
                            disabled={adjustMutation.isPending || !ing.id}
                            onClick={() =>
                              ing.id &&
                              adjustMutation.mutate({
                                id: ing.id,
                                action: "OUT",
                                qty: 1,
                              })
                            }
                          >
                            <Minus className="size-3" />
                            Xuất 1
                          </Button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {canManageDrivers && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Bike className="size-4 text-red-600" />
              Đội ngũ Tài xế Giao hàng Nội bộ ({driversQuery.data?.count ?? 0})
            </CardTitle>
            <CardDescription>
              Quản lý trạng thái sẵn sàng và lịch sử giao hàng nội bộ (chế độ vận
              hành cửa hàng)
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-3">
            {(driversQuery.data?.data ?? []).map((drv) => {
              const drvId = drv.id ?? ""
              const matchingOrders = assignableSubOrders.filter(
                (o) => !drv.store_id || o.storeId === drv.store_id,
              )
              const chosenSubId = selectedOrderByDriver[drvId] ?? ""
              return (
                <div
                  key={drv.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border p-4 text-sm"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold">{drv.full_name}</span>
                      <Badge
                        className={
                          drv.status === "AVAILABLE"
                            ? "bg-emerald-600 text-white"
                            : drv.status === "BUSY"
                              ? "bg-amber-500 text-stone-950"
                              : "bg-stone-500 text-white"
                        }
                      >
                        {drv.status}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      SĐT: {drv.phone} · Biển số: {drv.vehicle_plate}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Đã giao thành công:{" "}
                      <strong className="text-foreground">
                        {drv.completed_deliveries} đơn
                      </strong>
                    </p>
                    {drv.active_sub_order_id && (
                      <p className="mt-1 font-mono text-[11px] font-semibold text-amber-700">
                        Đang giao đơn: {drv.active_sub_order_id.slice(0, 8)}...
                      </p>
                    )}
                  </div>

                  {drv.status === "AVAILABLE" && matchingOrders.length > 0 && (
                    <div className="space-y-1.5 rounded-lg bg-muted/40 p-2">
                      <select
                        className="w-full rounded border bg-background px-2 py-1 text-xs"
                        value={chosenSubId}
                        onChange={(e) =>
                          setSelectedOrderByDriver((prev) => ({
                            ...prev,
                            [drvId]: e.target.value,
                          }))
                        }
                      >
                        <option value="">-- Chọn đơn đang bếp để giao --</option>
                        {matchingOrders.map((o) => (
                          <option key={o.subOrderId} value={o.subOrderId}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                      <Button
                        size="sm"
                        className="h-7 w-full gap-1 bg-red-600 text-xs text-white hover:bg-red-700"
                        disabled={!chosenSubId || driverStatusMutation.isPending}
                        onClick={() =>
                          drvId &&
                          chosenSubId &&
                          driverStatusMutation.mutate({
                            id: drvId,
                            status: "BUSY",
                            subOrderId: chosenSubId,
                          })
                        }
                      >
                        <Send className="size-3" />
                        Giao đơn nội bộ
                      </Button>
                    </div>
                  )}

                  <div className="flex gap-1.5">
                    {(["AVAILABLE", "BUSY", "OFFLINE"] as const).map((st) => (
                      <Button
                        key={st}
                        size="sm"
                        variant={drv.status === st ? "default" : "outline"}
                        className="h-7 flex-1 text-[11px]"
                        disabled={driverStatusMutation.isPending}
                        onClick={() =>
                          drv.id &&
                          driverStatusMutation.mutate({ id: drv.id, status: st })
                        }
                      >
                        {st}
                      </Button>
                    ))}
                  </div>
                </div>
              )
            })}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
