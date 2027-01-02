import {
  useMutation,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query"
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router"
import {
  AlertTriangle,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  ChefHat,
  ClipboardList,
  Clock,
  HeadphonesIcon,
  ImageIcon,
  Megaphone,
  MessageSquare,
  Package,
  PauseCircle,
  Pizza,
  PlayCircle,
  RotateCcw,
  Store as StoreIcon,
  TicketPercent,
  Truck,
  Users,
  UtensilsCrossed,
  Video,
  XCircle,
} from "lucide-react"
import { Suspense, useEffect, useMemo, useState } from "react"
import { toast } from "sonner"

import {
  AnalyticsService,
  OrdersService,
  type RefundStatus,
  RefundsService,
  type StorePublic,
  type StoreStatus,
  StoresService,
  type UserPublic,
  UsersService,
  VouchersService,
} from "@/client"
import AddUser from "@/components/Admin/AddUser"
import { AdminAnalyticsTab } from "@/components/Admin/AdminAnalyticsTab"
import { AdminBranchAvailabilityTab } from "@/components/Admin/AdminBranchAvailabilityTab"
import {
  AdminBomTab,
  AdminMediaGovernanceTab,
} from "@/components/Admin/AdminBomAndMediaTab"
import { AdminBookingsManager } from "@/components/Admin/AdminBookingsManager"
import { AdminHeroVideoManager } from "@/components/Admin/AdminHeroVideoManager"
import { AdminIngredientsTab } from "@/components/Admin/AdminIngredientsTab"
import {
  AdminLayoutShell,
  type AdminNavGroup,
} from "@/components/Admin/AdminLayoutShell"
import { AdminMarketingTab } from "@/components/Admin/AdminMarketingTab"
import { AdminOperationsTab } from "@/components/Admin/AdminOperationsTab"
import { AdminOrdersTab } from "@/components/Admin/AdminOrdersTab"
import { AdminProductsTab } from "@/components/Admin/AdminProductsTab"
import { AdminRefundsTab } from "@/components/Admin/AdminRefundsTab"
import { AdminStoresTab } from "@/components/Admin/AdminStoresTab"
import { AdminSupportInbox } from "@/components/Admin/AdminSupportInbox"
import { AdminSupportTab } from "@/components/Admin/AdminSupportTab"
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
import useAuth, { isLoggedIn } from "@/hooks/useAuth"
import { api, getApiErrorDetail } from "@/lib/api"
import { formatVnd } from "@/lib/format"

interface BranchDashboardData {
  store_id: string
  store_name: string
  total_orders: number
  completed_orders: number
  cancelled_orders: number
  pending_orders: number
  cancellation_rate: number
  net_gmv: number
  total_platform_fee: number
  total_store_shipping_subsidy: number
  total_merchant_payout: number
  reconciliation_diff: number
}

function getUsersQueryOptions() {
  return {
    queryFn: async () =>
      (await UsersService.readUsers({ query: { skip: 0, limit: 100 } })).data,
    queryKey: ["users"],
  }
}

export const Route = createFileRoute("/_layout/admin")({
  component: AdminDashboardPage,
  beforeLoad: () => {
    if (!isLoggedIn()) {
      throw redirect({ to: "/login", search: { redirect: "/admin" } })
    }
  },
  head: () => ({
    meta: [{ title: "UnoPizza Admin — Quản trị Hệ thống" }],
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
  const navigate = useNavigate()
  const { user: currentUser, logout } = useAuth()
  const role = currentUser?.role ?? "CUSTOMER"
  const isAdmin = Boolean(currentUser?.is_superuser || role === "ADMIN")
  const isStoreManager = !isAdmin && role === "STORE_MANAGER"
  const isOps = isAdmin || ["STAFF", "STORE_MANAGER"].includes(role)

  useEffect(() => {
    if (currentUser && !isOps) {
      toast.error("Bạn không có quyền truy cập khu vực quản trị")
      navigate({ to: "/", replace: true })
    }
  }, [currentUser, isOps, navigate])
  const canOrders = isAdmin || ["STAFF", "STORE_MANAGER"].includes(role)
  const canBranchManage = isAdmin || role === "STORE_MANAGER"
  const canMarketing = isAdmin
  const canInventory = isAdmin || ["STORE_MANAGER", "STAFF"].includes(role)
  const canDrivers = isAdmin || ["STORE_MANAGER", "STAFF"].includes(role)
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

  const branchDashQuery = useQuery({
    queryKey: ["branch-dashboard", dateFrom, dateTo],
    queryFn: async () =>
      (
        await api.get<BranchDashboardData>("/merchant/dashboard", {
          params: {
            ...(dateFrom ? { date_from: dateFrom } : {}),
            ...(dateTo ? { date_to: dateTo } : {}),
          },
        })
      ).data,
    enabled: isStoreManager,
  })

  const myBranchStoreQuery = useQuery({
    queryKey: ["my-branch-store"],
    queryFn: async () => (await api.get<StorePublic>("/merchant/store")).data,
    enabled: isStoreManager,
  })

  const toggleKitchenMutation = useMutation({
    mutationFn: async (isAccepting: boolean) =>
      (
        await api.patch<StorePublic>("/merchant/store", {
          is_accepting_orders: isAccepting,
        })
      ).data,
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ["my-branch-store"] })
      queryClient.invalidateQueries({ queryKey: ["public-stores-chain"] })
      toast.success(
        updated.is_accepting_orders
          ? `Đã mở lại bếp nhận đơn cho ${updated.name}`
          : `Đã tạm ngưng nhận đơn khẩn cấp cho ${updated.name}`,
      )
    },
    onError: (err) =>
      toast.error(
        getApiErrorDetail(err) || "Không thể cập nhật trạng thái bếp chi nhánh",
      ),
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

  const adminUsersQuery = useQuery({
    queryKey: ["users"],
    queryFn: async () =>
      (await UsersService.readUsers({ query: { skip: 0, limit: 100 } })).data,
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
    }: {
      storeId: string
      status: StoreStatus
    }) =>
      StoresService.adminUpdateStoreStatus({
        path: { store_id: storeId },
        body: { status },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-stores"] })
      queryClient.invalidateQueries({ queryKey: ["stores"] })
      toast.success("Đã cập nhật trạng thái hoạt động chi nhánh!")
    },
    onError: () => toast.error("Cập nhật chi nhánh thất bại"),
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
      toast.success("Đã cập nhật trạng thái voucher!")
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
      gatewayRefundId,
    }: {
      refundId: string
      status: RefundStatus
      resolutionNote: string
      gatewayRefundId?: string
    }) =>
      RefundsService.adminResolveRefund({
        path: { refund_id: refundId },
        body: {
          status,
          resolution_note: resolutionNote || null,
          ...(gatewayRefundId ? { gateway_refund_id: gatewayRefundId } : {}),
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-refunds"] })
      queryClient.invalidateQueries({ queryKey: ["admin-orders"] })
      toast.success("Đã cập nhật trạng thái hoàn tiền!")
    },
    onError: () => toast.error("Không thể cập nhật yêu cầu hoàn tiền"),
  })

  // Build role-filtered grouped Admin Sidebar navigation (only real implemented modules)
  const navGroups = useMemo<AdminNavGroup[]>(() => {
    const groups: AdminNavGroup[] = []

    if (isAdmin || isStoreManager) {
      groups.push({
        id: "overview",
        label: "Tổng quan",
        items: [
          {
            id: "ANALYTICS",
            label: isAdmin ? "Dashboard Toàn chuỗi" : "Dashboard Chi nhánh",
            icon: BarChart3,
          },
        ],
      })
    }

    const salesItems = []
    if (canOrders) {
      salesItems.push({
        id: "ORDERS",
        label: "Quản lý đơn hàng",
        icon: ClipboardList,
        badge: adminOrdersQuery.data?.count ?? 0,
      })
    }
    if (canSupport) {
      salesItems.push({
        id: "BOOKINGS",
        label: "Đặt bàn & Tiệc",
        icon: CalendarDays,
      })
    }
    if (isAdmin) {
      salesItems.push({
        id: "REFUNDS",
        label: "Quản lý hoàn tiền",
        icon: RotateCcw,
        badge: refundsQuery.data?.count ?? 0,
      })
    }
    if (salesItems.length > 0) {
      groups.push({ id: "sales", label: "Bán hàng", items: salesItems })
    }

    const productItems = []
    if (isAdmin) {
      productItems.push({
        id: "PRODUCTS",
        label: "Quản lý sản phẩm",
        icon: Pizza,
      })
    }
    if (canMarketing) {
      productItems.push(
        {
          id: "MEDIA_GOV",
          label: "Ảnh sản phẩm",
          icon: ImageIcon,
        },
        {
          id: "HERO_VIDEO",
          label: "Video trang chủ",
          icon: Video,
        },
      )
    }
    if (productItems.length > 0) {
      groups.push({ id: "products", label: "Sản phẩm", items: productItems })
    }

    const opsItems = []
    if (canBranchManage) {
      opsItems.push({
        id: "BRANCH_AVAIL",
        label: "Trạng thái món Chi nhánh",
        icon: StoreIcon,
      })
    }
    if (canInventory || canDrivers) {
      opsItems.push({
        id: "OPERATIONS",
        label: "Kho & Tài xế",
        icon: Package,
      })
    }
    if (canBranchManage) {
      opsItems.push({
        id: "BOM",
        label: "Định lượng BOM",
        icon: ChefHat,
      })
    }
    if (isAdmin) {
      opsItems.push({
        id: "INGREDIENTS",
        label: "Nguyên liệu Builder",
        icon: UtensilsCrossed,
      })
    }
    if (opsItems.length > 0) {
      groups.push({ id: "operations", label: "Vận hành", items: opsItems })
    }

    if (isAdmin) {
      groups.push({
        id: "branches",
        label: "Chi nhánh",
        items: [
          {
            id: "STORES",
            label: "Quản lý chi nhánh",
            icon: StoreIcon,
            badge: storesQuery.data?.count ?? 0,
          },
        ],
      })
    }

    const marketingItems = []
    if (canMarketing) {
      marketingItems.push({
        id: "MARKETING",
        label: "Chiến dịch & Flash Sale",
        icon: Megaphone,
      })
    }
    if (isAdmin) {
      marketingItems.push({
        id: "VOUCHERS",
        label: "Voucher khuyến mãi",
        icon: TicketPercent,
        badge: vouchersQuery.data?.count ?? 0,
      })
    }
    if (marketingItems.length > 0) {
      groups.push({
        id: "marketing",
        label: "Marketing",
        items: marketingItems,
      })
    }

    const customerItems = []
    if (canSupport) {
      customerItems.push(
        {
          id: "LIVE_CHAT",
          label: "Chat CSKH trực tuyến",
          icon: MessageSquare,
        },
        {
          id: "SUPPORT",
          label: "Hỗ trợ & Khiếu nại CSKH",
          icon: HeadphonesIcon,
        },
      )
    }
    if (isAdmin) {
      customerItems.push({
        id: "USERS",
        label: "Quản lý tài khoản",
        icon: Users,
      })
    }
    if (customerItems.length > 0) {
      groups.push({
        id: "customers",
        label: "Khách hàng & Hỗ trợ",
        items: customerItems,
      })
    }

    return groups
  }, [
    isAdmin,
    isStoreManager,
    canOrders,
    canBranchManage,
    canMarketing,
    canInventory,
    canDrivers,
    canSupport,
    adminOrdersQuery.data?.count,
    refundsQuery.data?.count,
    storesQuery.data?.count,
    vouchersQuery.data?.count,
  ])

  const defaultTab =
    isAdmin || isStoreManager
      ? "ANALYTICS"
      : canOrders
        ? "ORDERS"
        : "MARKETING"
  const [activeTab, setActiveTab] = useState<string>(defaultTab)

  const allowedIds = useMemo(
    () => new Set(navGroups.flatMap((g) => g.items.map((i) => i.id))),
    [navGroups],
  )

  useEffect(() => {
    if (!allowedIds.has(activeTab) && allowedIds.size > 0) {
      setActiveTab(defaultTab)
    }
  }, [allowedIds, activeTab, defaultTab])

  const dash = adminDashQuery.data
  const hasReconcileDiff = (dash?.reconciliation_diff ?? 0) !== 0

  // Real order status counts computed from live PostgreSQL orders
  const orderStats = useMemo(() => {
    const orders = adminOrdersQuery.data?.data ?? []
    let pending = 0
    let preparing = 0
    let delivering = 0
    let completed = 0
    let cancelled = 0
    for (const o of orders) {
      for (const so of o.sub_orders ?? []) {
        if (so.status === "PENDING") pending++
        else if (so.status === "PREPARING" || so.status === "PACKING")
          preparing++
        else if (so.status === "DISPATCHING" || so.status === "DELIVERING")
          delivering++
        else if (so.status === "COMPLETED") completed++
        else if (so.status === "CANCELLED") cancelled++
      }
    }
    return {
      total: orders.length,
      pending,
      preparing,
      delivering,
      completed,
      cancelled,
    }
  }, [adminOrdersQuery.data?.data])

  const dateFilterBar =
    activeTab === "ANALYTICS" && (isAdmin || isStoreManager) ? (
      <>
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-[#8D2525]">
            {isAdmin
              ? "Báo cáo toàn chuỗi UnoPizza"
              : `Vận hành & Doanh thu — ${myBranchStoreQuery.data?.name ?? "Chi nhánh"}`}
          </p>
          <p className="text-xs text-[#6B5649]">
            {isAdmin
              ? "Số liệu lấy trực tiếp từ PostgreSQL — tách bạch GMV gộp, Trợ giá Voucher & Đối soát toàn chuỗi"
              : "Số liệu trực tiếp cho chi nhánh bạn phụ trách — kiểm soát đơn hàng và đóng/mở bếp khẩn cấp"}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div>
            <Label className="text-[11px] font-semibold text-[#6B5649]">
              Từ ngày
            </Label>
            <Input
              type="date"
              className="h-8 w-36 border-[#DFCBB2] bg-[#FAF4EC] text-xs"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
            />
          </div>
          <div>
            <Label className="text-[11px] font-semibold text-[#6B5649]">
              Đến ngày
            </Label>
            <Input
              type="date"
              className="h-8 w-36 border-[#DFCBB2] bg-[#FAF4EC] text-xs"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
            />
          </div>
          {(dateFrom || dateTo) && (
            <Button
              size="sm"
              variant="ghost"
              className="h-8 text-xs text-[#8D2525]"
              onClick={() => {
                setDateFrom("")
                setDateTo("")
              }}
            >
              Xóa lọc
            </Button>
          )}
        </div>
      </>
    ) : undefined

  return (
    <AdminLayoutShell
      groups={navGroups}
      activeId={activeTab}
      onSelect={setActiveTab}
      currentUser={currentUser}
      onLogout={() => logout()}
      headerActions={dateFilterBar}
    >
      {/* DASHBOARD & ANALYTICS */}
      {activeTab === "ANALYTICS" && isAdmin && (
        <div className="space-y-6">
          {adminDashQuery.isError && (
            <QueryErrorState
              title="Không tải được dữ liệu Dashboard Admin"
              onRetry={() => adminDashQuery.refetch()}
            />
          )}

          {dash && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
              <Card className="border-[#E4D3BE] bg-white shadow-xs">
                <CardHeader className="pb-2">
                  <CardDescription className="text-xs font-semibold text-[#7A6355]">
                    Tổng doanh thu (GMV)
                  </CardDescription>
                  <CardTitle className="font-display text-2xl font-extrabold text-[#241B18]">
                    {formatVnd(dash.gmv)}
                  </CardTitle>
                </CardHeader>
              </Card>
              <Card className="border-[#E4D3BE] bg-white shadow-xs">
                <CardHeader className="pb-2">
                  <CardDescription className="text-xs font-semibold text-[#7A6355]">
                    Doanh thu thuần (Net)
                  </CardDescription>
                  <CardTitle className="font-display text-2xl font-extrabold text-[#8D2525]">
                    {formatVnd(dash.net_platform_revenue ?? 0)}
                  </CardTitle>
                  <p className="text-[11px] text-[#7A6355]">
                    Trợ giá voucher: -{formatVnd(dash.total_platform_subsidy ?? 0)}
                  </p>
                </CardHeader>
              </Card>
              <Card className="border-[#E4D3BE] bg-white shadow-xs">
                <CardHeader className="pb-2">
                  <CardDescription className="text-xs font-semibold text-[#7A6355]">
                    Phân bổ điều hành chuỗi
                  </CardDescription>
                  <CardTitle className="font-display text-2xl font-extrabold text-[#D93624]">
                    {formatVnd(dash.total_platform_fee)}
                  </CardTitle>
                </CardHeader>
              </Card>
              <Card className="border-[#E4D3BE] bg-white shadow-xs">
                <CardHeader className="pb-2">
                  <CardDescription className="text-xs font-semibold text-[#7A6355]">
                    Doanh thu tại chi nhánh
                  </CardDescription>
                  <CardTitle className="font-display text-2xl font-extrabold text-emerald-700">
                    {formatVnd(dash.total_merchant_payout)}
                  </CardTitle>
                </CardHeader>
              </Card>
              <Card
                className={`border-[#E4D3BE] bg-white shadow-xs ${
                  hasReconcileDiff ? "border-red-500" : ""
                }`}
              >
                <CardHeader className="pb-2">
                  <CardDescription className="text-xs font-semibold text-[#7A6355]">
                    Đối soát / Tỷ lệ hủy
                  </CardDescription>
                  <CardTitle
                    className={`flex items-center gap-1.5 font-display text-2xl font-extrabold ${
                      hasReconcileDiff ? "text-red-600" : "text-[#241B18]"
                    }`}
                  >
                    {hasReconcileDiff ? (
                      <AlertTriangle className="size-5 shrink-0 text-red-600" />
                    ) : (
                      <CheckCircle2 className="size-5 shrink-0 text-emerald-600" />
                    )}
                    {formatVnd(dash.reconciliation_diff)}
                  </CardTitle>
                  <p className="text-[11px] text-[#7A6355]">
                    Tỷ lệ hủy: {Math.round(dash.cancellation_rate * 100)}%
                  </p>
                </CardHeader>
              </Card>
            </div>
          )}

          {/* Live Order Pipeline Summary Strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <div className="flex items-center gap-3 rounded-2xl border border-[#E4D3BE] bg-white p-4 shadow-xs">
              <div className="flex size-10 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
                <Clock className="size-5" />
              </div>
              <div>
                <div className="text-xs font-semibold text-[#7A6355]">
                  Chờ xác nhận
                </div>
                <div className="font-display text-xl font-extrabold text-[#241B18]">
                  {orderStats.pending}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3 rounded-2xl border border-[#E4D3BE] bg-white p-4 shadow-xs">
              <div className="flex size-10 items-center justify-center rounded-xl bg-orange-100 text-orange-700">
                <ChefHat className="size-5" />
              </div>
              <div>
                <div className="text-xs font-semibold text-[#7A6355]">
                  Đang chế biến
                </div>
                <div className="font-display text-xl font-extrabold text-[#241B18]">
                  {orderStats.preparing}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3 rounded-2xl border border-[#E4D3BE] bg-white p-4 shadow-xs">
              <div className="flex size-10 items-center justify-center rounded-xl bg-blue-100 text-blue-700">
                <Truck className="size-5" />
              </div>
              <div>
                <div className="text-xs font-semibold text-[#7A6355]">
                  Đang giao hàng
                </div>
                <div className="font-display text-xl font-extrabold text-[#241B18]">
                  {orderStats.delivering}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3 rounded-2xl border border-[#E4D3BE] bg-white p-4 shadow-xs">
              <div className="flex size-10 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                <CheckCircle2 className="size-5" />
              </div>
              <div>
                <div className="text-xs font-semibold text-[#7A6355]">
                  Hoàn thành
                </div>
                <div className="font-display text-xl font-extrabold text-[#241B18]">
                  {orderStats.completed}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3 rounded-2xl border border-[#E4D3BE] bg-white p-4 shadow-xs">
              <div className="flex size-10 items-center justify-center rounded-xl bg-red-100 text-red-700">
                <XCircle className="size-5" />
              </div>
              <div>
                <div className="text-xs font-semibold text-[#7A6355]">
                  Đã hủy
                </div>
                <div className="font-display text-xl font-extrabold text-[#241B18]">
                  {orderStats.cancelled}
                </div>
              </div>
            </div>
          </div>

          <AdminAnalyticsTab
            dash={dash}
            orders={adminOrdersQuery.data?.data ?? []}
            isExpiring={expireUnpaidMutation.isPending}
            onExpireUnpaid={() => expireUnpaidMutation.mutate()}
          />
        </div>
      )}

      {/* BRANCH MANAGER DASHBOARD & PAUSE KITCHEN */}
      {activeTab === "ANALYTICS" && isStoreManager && (
        <div className="space-y-6">
          {myBranchStoreQuery.data && (
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#DFCBB2] bg-[#FFFDF9] p-5 shadow-xs">
              <div className="space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#8D2525]">
                  Trạng thái bếp chi nhánh
                </p>
                <h2 className="text-lg font-extrabold text-[#241B18]">
                  {myBranchStoreQuery.data.name} —{" "}
                  <span
                    className={
                      myBranchStoreQuery.data.is_accepting_orders
                        ? "text-emerald-700"
                        : "text-amber-700"
                    }
                  >
                    {myBranchStoreQuery.data.is_accepting_orders
                      ? "Đang mở nhận đơn"
                      : "Đang tạm ngưng nhận đơn"}
                  </span>
                </h2>
                <p className="text-xs text-[#7A6355]">
                  {myBranchStoreQuery.data.address},{" "}
                  {myBranchStoreQuery.data.district} · Khi tạm ngưng bếp, khách
                  mới sẽ tự động được định tuyến sang chi nhánh UnoPizza gần
                  nhất khác.
                </p>
              </div>
              <Button
                type="button"
                variant={
                  myBranchStoreQuery.data.is_accepting_orders
                    ? "destructive"
                    : "default"
                }
                disabled={toggleKitchenMutation.isPending}
                onClick={() =>
                  toggleKitchenMutation.mutate(
                    !myBranchStoreQuery.data?.is_accepting_orders,
                  )
                }
                className={
                  myBranchStoreQuery.data.is_accepting_orders
                    ? "gap-2"
                    : "gap-2 bg-emerald-600 text-white hover:bg-emerald-700"
                }
              >
                {myBranchStoreQuery.data.is_accepting_orders ? (
                  <>
                    <PauseCircle className="size-4" />
                    Tạm ngưng nhận đơn (Quá tải bếp)
                  </>
                ) : (
                  <>
                    <PlayCircle className="size-4" />
                    Mở lại nhận đơn chi nhánh
                  </>
                )}
              </Button>
            </div>
          )}

          {branchDashQuery.isError && (
            <QueryErrorState
              title="Không tải được thống kê chi nhánh"
              onRetry={() => branchDashQuery.refetch()}
            />
          )}

          {branchDashQuery.data && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Card className="border-[#E4D3BE] bg-white shadow-xs">
                <CardHeader className="pb-2">
                  <CardDescription className="text-xs font-semibold text-[#7A6355]">
                    Doanh thu gộp chi nhánh
                  </CardDescription>
                  <CardTitle className="font-display text-2xl font-extrabold text-[#241B18]">
                    {formatVnd(branchDashQuery.data.net_gmv)}
                  </CardTitle>
                </CardHeader>
              </Card>
              <Card className="border-[#E4D3BE] bg-white shadow-xs">
                <CardHeader className="pb-2">
                  <CardDescription className="text-xs font-semibold text-[#7A6355]">
                    Doanh thu thực nhận chi nhánh
                  </CardDescription>
                  <CardTitle className="font-display text-2xl font-extrabold text-emerald-700">
                    {formatVnd(branchDashQuery.data.total_merchant_payout)}
                  </CardTitle>
                </CardHeader>
              </Card>
              <Card className="border-[#E4D3BE] bg-white shadow-xs">
                <CardHeader className="pb-2">
                  <CardDescription className="text-xs font-semibold text-[#7A6355]">
                    Đơn hoàn thành / Tổng đơn
                  </CardDescription>
                  <CardTitle className="font-display text-2xl font-extrabold text-[#8D2525]">
                    {branchDashQuery.data.completed_orders} /{" "}
                    {branchDashQuery.data.total_orders}
                  </CardTitle>
                </CardHeader>
              </Card>
              <Card className="border-[#E4D3BE] bg-white shadow-xs">
                <CardHeader className="pb-2">
                  <CardDescription className="text-xs font-semibold text-[#7A6355]">
                    Tỷ lệ hủy đơn
                  </CardDescription>
                  <CardTitle className="font-display text-2xl font-extrabold text-[#241B18]">
                    {Math.round(branchDashQuery.data.cancellation_rate * 100)}%
                  </CardTitle>
                  <p className="text-[11px] text-[#7A6355]">
                    Đã hủy: {branchDashQuery.data.cancelled_orders} đơn
                  </p>
                </CardHeader>
              </Card>
            </div>
          )}

          {/* Branch Live Order Pipeline Summary Strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <div className="flex items-center gap-3 rounded-2xl border border-[#E4D3BE] bg-white p-4 shadow-xs">
              <div className="flex size-10 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
                <Clock className="size-5" />
              </div>
              <div>
                <div className="text-xs font-semibold text-[#7A6355]">
                  Chờ xác nhận
                </div>
                <div className="font-display text-xl font-extrabold text-[#241B18]">
                  {orderStats.pending}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3 rounded-2xl border border-[#E4D3BE] bg-white p-4 shadow-xs">
              <div className="flex size-10 items-center justify-center rounded-xl bg-orange-100 text-orange-700">
                <ChefHat className="size-5" />
              </div>
              <div>
                <div className="text-xs font-semibold text-[#7A6355]">
                  Đang chế biến
                </div>
                <div className="font-display text-xl font-extrabold text-[#241B18]">
                  {orderStats.preparing}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3 rounded-2xl border border-[#E4D3BE] bg-white p-4 shadow-xs">
              <div className="flex size-10 items-center justify-center rounded-xl bg-blue-100 text-blue-700">
                <Truck className="size-5" />
              </div>
              <div>
                <div className="text-xs font-semibold text-[#7A6355]">
                  Đang giao hàng
                </div>
                <div className="font-display text-xl font-extrabold text-[#241B18]">
                  {orderStats.delivering}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3 rounded-2xl border border-[#E4D3BE] bg-white p-4 shadow-xs">
              <div className="flex size-10 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                <CheckCircle2 className="size-5" />
              </div>
              <div>
                <div className="text-xs font-semibold text-[#7A6355]">
                  Hoàn thành
                </div>
                <div className="font-display text-xl font-extrabold text-[#241B18]">
                  {orderStats.completed}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3 rounded-2xl border border-[#E4D3BE] bg-white p-4 shadow-xs">
              <div className="flex size-10 items-center justify-center rounded-xl bg-red-100 text-red-700">
                <XCircle className="size-5" />
              </div>
              <div>
                <div className="text-xs font-semibold text-[#7A6355]">
                  Đã hủy
                </div>
                <div className="font-display text-xl font-extrabold text-[#241B18]">
                  {orderStats.cancelled}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ORDERS */}
      {activeTab === "ORDERS" && canOrders && (
        <AdminOrdersTab
          orders={adminOrdersQuery.data?.data ?? []}
          isLoading={adminOrdersQuery.isLoading}
          canDispatch3PL={isAdmin || isStoreManager}
          canCancelPaid={isAdmin || isStoreManager}
        />
      )}

      {/* BRANCH PRODUCT AVAILABILITY (ADMIN & STORE_MANAGER) */}
      {activeTab === "BRANCH_AVAIL" && canBranchManage && (
        <AdminBranchAvailabilityTab isAdmin={isAdmin} />
      )}

      {/* OPERATIONS (INVENTORY & DRIVERS) */}
      {activeTab === "OPERATIONS" && (canInventory || canDrivers) && (
        <AdminOperationsTab
          canManageInventory={canInventory}
          canManageDrivers={canDrivers}
          canStockIn={isAdmin || isStoreManager}
        />
      )}

      {/* BOM RECIPES & CONSUMPTION */}
      {activeTab === "BOM" && canBranchManage && (
        <AdminBomTab isAdmin={isAdmin} />
      )}

      {/* BUILDER INGREDIENTS */}
      {activeTab === "INGREDIENTS" && isAdmin && <AdminIngredientsTab />}

      {/* MARKETING & FLASH SALE */}
      {activeTab === "MARKETING" && canMarketing && <AdminMarketingTab />}

      {/* HERO VIDEO */}
      {activeTab === "HERO_VIDEO" && canMarketing && <AdminHeroVideoManager />}

      {/* PRODUCT MEDIA GOVERNANCE */}
      {activeTab === "MEDIA_GOV" && canMarketing && <AdminMediaGovernanceTab />}

      {/* LIVE CHAT CSKH */}
      {activeTab === "LIVE_CHAT" && canSupport && <AdminSupportInbox />}

      {/* TABLE & PARTY BOOKINGS */}
      {activeTab === "BOOKINGS" && canSupport && <AdminBookingsManager />}

      {/* SUPPORT TICKETS */}
      {activeTab === "SUPPORT" && canSupport && (
        <AdminSupportTab
          canGrantVoucher={isAdmin || isStoreManager}
          maxVoucherAmount={isAdmin ? 500_000 : 100_000}
        />
      )}

      {/* PRODUCTS */}
      {activeTab === "PRODUCTS" && isAdmin && <AdminProductsTab />}

      {/* STORES / BRANCHES */}
      {activeTab === "STORES" && isAdmin && (
        <AdminStoresTab
          stores={storesQuery.data?.data ?? []}
          isPending={updateStoreStatusMutation.isPending}
          onUpdateStore={(payload) => updateStoreStatusMutation.mutate(payload)}
        />
      )}

      {/* VOUCHERS */}
      {activeTab === "VOUCHERS" && isAdmin && (
        <AdminVouchersTab
          vouchers={vouchersQuery.data?.data ?? []}
          stores={storesQuery.data?.data ?? []}
          users={adminUsersQuery.data?.data ?? []}
          isUpdating={togglePlatformVoucherMutation.isPending}
          onToggleActive={(id, isActive) =>
            togglePlatformVoucherMutation.mutate({ id, isActive })
          }
        />
      )}

      {/* REFUNDS */}
      {activeTab === "REFUNDS" && isAdmin && (
        <AdminRefundsTab
          refunds={refundsQuery.data?.data ?? []}
          isResolving={resolveRefundMutation.isPending}
          onResolve={(payload) => resolveRefundMutation.mutate(payload)}
        />
      )}

      {/* USERS & ROLES */}
      {activeTab === "USERS" && isAdmin && (
        <div className="space-y-4 rounded-2xl border border-[#E4D3BE] bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-extrabold text-[#241B18]">
                Danh sách tài khoản &amp; Phân quyền
              </h2>
              <p className="text-xs text-[#7A6355]">
                Quản lý 4 vai trò: ADMIN, STORE_MANAGER, STAFF và CUSTOMER
              </p>
            </div>
            <AddUser />
          </div>
          <Suspense fallback={<PendingUsers />}>
            <UsersTableContent />
          </Suspense>
        </div>
      )}
    </AdminLayoutShell>
  )
}
