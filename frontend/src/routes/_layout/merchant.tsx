import { createFileRoute, redirect } from "@tanstack/react-router"
import {
  ChefHat,
  DollarSign,
  ImagePlus,
  Package,
  Power,
  Settings,
  TicketPercent,
} from "lucide-react"

import { UsersService } from "@/client"
import { AdminIngredientsTab } from "@/components/Admin/AdminIngredientsTab"
import {
  CardGridSkeleton,
  QueryErrorState,
} from "@/components/Common/QueryState"
import { MerchantLedgerTab } from "@/components/Merchant/MerchantLedgerTab"
import { MerchantMenuTab } from "@/components/Merchant/MerchantMenuTab"
import { MerchantOrdersTab } from "@/components/Merchant/MerchantOrdersTab"
import { MerchantRegistrationCard } from "@/components/Merchant/MerchantRegistrationCard"
import { MerchantSettingsTab } from "@/components/Merchant/MerchantSettingsTab"
import { MerchantVouchersTab } from "@/components/Merchant/MerchantVouchersTab"
import { ModifierManagerDialog } from "@/components/Merchant/ModifierManagerDialog"
import { Badge } from "@/components/ui/badge"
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
import { useMerchantPortal } from "@/hooks/useMerchantPortal"
import { formatVnd, STORE_STATUS_LABELS } from "@/lib/format"

export const Route = createFileRoute("/_layout/merchant")({
  component: MerchantPortal,
  beforeLoad: async () => {
    if (!isLoggedIn()) {
      throw redirect({ to: "/login", search: { redirect: "/admin" } })
    }
    const { data: user } = await UsersService.readUserMe()
    if (
      user.is_superuser ||
      ["ADMIN", "STORE_MANAGER", "STAFF"].includes(user.role)
    ) {
      throw redirect({ to: "/admin" })
    }
    throw redirect({ to: "/" })
  },
  head: () => ({
    meta: [{ title: "Quản trị Chi nhánh - UnoPizza" }],
  }),
})

