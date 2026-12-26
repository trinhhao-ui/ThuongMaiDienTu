import {
  useMutation,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query"
import { createFileRoute, redirect } from "@tanstack/react-router"
import {
  BarChart3,
  CheckCircle2,
  ShieldCheck,
  Store as StoreIcon,
  TicketPercent,
  Truck,
  Users,
  XCircle,
} from "lucide-react"
import { Suspense, useState } from "react"
import { toast } from "sonner"

import {
  AnalyticsService,
  type DiscountType,
  OrdersService,
  type StoreStatus,
  StoresService,
  type UserPublic,
  UsersService,
  VouchersService,
} from "@/client"
import AddUser from "@/components/Admin/AddUser"
import { columns, type UserTableData } from "@/components/Admin/columns"
import { DataTable } from "@/components/Common/DataTable"
import PendingUsers from "@/components/Pending/PendingUsers"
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
import { Label } from "@/components/ui/label"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import useAuth from "@/hooks/useAuth"
import {
  CARRIER_STATUS_LABELS,
  formatVnd,
  ORDER_STATUS_LABELS,
  STORE_STATUS_LABELS,
} from "@/lib/format"

function getUsersQueryOptions() {
  return {
    queryFn: async () =>
      (await UsersService.readUsers({ query: { skip: 0, limit: 100 } })).data,
    queryKey: ["users"],
  }
}

export const Route = createFileRoute("/_layout/admin")({
  component: AdminDashboardPage,
  beforeLoad: async () => {
    const { data: user } = await UsersService.readUserMe()
    if (!user.is_superuser && user.role !== "ADMIN") {
      throw redirect({
        to: "/",
      })
    }
  },
  head: () => ({
    meta: [{ title: "Quản trị Sàn - Unopizza" }],
  }),
})

function UsersTableContent() {
  const { user: currentUser } = useAuth()
  const { data: users } = useSuspenseQuery(getUsersQueryOptions())

  const tableData: UserTableData[] = users.data.map((user: UserPublic) => ({
    ...user,
    isCurrentUser: currentUser?.id === user.id,
  }))

  return <DataTable columns={columns} data={tableData} />
}

function AdminDashboardPage() {
  const queryClient = useQueryClient()
  const [commissionEdits, setCommissionEdits] = useState<
    Record<string, string>
  >({})

  // Platform voucher form
  const [vCode, setVCode] = useState("")
  const [vType, setVType] = useState<DiscountType>("FIXED")
  const [vValue, setVValue] = useState("30000")
  const [vMinOrder, setVMinOrder] = useState("150000")

  const adminDashQuery = useQuery({
    queryKey: ["admin-dashboard"],
    queryFn: async () => (await AnalyticsService.getAdminDashboard()).data,
  })

  const storesQuery = useQuery({
    queryKey: ["admin-stores"],
    queryFn: async () => (await StoresService.adminListStores()).data,
  })

  const vouchersQuery = useQuery({
    queryKey: ["admin-vouchers"],
    queryFn: async () =>
      (
        await VouchersService.listActiveVouchers({
          query: { scope: "PLATFORM" },
        })
      ).data,
  })

  const adminOrdersQuery = useQuery({
    queryKey: ["admin-orders"],
    queryFn: async () => (await OrdersService.adminListOrders()).data,
  })

  const updateStoreStatusMutation = useMutation({
    mutationFn: ({
      storeId,
      status,
      commissionRate,
    }: {
      storeId: string
      status: StoreStatus
      commissionRate?: number
    }) =>
      StoresService.adminUpdateStoreStatus({
        path: { store_id: storeId },
        body: {
          status,
          commission_rate: commissionRate ?? null,
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-stores"] })
      queryClient.invalidateQueries({ queryKey: ["stores"] })
      toast.success("Đã cập nhật trạng thái & hoa hồng gian hàng!")
    },
    onError: () => toast.error("Cập nhật gian hàng thất bại"),
  })

  const createPlatformVoucherMutation = useMutation({
    mutationFn: () => {
      const now = new Date()
      const end = new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000)
      return VouchersService.adminCreatePlatformVoucher({
        body: {
          code: vCode.trim().toUpperCase(),
          discount_type: vType,
          discount_value: Number(vValue),
          min_order_amount: Number(vMinOrder),
          max_discount: vType === "PERCENT" ? 50000 : null,
          usage_limit: 500,
          valid_from: now.toISOString(),
          valid_to: end.toISOString(),
        },
      })
    },
    onSuccess: () => {
      setVCode("")
      queryClient.invalidateQueries({ queryKey: ["admin-vouchers"] })
      toast.success("Đã tạo voucher sàn mới!")
    },
    onError: () => toast.error("Mã voucher sàn bị trùng hoặc không hợp lệ"),
  })

  const dash = adminDashQuery.data
  const recentSubOrdersWithShipments = (adminOrdersQuery.data?.data ?? [])
    .flatMap((o) =>
      (o.sub_orders ?? []).map((so) => ({
        ...so,
        payment_txn_ref: o.payment_txn_ref,
        order_fulfillment: o.fulfillment_type,
      })),
    )
    .slice(0, 15)

  return (
    <div className="flex w-full min-w-0 flex-col gap-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <ShieldCheck className="size-6 text-orange-600" />
          Quản trị Sàn Unopizza
        </h1>
        <p className="text-sm text-muted-foreground">
          Đối soát dòng tiền GMV, phê duyệt gian hàng, thống kê lý do hủy, theo
          dõi vận đơn 3PL và voucher toàn sàn
        </p>
      </div>

      {/* Platform KPI Cards */}
      {dash && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>
                GMV hoàn thành (sau voucher quán)
              </CardDescription>
              <CardTitle className="text-2xl">{formatVnd(dash.gmv)}</CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Tổng doanh thu hoa hồng sàn</CardDescription>
              <CardTitle className="text-2xl text-orange-600">
                {formatVnd(dash.total_platform_fee)}
              </CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Tổng chi trả Merchant</CardDescription>
              <CardTitle className="text-2xl text-emerald-600">
                {formatVnd(dash.total_merchant_payout)}
              </CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Sai lệch đối soát / Tỷ lệ hủy</CardDescription>
              <CardTitle className="flex items-center gap-2 text-2xl">
                <CheckCircle2 className="size-5 text-emerald-600" />
                {formatVnd(dash.reconciliation_diff)}
                <span className="text-sm font-normal text-muted-foreground">
                  ({Math.round(dash.cancellation_rate * 100)}% hủy)
                </span>
              </CardTitle>
            </CardHeader>
          </Card>
        </div>
      )}

      <Tabs defaultValue="ANALYTICS">
        <TabsList>
          <TabsTrigger value="ANALYTICS" className="gap-1.5">
            <BarChart3 className="size-4" />
            Top Cửa hàng &amp; Đối soát
          </TabsTrigger>
          <TabsTrigger value="STORES" className="gap-1.5">
            <StoreIcon className="size-4" />
            Duyệt Gian hàng ({storesQuery.data?.count ?? 0})
          </TabsTrigger>
          <TabsTrigger value="VOUCHERS" className="gap-1.5">
            <TicketPercent className="size-4" />
            Voucher Sàn
          </TabsTrigger>
          <TabsTrigger value="USERS" className="gap-1.5">
            <Users className="size-4" />
            Tài khoản
          </TabsTrigger>
        </TabsList>

        <TabsContent value="ANALYTICS" className="mt-4 space-y-6">
          <div className="grid gap-6 lg:grid-cols-3">
            <Card className="min-w-0 lg:col-span-2">
              <CardHeader>
                <CardTitle className="text-base">
                  Xếp hạng cửa hàng theo GMV hoàn tất
                </CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Cửa hàng</TableHead>
                      <TableHead>Đơn hoàn tất</TableHead>
                      <TableHead>GMV</TableHead>
                      <TableHead>Hoa hồng sàn</TableHead>
                      <TableHead>Chi trả Merchant</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(dash?.top_stores ?? []).map((st) => (
                      <TableRow key={st.store_id}>
                        <TableCell className="font-medium">
                          {st.store_name}
                        </TableCell>
                        <TableCell>{st.completed_orders}</TableCell>
                        <TableCell>{formatVnd(st.gmv)}</TableCell>
                        <TableCell className="text-orange-600">
                          {formatVnd(st.platform_fee)}
                        </TableCell>
                        <TableCell className="text-emerald-600">
                          {formatVnd(st.merchant_payout)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            {/* Cancel Reasons Breakdown */}
            <Card className="min-w-0">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <XCircle className="size-4 text-destructive" />
                  Thống kê lý do hủy đơn
                </CardTitle>
                <CardDescription>
                  Tổng {dash?.cancelled_sub_orders ?? 0} đơn con bị hủy (
                  {Math.round((dash?.cancellation_rate ?? 0) * 100)}%)
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {(dash?.cancel_reasons ?? []).length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    Chưa ghi nhận đơn hàng nào bị hủy.
                  </p>
                ) : (
                  (dash?.cancel_reasons ?? []).map((item) => {
                    const totalCancelled = Math.max(
                      1,
                      dash?.cancelled_sub_orders ?? 1,
                    )
                    const pct = Math.round((item.count / totalCancelled) * 100)
                    return (
                      <div key={item.reason} className="space-y-1 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium">{item.reason}</span>
                          <span className="shrink-0 text-muted-foreground">
                            {item.count} đơn ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-destructive/80"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    )
                  })
                )}
              </CardContent>
            </Card>
          </div>

          {/* 3PL Shipments Monitoring */}
          <Card className="min-w-0">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Truck className="size-4 text-orange-600" />
                Giám sát Đơn hàng &amp; Vận đơn 3PL gần nhất
              </CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Mã GD</TableHead>
                    <TableHead>Gian hàng</TableHead>
                    <TableHead>Trạng thái đơn</TableHead>
                    <TableHead>Đối tác 3PL</TableHead>
                    <TableHead>Mã vận đơn</TableHead>
                    <TableHead>Trạng thái 3PL</TableHead>
                    <TableHead>Phí ship</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {recentSubOrdersWithShipments.map((so) => (
                    <TableRow key={so.id}>
                      <TableCell className="font-mono text-xs">
                        {so.payment_txn_ref}
                      </TableCell>
                      <TableCell className="font-medium">
                        {so.store_name}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            so.status === "CANCELLED"
                              ? "destructive"
                              : "secondary"
                          }
                        >
                          {ORDER_STATUS_LABELS[so.status] ?? so.status}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {so.shipment ? (
                          <Badge
                            className={
                              so.shipment.carrier === "AHAMOVE"
                                ? "bg-orange-600 text-white"
                                : "bg-blue-600 text-white"
                            }
                          >
                            {so.shipment.carrier}
                          </Badge>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            Chưa bàn giao
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {so.shipment?.tracking_code ?? "—"}
                      </TableCell>
                      <TableCell className="text-xs">
                        {so.shipment
                          ? (CARRIER_STATUS_LABELS[
                              so.shipment.carrier_status
                            ] ?? so.shipment.carrier_status)
                          : "—"}
                      </TableCell>
                      <TableCell>{formatVnd(so.shipping_fee)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="STORES" className="mt-4">
          <Card>
            <CardContent className="pt-6">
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
                  {(storesQuery.data?.data ?? []).map((st) => {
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
                            className="bg-emerald-600 hover:bg-emerald-700"
                            onClick={() =>
                              updateStoreStatusMutation.mutate({
                                storeId: st.id,
                                status: "APPROVED",
                                commissionRate: Number(rateVal) / 100,
                              })
                            }
                          >
                            Duyệt / Lưu %
                          </Button>
                          {st.status !== "SUSPENDED" && (
                            <Button
                              size="sm"
                              variant="destructive"
                              onClick={() =>
                                updateStoreStatusMutation.mutate({
                                  storeId: st.id,
                                  status: "SUSPENDED",
                                })
                              }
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
        </TabsContent>

        <TabsContent value="VOUCHERS" className="mt-4 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Phát hành Voucher Toàn Sàn
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-5">
              <div>
                <Label>Mã code</Label>
                <Input
                  placeholder="UNO50K"
                  value={vCode}
                  onChange={(e) => setVCode(e.target.value)}
                />
              </div>
              <div>
                <Label>Loại</Label>
                <select
                  className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                  value={vType}
                  onChange={(e) => setVType(e.target.value as DiscountType)}
                >
                  <option value="FIXED">Giảm tiền (FIXED)</option>
                  <option value="PERCENT">Phần trăm (%)</option>
                  <option value="FREESHIP">Miễn ship (FREESHIP)</option>
                </select>
              </div>
              <div>
                <Label>Giá trị</Label>
                <Input
                  type="number"
                  value={vValue}
                  onChange={(e) => setVValue(e.target.value)}
                />
              </div>
              <div>
                <Label>Đơn tối thiểu</Label>
                <Input
                  type="number"
                  value={vMinOrder}
                  onChange={(e) => setVMinOrder(e.target.value)}
                />
              </div>
              <div className="flex items-end">
                <Button
                  className="w-full bg-orange-600 hover:bg-orange-700"
                  disabled={!vCode || createPlatformVoucherMutation.isPending}
                  onClick={() => createPlatformVoucherMutation.mutate()}
                >
                  Tạo mã
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="pt-6">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Mã</TableHead>
                    <TableHead>Loại</TableHead>
                    <TableHead>Giá trị</TableHead>
                    <TableHead>Đơn tối thiểu</TableHead>
                    <TableHead>Đã dùng / Giới hạn</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(vouchersQuery.data?.data ?? []).map((v) => (
                    <TableRow key={v.id}>
                      <TableCell className="font-mono font-semibold">
                        {v.code}
                      </TableCell>
                      <TableCell>{v.discount_type}</TableCell>
                      <TableCell>
                        {v.discount_type === "PERCENT"
                          ? `${v.discount_value}%`
                          : formatVnd(v.discount_value)}
                      </TableCell>
                      <TableCell>{formatVnd(v.min_order_amount)}</TableCell>
                      <TableCell>
                        {v.used_count} / {v.usage_limit}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="USERS" className="mt-4 space-y-4">
          <div className="flex justify-end">
            <AddUser />
          </div>
          <Suspense fallback={<PendingUsers />}>
            <UsersTableContent />
          </Suspense>
        </TabsContent>
      </Tabs>
    </div>
  )
}
