import {
  useMutation,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query"
import { createFileRoute, redirect } from "@tanstack/react-router"
import {
  AlertTriangle,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  ChefHat,
  ClipboardList,
  HeadphonesIcon,
  ImageIcon,
  Megaphone,
  Package,
  Pizza,
  RotateCcw,
  ShieldCheck,
  Store as StoreIcon,
  TicketPercent,
  Users,
  UtensilsCrossed,
  Video,
  MessageSquare,
} from "lucide-react"
import { Suspense, useState } from "react"
import { toast } from "sonner"

import {
  AnalyticsService,
  OrdersService,
  type RefundStatus,
  RefundsService,
  type StoreStatus,
  StoresService,
  type UserPublic,
  UsersService,
  type VoucherCreate,
  VouchersService,
} from "@/client"
import AddUser from "@/components/Admin/AddUser"
import { AdminAnalyticsTab } from "@/components/Admin/AdminAnalyticsTab"
import {
  AdminBomTab,
  AdminMediaGovernanceTab,
} from "@/components/Admin/AdminBomAndMediaTab"
import { AdminBookingsManager } from "@/components/Admin/AdminBookingsManager"
import { AdminHeroVideoManager } from "@/components/Admin/AdminHeroVideoManager"
import { AdminIngredientsTab } from "@/components/Admin/AdminIngredientsTab"
import { AdminMarketingTab } from "@/components/Admin/AdminMarketingTab"
import { AdminOperationsTab } from "@/components/Admin/AdminOperationsTab"
import { AdminOrdersTab } from "@/components/Admin/AdminOrdersTab"
import { AdminProductsTab } from "@/components/Admin/AdminProductsTab"
import { AdminRefundsTab } from "@/components/Admin/AdminRefundsTab"
import { AdminSupportInbox } from "@/components/Admin/AdminSupportInbox"
import { AdminSupportTab } from "@/components/Admin/AdminSupportTab"
import { AdminStoresTab } from "@/components/Admin/AdminStoresTab"
import { AdminVouchersTab } from "@/components/Admin/AdminVouchersTab"
import { columns, type UserTableData } from "@/components/Admin/columns"
import { DataTable } from "@/components/Common/DataTable"
import { QueryErrorState } from "@/components/Common/QueryState"
import PendingUsers from "@/components/Pending/PendingUsers"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import useAuth, { isLoggedIn } from "@/hooks/useAuth"
import { formatVnd } from "@/lib/format"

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
    if (!isLoggedIn()) {
      throw redirect({ to: "/login" })
    }
    const { data: user } = await UsersService.readUserMe()
    const allowedRoles = new Set([
      "ADMIN",
      "STAFF",
      "MARKETING",
      "STORE_MANAGER",
      "KITCHEN_STAFF",
      "DELIVERY_STAFF",
    ])
    if (!user.is_superuser && !allowedRoles.has(user.role)) {
      throw redirect({ to: "/" })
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
  const { user: currentUser } = useAuth()
  const role = currentUser?.role ?? "CUSTOMER"
  const isAdmin = Boolean(currentUser?.is_superuser || role === "ADMIN")
  const canOrders =
    isAdmin ||
    ["STAFF", "STORE_MANAGER", "KITCHEN_STAFF", "DELIVERY_STAFF"].includes(role)
  const canMarketing = isAdmin || role === "MARKETING"
  const canInventory =
    isAdmin || ["STORE_MANAGER", "KITCHEN_STAFF", "STAFF"].includes(role)
  const canDrivers =
    isAdmin || ["STORE_MANAGER", "DELIVERY_STAFF", "STAFF"].includes(role)
  const canSupport = isAdmin || ["STORE_MANAGER", "STAFF"].includes(role)

  const queryClient = useQueryClient()
  const [dateFrom, setDateFrom] = useState("")
  const [dateTo, setDateTo] = useState("")

  const adminDashQuery = useQuery({
    queryKey: ["admin-dashboard", dateFrom, dateTo],
    queryFn: async () =>
      (
        await AnalyticsService.getAdminDashboard({
          query: {
            date_from: dateFrom || undefined,
            date_to: dateTo || undefined,
          },
        })
      ).data,
    enabled: isAdmin,
  })

  const storesQuery = useQuery({
    queryKey: ["admin-stores"],
    queryFn: async () => (await StoresService.adminListStores()).data,
    enabled: isAdmin,
  })

  const vouchersQuery = useQuery({
    queryKey: ["admin-vouchers"],
    queryFn: async () =>
      (await VouchersService.adminListPlatformVouchers()).data,
    enabled: isAdmin,
  })

  const adminOrdersQuery = useQuery({
    queryKey: ["admin-orders"],
    queryFn: async () => (await OrdersService.adminListOrders()).data,
    enabled: canOrders,
  })

  const refundsQuery = useQuery({
    queryKey: ["admin-refunds"],
    queryFn: async () => (await RefundsService.adminListRefunds()).data,
    enabled: isAdmin,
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
        body: { status, commission_rate: commissionRate ?? null },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-stores"] })
      queryClient.invalidateQueries({ queryKey: ["stores"] })
      toast.success("Đã cập nhật trạng thái & hoa hồng gian hàng!")
    },
    onError: () => toast.error("Cập nhật gian hàng thất bại"),
  })

  const createPlatformVoucherMutation = useMutation({
    mutationFn: (body: VoucherCreate) =>
      VouchersService.adminCreatePlatformVoucher({ body }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-vouchers"] })
      queryClient.invalidateQueries({ queryKey: ["active-vouchers"] })
      toast.success("Đã tạo voucher sàn mới!")
    },
    onError: () => toast.error("Mã voucher sàn bị trùng hoặc không hợp lệ"),
  })

  const togglePlatformVoucherMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      VouchersService.adminUpdatePlatformVoucher({
        path: { voucher_id: id },
        body: { is_active: isActive },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-vouchers"] })
      queryClient.invalidateQueries({ queryKey: ["active-vouchers"] })
      toast.success("Đã cập nhật trạng thái voucher sàn!")
    },
  })

  const expireUnpaidMutation = useMutation({
    mutationFn: () => OrdersService.adminExpireUnpaidOrders(),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["admin-orders"] })
      queryClient.invalidateQueries({ queryKey: ["admin-dashboard"] })
      toast.success(
        `Đã tự động hủy ${res.data.expired_count ?? 0} đơn online quá hạn thanh toán!`,
      )
    },
    onError: () => toast.error("Không thể chạy dọn đơn quá hạn"),
  })

  const resolveRefundMutation = useMutation({
    mutationFn: ({
      refundId,
      status,
      resolutionNote,
    }: {
      refundId: string
      status: RefundStatus
      resolutionNote: string
    }) =>
      RefundsService.adminResolveRefund({
        path: { refund_id: refundId },
        body: { status, resolution_note: resolutionNote || null },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-refunds"] })
      queryClient.invalidateQueries({ queryKey: ["admin-orders"] })
      toast.success("Đã cập nhật trạng thái hoàn tiền!")
    },
    onError: () => toast.error("Không thể cập nhật yêu cầu hoàn tiền"),
  })

  const dash = adminDashQuery.data
  const hasReconcileDiff = (dash?.reconciliation_diff ?? 0) !== 0

  return (
    <div className="flex w-full min-w-0 flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <ShieldCheck className="size-6 text-orange-600" />
            Quản trị Sàn Unopizza
          </h1>
          <p className="text-sm text-muted-foreground">
            Đối soát dòng tiền GMV, phê duyệt gian hàng, thống kê lý do hủy,
            theo dõi vận đơn 3PL và voucher toàn sàn
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <div>
            <Label className="text-xs">Từ ngày</Label>
            <Input
              type="date"
              className="h-8 w-36 text-xs"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
            />
          </div>
          <div>
            <Label className="text-xs">Đến ngày</Label>
            <Input
              type="date"
              className="h-8 w-36 text-xs"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
            />
          </div>
          {(dateFrom || dateTo) && (
            <Button
              size="sm"
              variant="ghost"
              className="h-8 text-xs"
              onClick={() => {
                setDateFrom("")
                setDateTo("")
              }}
            >
              Xóa lọc
            </Button>
          )}
        </div>
      </div>

      {adminDashQuery.isError && (
        <QueryErrorState
          title="Không tải được dữ liệu Dashboard Admin"
          onRetry={() => adminDashQuery.refetch()}
        />
      )}

      {dash && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>
                GMV hoàn thành (sau voucher quán)
              </CardDescription>
              <CardTitle className="text-xl">{formatVnd(dash.gmv)}</CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Doanh thu hoa hồng sàn</CardDescription>
              <CardTitle className="text-xl text-orange-600">
                {formatVnd(dash.total_platform_fee)}
              </CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>
                Trợ giá sàn / Doanh thu ròng (Net)
              </CardDescription>
              <CardTitle className="text-xl text-blue-600">
                {formatVnd(dash.net_platform_revenue ?? 0)}
              </CardTitle>
              <p className="text-[11px] text-muted-foreground">
                Trợ giá voucher: -{formatVnd(dash.total_platform_subsidy ?? 0)}
              </p>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Tổng chi trả Merchant</CardDescription>
              <CardTitle className="text-xl text-emerald-600">
                {formatVnd(dash.total_merchant_payout)}
              </CardTitle>
            </CardHeader>
          </Card>
          <Card className={hasReconcileDiff ? "border-destructive" : ""}>
            <CardHeader className="pb-2">
              <CardDescription>Sai lệch đối soát / Tỷ lệ hủy</CardDescription>
              <CardTitle
                className={`flex items-center gap-1.5 text-xl ${
                  hasReconcileDiff ? "text-destructive" : ""
                }`}
              >
                {hasReconcileDiff ? (
                  <AlertTriangle className="size-5 shrink-0 text-destructive" />
                ) : (
                  <CheckCircle2 className="size-5 shrink-0 text-emerald-600" />
                )}
                {formatVnd(dash.reconciliation_diff)}
                <span className="text-xs font-normal text-muted-foreground">
                  ({Math.round(dash.cancellation_rate * 100)}% hủy)
                </span>
              </CardTitle>
            </CardHeader>
          </Card>
        </div>
      )}

      <Tabs defaultValue={isAdmin ? "ANALYTICS" : canOrders ? "ORDERS" : "MARKETING"}>
        <TabsList className="flex h-auto w-full flex-wrap justify-start">
          {canOrders && (
            <TabsTrigger value="ORDERS" className="gap-1.5">
              <ClipboardList className="size-4" />
              Đơn hàng ({adminOrdersQuery.data?.count ?? 0})
            </TabsTrigger>
          )}
          {(canInventory || canDrivers) && (
            <>
              <TabsTrigger value="OPERATIONS" className="gap-1.5">
                <Package className="size-4" />
                Kho &amp; Tài xế
              </TabsTrigger>
              <TabsTrigger value="BOM" className="gap-1.5">
                <ChefHat className="size-4" />
                Định lượng BOM
              </TabsTrigger>
            </>
          )}
          {canMarketing && (
            <>
              <TabsTrigger value="MARKETING" className="gap-1.5">
                <Megaphone className="size-4" />
                Marketing &amp; Flash Sale
              </TabsTrigger>
              <TabsTrigger value="HERO_VIDEO" className="gap-1.5">
                <Video className="size-4" />
                Video Trang Chủ
              </TabsTrigger>
              <TabsTrigger value="MEDIA_GOV" className="gap-1.5">
                <ImageIcon className="size-4" />
                Ảnh Sản Phẩm
              </TabsTrigger>
            </>
          )}
          {canSupport && (
            <>
              <TabsTrigger value="LIVE_CHAT" className="gap-1.5">
                <MessageSquare className="size-4" />
                Chat CSKH Trực tuyến
              </TabsTrigger>
              <TabsTrigger value="BOOKINGS" className="gap-1.5">
                <CalendarDays className="size-4" />
                Đặt bàn &amp; Tiệc
              </TabsTrigger>
              <TabsTrigger value="SUPPORT" className="gap-1.5">
                <HeadphonesIcon className="size-4" />
                Khiếu nại CSKH
              </TabsTrigger>
            </>
          )}
          {isAdmin && (
            <>
              <TabsTrigger value="ANALYTICS" className="gap-1.5">
                <BarChart3 className="size-4" />
                Dashboard &amp; Đối soát
              </TabsTrigger>
              <TabsTrigger value="INGREDIENTS" className="gap-1.5">
                <UtensilsCrossed className="size-4" />
                Nguyên liệu Builder
              </TabsTrigger>
              <TabsTrigger value="PRODUCTS" className="gap-1.5">
                <Pizza className="size-4" />
                Sản phẩm
              </TabsTrigger>
              <TabsTrigger value="STORES" className="gap-1.5">
                <StoreIcon className="size-4" />
                Gian hàng ({storesQuery.data?.count ?? 0})
              </TabsTrigger>
              <TabsTrigger value="VOUCHERS" className="gap-1.5">
                <TicketPercent className="size-4" />
                Voucher ({vouchersQuery.data?.count ?? 0})
              </TabsTrigger>
              <TabsTrigger value="REFUNDS" className="gap-1.5">
                <RotateCcw className="size-4" />
                Hoàn tiền ({refundsQuery.data?.count ?? 0})
              </TabsTrigger>
              <TabsTrigger value="USERS" className="gap-1.5">
                <Users className="size-4" />
                Tài khoản
              </TabsTrigger>
            </>
          )}
        </TabsList>

        {canOrders && (
          <TabsContent value="ORDERS" className="mt-4">
            <AdminOrdersTab
              orders={adminOrdersQuery.data?.data ?? []}
              isLoading={adminOrdersQuery.isLoading}
            />
          </TabsContent>
        )}

        {(canInventory || canDrivers) && (
          <>
            <TabsContent value="OPERATIONS" className="mt-4">
              <AdminOperationsTab
                canManageInventory={canInventory}
                canManageDrivers={canDrivers}
              />
            </TabsContent>
            <TabsContent value="BOM" className="mt-4">
              <AdminBomTab />
            </TabsContent>
          </>
        )}

        {canMarketing && (
          <>
            <TabsContent value="MARKETING" className="mt-4">
              <AdminMarketingTab />
            </TabsContent>
            <TabsContent value="HERO_VIDEO" className="mt-4">
              <AdminHeroVideoManager />
            </TabsContent>
            <TabsContent value="MEDIA_GOV" className="mt-4">
              <AdminMediaGovernanceTab />
            </TabsContent>
          </>
        )}

        {canSupport && (
          <>
            <TabsContent value="LIVE_CHAT" className="mt-4">
              <AdminSupportInbox />
            </TabsContent>
            <TabsContent value="BOOKINGS" className="mt-4">
              <AdminBookingsManager />
            </TabsContent>
            <TabsContent value="SUPPORT" className="mt-4">
              <AdminSupportTab />
            </TabsContent>
          </>
        )}

        {isAdmin && (
          <TabsContent value="INGREDIENTS" className="mt-4">
            <AdminIngredientsTab />
          </TabsContent>
        )}

        {isAdmin && (
          <>
            <TabsContent value="ANALYTICS" className="mt-4">
              <AdminAnalyticsTab
                dash={dash}
                orders={adminOrdersQuery.data?.data ?? []}
                isExpiring={expireUnpaidMutation.isPending}
                onExpireUnpaid={() => expireUnpaidMutation.mutate()}
              />
            </TabsContent>

            <TabsContent value="PRODUCTS" className="mt-4">
              <AdminProductsTab />
            </TabsContent>

            <TabsContent value="STORES" className="mt-4">
              <AdminStoresTab
                stores={storesQuery.data?.data ?? []}
                isPending={updateStoreStatusMutation.isPending}
                onUpdateStore={(payload) =>
                  updateStoreStatusMutation.mutate(payload)
                }
              />
            </TabsContent>

            <TabsContent value="VOUCHERS" className="mt-4">
              <AdminVouchersTab
                vouchers={vouchersQuery.data?.data ?? []}
                isCreating={createPlatformVoucherMutation.isPending}
                isUpdating={togglePlatformVoucherMutation.isPending}
                onCreateVoucher={(body) =>
                  createPlatformVoucherMutation.mutate(body)
                }
                onToggleActive={(id, isActive) =>
                  togglePlatformVoucherMutation.mutate({ id, isActive })
                }
              />
            </TabsContent>

            <TabsContent value="REFUNDS" className="mt-4">
              <AdminRefundsTab
                refunds={refundsQuery.data?.data ?? []}
                isResolving={resolveRefundMutation.isPending}
                onResolve={(payload) => resolveRefundMutation.mutate(payload)}
              />
            </TabsContent>

            <TabsContent value="USERS" className="mt-4 space-y-4">
              <div className="flex justify-end">
                <AddUser />
              </div>
              <Suspense fallback={<PendingUsers />}>
                <UsersTableContent />
              </Suspense>
            </TabsContent>
          </>
        )}
      </Tabs>
    </div>
  )
}