function MerchantPortal() {
  const { user: currentUser } = useAuth()
  const isAdmin = Boolean(
    currentUser?.is_superuser || currentUser?.role === "ADMIN",
  )
  const m = useMerchantPortal()

  if (m.storeQuery.isLoading) {
    return <CardGridSkeleton count={3} />
  }

  if (m.storeQuery.isError) {
    return (
      <QueryErrorState
        title="Không tải được thông tin gian hàng"
        onRetry={() => m.storeQuery.refetch()}
      />
    )
  }

  if (!m.storeQuery.data) {
    return (
      <MerchantRegistrationCard
        isPending={m.registerStoreMutation.isPending}
        onRegister={(payload) => m.registerStoreMutation.mutate(payload)}
      />
    )
  }

  const store = m.storeQuery.data
  const dash = m.dashboardQuery.data
  const enableMockShipping =
    m.shippingConfigQuery.data?.enable_mock_shipping ?? false

  return (
    <div className="flex w-full min-w-0 flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">{store.name}</h1>
            <Badge
              className={
                store.status === "APPROVED" ? "bg-emerald-600 text-white" : ""
              }
              variant={
                store.status === "SUSPENDED" ? "destructive" : "secondary"
              }
            >
              {STORE_STATUS_LABELS[store.status] ?? store.status}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            {store.address}, {store.district}
            {isAdmin
              ? ` · Hoa hồng sàn: ${Math.round((store.commission_rate ?? 0.15) * 100)}%`
              : " · Cổng vận hành Nhân viên bếp & Thực đơn"}
          </p>
        </div>

        <Button
          variant={store.is_accepting_orders ? "default" : "destructive"}
          className="shrink-0 gap-2"
          disabled={m.toggleKitchenMutation.isPending}
          onClick={() =>
            m.toggleKitchenMutation.mutate(!store.is_accepting_orders)
          }
        >
          <Power className="size-4" />
          {store.is_accepting_orders
            ? "Bếp ĐANG MỞ (Bấm để tạm ngưng)"
            : "Bếp ĐANG TẠM NGƯNG (Bấm để mở lại)"}
        </Button>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div>
          <Label className="text-xs">Từ ngày</Label>
          <Input
            type="date"
            className="h-8 w-40 text-xs"
            value={m.dateFrom}
            onChange={(e) => m.setDateFrom(e.target.value)}
          />
        </div>
        <div>
          <Label className="text-xs">Đến ngày</Label>
          <Input
            type="date"
            className="h-8 w-40 text-xs"
            value={m.dateTo}
            onChange={(e) => m.setDateTo(e.target.value)}
          />
        </div>
        {(m.dateFrom || m.dateTo) && (
          <Button
            size="sm"
            variant="ghost"
            className="h-8 text-xs"
            onClick={() => {
              m.setDateFrom("")
              m.setDateTo("")
            }}
          >
            Xóa lọc ngày
          </Button>
        )}
      </div>

      {isAdmin && dash ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Card className="min-w-0">
            <CardHeader className="pb-2">
              <CardDescription>
                Doanh thu Net (sau voucher quán)
              </CardDescription>
              <CardTitle className="truncate text-2xl">
                {formatVnd(dash.net_gmv)}
              </CardTitle>
            </CardHeader>
          </Card>
          <Card className="min-w-0">
            <CardHeader className="pb-2">
              <CardDescription>Khấu trừ hoa hồng sàn</CardDescription>
              <CardTitle className="truncate text-2xl text-amber-600">
                -{formatVnd(dash.total_platform_fee)}
              </CardTitle>
            </CardHeader>
          </Card>
          <Card className="min-w-0">
            <CardHeader className="pb-2">
              <CardDescription>Thực nhận Merchant (Payout)</CardDescription>
              <CardTitle className="truncate text-2xl text-emerald-600">
                {formatVnd(dash.total_merchant_payout)}
              </CardTitle>
            </CardHeader>
          </Card>
          <Card className="min-w-0">
            <CardHeader className="pb-2">
              <CardDescription>Hoàn thành / Tỷ lệ hủy</CardDescription>
              <CardTitle className="truncate text-2xl">
                {dash.completed_orders} đơn ·{" "}
                {Math.round(dash.cancellation_rate * 100)}% hủy
              </CardTitle>
            </CardHeader>
          </Card>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Card className="min-w-0">
            <CardHeader className="pb-2">
              <CardDescription>Đơn hàng chi nhánh</CardDescription>
              <CardTitle className="truncate text-2xl">
                {m.subOrdersQuery.data?.count ?? 0} đơn
              </CardTitle>
            </CardHeader>
          </Card>
          <Card className="min-w-0">
            <CardHeader className="pb-2">
              <CardDescription>Món đang quản lý</CardDescription>
              <CardTitle className="truncate text-2xl text-[#C83E2B]">
                {m.productsQuery.data?.count ?? 0} món
              </CardTitle>
            </CardHeader>
          </Card>
          <Card className="min-w-0">
            <CardHeader className="pb-2">
              <CardDescription>Trạng thái bếp</CardDescription>
              <CardTitle className="truncate text-2xl text-emerald-600">
                {store.is_accepting_orders ? "Đang nhận đơn" : "Tạm ngưng"}
              </CardTitle>
            </CardHeader>
          </Card>
        </div>
      )}

      <Tabs defaultValue="ORDERS" className="w-full min-w-0">
        <TabsList className="flex h-auto w-full flex-wrap justify-start">
          <TabsTrigger value="ORDERS" className="gap-1.5">
            <ChefHat className="size-4" />
            Quản lý Đơn hàng ({m.subOrdersQuery.data?.count ?? 0})
          </TabsTrigger>
          <TabsTrigger value="MENU" className="gap-1.5">
            <Package className="size-4" />
            Menu &amp; Tồn kho ({m.productsQuery.data?.count ?? 0})
          </TabsTrigger>
          <TabsTrigger value="PIZZA_IMAGES" className="gap-1.5">
            <ImagePlus className="size-4" />
            Quản lý Hình ảnh Pizza
          </TabsTrigger>
          <TabsTrigger value="VOUCHERS" className="gap-1.5">
            <TicketPercent className="size-4" />
            Voucher Quán ({m.vouchersQuery.data?.count ?? 0})
          </TabsTrigger>
          {isAdmin && (
            <TabsTrigger value="LEDGER" className="gap-1.5">
              <DollarSign className="size-4" />
              Lịch sử Đối soát
            </TabsTrigger>
          )}
          <TabsTrigger value="SETTINGS" className="gap-1.5">
            <Settings className="size-4" />
            Cài đặt quán
          </TabsTrigger>
        </TabsList>

        <TabsContent value="ORDERS" className="mt-4 w-full min-w-0">
          <MerchantOrdersTab
            subOrders={m.subOrdersQuery.data?.data ?? []}
            enableMockShipping={enableMockShipping}
            pendingSubOrderId={m.pendingSubOrderId}
            isAdmin={isAdmin}
            onUpdateStatus={(id, status, reason) =>
              m.updateOrderStatusMutation.mutate({ id, status, reason })
            }
            onDispatch3pl={(id) => m.dispatch3plMutation.mutate(id)}
            onSimulateWebhook={(subOrderId, eventStatus) =>
              m.simulateWebhookMutation.mutate({ subOrderId, eventStatus })
            }
          />
        </TabsContent>

        <TabsContent value="MENU" className="mt-4 w-full min-w-0">
          <MerchantMenuTab
            products={m.productsQuery.data?.data ?? []}
            isCreating={m.createProductMutation.isPending}
            pendingProductId={m.pendingProductId}
            onCreateProduct={(body) => m.createProductMutation.mutate(body)}
            onUpdateProduct={(productId, body) =>
              m.updateProductMutation.mutate({ productId, body })
            }
            onDeleteProduct={(productId) =>
              m.deleteProductMutation.mutate(productId)
            }
            onOpenModifiers={(p) => m.setModProduct(p)}
          />
        </TabsContent>

        <TabsContent value="PIZZA_IMAGES" className="mt-4 w-full min-w-0">
          <AdminIngredientsTab />
        </TabsContent>

        <TabsContent value="VOUCHERS" className="mt-4 w-full min-w-0">
          <MerchantVouchersTab
            vouchers={m.vouchersQuery.data?.data ?? []}
            isCreating={m.createVoucherMutation.isPending}
            isUpdating={m.toggleVoucherMutation.isPending}
            onCreateVoucher={(body) => m.createVoucherMutation.mutate(body)}
            onToggleActive={(id, isActive) =>
              m.toggleVoucherMutation.mutate({ id, isActive })
            }
          />
        </TabsContent>

        <TabsContent value="LEDGER" className="mt-4 w-full min-w-0">
          <MerchantLedgerTab rows={dash?.recent_ledger ?? []} />
        </TabsContent>

        <TabsContent value="SETTINGS" className="mt-4 w-full min-w-0">
          <MerchantSettingsTab
            store={store}
            isSaving={m.updateStoreProfileMutation.isPending}
            onSave={(body) => m.updateStoreProfileMutation.mutate(body)}
          />
        </TabsContent>
      </Tabs>

      <ModifierManagerDialog
        product={m.modProduct}
        onClose={() => m.setModProduct(null)}
      />
    </div>
  )
}
