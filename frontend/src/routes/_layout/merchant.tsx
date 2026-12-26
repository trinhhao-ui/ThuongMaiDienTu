import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { createFileRoute, redirect } from "@tanstack/react-router"
import { AxiosError } from "axios"
import {
  CheckCircle2,
  ChefHat,
  DollarSign,
  Package,
  Plus,
  Power,
  Send,
  SlidersHorizontal,
  Store as StoreIcon,
  Truck,
} from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import {
  AnalyticsService,
  type CarrierStatus,
  CatalogService,
  type FulfillmentType,
  type OrderStatus,
  OrdersService,
  type ProductPublic,
  ShippingService,
  StoresService,
  UsersService,
  VouchersService,
} from "@/client"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  CARRIER_STATUS_LABELS,
  formatVnd,
  ORDER_STATUS_LABELS,
  STORE_STATUS_LABELS,
} from "@/lib/format"

export const Route = createFileRoute("/_layout/merchant")({
  component: MerchantPortal,
  beforeLoad: async () => {
    const { data: user } = await UsersService.readUserMe()
    if (
      user.role !== "MERCHANT" &&
      user.role !== "ADMIN" &&
      !user.is_superuser
    ) {
      throw redirect({ to: "/" })
    }
  },
  head: () => ({
    meta: [{ title: "Kênh Người Bán - Unopizza" }],
  }),
})

function MerchantPortal() {
  const queryClient = useQueryClient()

  // Store registration form
  const [storeName, setStoreName] = useState("")
  const [storeAddress, setStoreAddress] = useState("")
  const [storeDistrict, setStoreDistrict] = useState("Quận 1")
  const [storeDesc, setStoreDesc] = useState("")

  // New product form
  const [prodName, setProdName] = useState("")
  const [prodDesc, setProdDesc] = useState("")
  const [prodType, setProdType] = useState<FulfillmentType>("INSTANT")
  const [prodPrice, setProdPrice] = useState("180000")
  const [prodStock, setProdStock] = useState("20")
  const [prodHalf, setProdHalf] = useState(true)

  // New store voucher form
  const [vCode, setVCode] = useState("")
  const [vValue, setVValue] = useState("20000")

  // Stock edits & Modifiers dialog state
  const [stockEdits, setStockEdits] = useState<Record<string, string>>({})
  const [modProduct, setModProduct] = useState<ProductPublic | null>(null)
  const [newGroupName, setNewGroupName] = useState("")
  const [newGroupRequired, setNewGroupRequired] = useState(false)
  const [newGroupMax, setNewGroupMax] = useState("1")
  const [modInputs, setModInputs] = useState<
    Record<string, { name: string; price: string }>
  >({})

  const storeQuery = useQuery({
    queryKey: ["merchant-store"],
    queryFn: async () => {
      try {
        return (await StoresService.getMerchantStore()).data
      } catch (err) {
        if (err instanceof AxiosError && err.response?.status === 404) {
          return null
        }
        throw err
      }
    },
    retry: false,
  })

  const hasStore = Boolean(storeQuery.data)

  const dashboardQuery = useQuery({
    queryKey: ["merchant-dashboard"],
    queryFn: async () => (await AnalyticsService.getMerchantDashboard()).data,
    enabled: hasStore,
  })

  const subOrdersQuery = useQuery({
    queryKey: ["merchant-sub-orders"],
    queryFn: async () => (await OrdersService.merchantListSubOrders()).data,
    enabled: hasStore,
  })

  const productsQuery = useQuery({
    queryKey: ["merchant-products"],
    queryFn: async () => (await CatalogService.merchantListProducts()).data,
    enabled: hasStore,
  })

  const shippingConfigQuery = useQuery({
    queryKey: ["shipping-config"],
    queryFn: async () => (await ShippingService.getShippingConfig()).data,
    enabled: hasStore,
  })

  const modDetailQuery = useQuery({
    queryKey: ["merchant-product-detail", modProduct?.id],
    queryFn: async () =>
      (
        await CatalogService.merchantGetProductDetail({
          path: { product_id: modProduct!.id },
        })
      ).data,
    enabled: Boolean(modProduct?.id),
  })

  const registerStoreMutation = useMutation({
    mutationFn: () =>
      StoresService.registerMerchantStore({
        body: {
          name: storeName,
          address: storeAddress,
          district: storeDistrict,
          description: storeDesc || null,
          open_time: "09:00:00",
          close_time: "22:30:00",
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["merchant-store"] })
      toast.success("Đã gửi đăng ký gian hàng (chờ Admin duyệt)!")
    },
    onError: () => toast.error("Đăng ký gian hàng thất bại"),
  })

  const toggleKitchenMutation = useMutation({
    mutationFn: (accepting: boolean) =>
      StoresService.updateMerchantStore({
        body: { is_accepting_orders: accepting },
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["merchant-store"] })
      queryClient.invalidateQueries({ queryKey: ["stores"] })
      toast.success(
        res.data.is_accepting_orders
          ? "Bếp đã mở nhận đơn!"
          : "Đã tạm ngưng nhận đơn Pizza tươi!",
      )
    },
  })

  const updateOrderStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: OrderStatus }) =>
      OrdersService.merchantUpdateSubOrderStatus({
        path: { sub_order_id: id },
        body: { status },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["merchant-sub-orders"] })
      queryClient.invalidateQueries({ queryKey: ["merchant-dashboard"] })
      queryClient.invalidateQueries({ queryKey: ["merchant-products"] })
      toast.success("Đã cập nhật trạng thái đơn hàng!")
    },
    onError: (err) => {
      const detail =
        err instanceof AxiosError
          ? (err.response?.data as { detail?: string })?.detail
          : undefined
      toast.error(detail || "Bước chuyển trạng thái không hợp lệ")
    },
  })

  const dispatch3plMutation = useMutation({
    mutationFn: (subOrderId: string) =>
      ShippingService.merchantDispatchSubOrder({
        path: { sub_order_id: subOrderId },
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["merchant-sub-orders"] })
      queryClient.invalidateQueries({ queryKey: ["merchant-dashboard"] })
      const ship = res.data.shipment
      toast.success(
        ship
          ? `Đã gọi ${ship.carrier} · Mã vận đơn: ${ship.tracking_code}`
          : "Đã bàn giao đơn cho đối tác vận chuyển 3PL!",
      )
    },
    onError: (err) => {
      const detail =
        err instanceof AxiosError
          ? (err.response?.data as { detail?: string })?.detail
          : undefined
      toast.error(detail || "Không thể gọi đơn vị vận chuyển 3PL")
    },
  })

  const simulateWebhookMutation = useMutation({
    mutationFn: ({
      subOrderId,
      eventStatus,
    }: {
      subOrderId: string
      eventStatus: CarrierStatus
    }) =>
      ShippingService.simulateMockShippingEvent({
        body: {
          sub_order_id: subOrderId,
          event_status: eventStatus,
        },
      }),
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ["merchant-sub-orders"] })
      queryClient.invalidateQueries({ queryKey: ["merchant-dashboard"] })
      queryClient.invalidateQueries({ queryKey: ["my-orders"] })
      toast.success(
        `Webhook 3PL: ${CARRIER_STATUS_LABELS[vars.eventStatus] ?? vars.eventStatus}`,
      )
    },
    onError: (err) => {
      const detail =
        err instanceof AxiosError
          ? (err.response?.data as { detail?: string })?.detail
          : undefined
      toast.error(detail || "Mô phỏng webhook 3PL thất bại")
    },
  })

  const createProductMutation = useMutation({
    mutationFn: () =>
      CatalogService.merchantCreateProduct({
        body: {
          name: prodName,
          description: prodDesc || null,
          fulfillment_type: prodType,
          base_price: Number(prodPrice),
          stock_quantity: prodType === "STANDARD" ? Number(prodStock) : null,
          is_half_eligible: prodType === "INSTANT" ? prodHalf : false,
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["merchant-products"] })
      setProdName("")
      setProdDesc("")
      toast.success("Đã thêm món mới (AI Embedding đang tự động index)!")
    },
    onError: () => toast.error("Không thể tạo sản phẩm"),
  })

  const createVoucherMutation = useMutation({
    mutationFn: () => {
      const now = new Date()
      const end = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000)
      return VouchersService.merchantCreateStoreVoucher({
        body: {
          code: vCode.trim().toUpperCase(),
          discount_type: "FIXED",
          discount_value: Number(vValue),
          min_order_amount: 100000,
          usage_limit: 100,
          valid_from: now.toISOString(),
          valid_to: end.toISOString(),
        },
      })
    },
    onSuccess: () => {
      setVCode("")
      queryClient.invalidateQueries({ queryKey: ["active-vouchers"] })
      toast.success("Đã phát hành voucher quán!")
    },
    onError: () => toast.error("Mã voucher bị trùng hoặc không hợp lệ"),
  })

  const updateProductMutation = useMutation({
    mutationFn: ({
      productId,
      stockQuantity,
      isActive,
    }: {
      productId: string
      stockQuantity?: number
      isActive?: boolean
    }) =>
      CatalogService.merchantUpdateProduct({
        path: { product_id: productId },
        body: {
          stock_quantity: stockQuantity,
          is_active: isActive,
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["merchant-products"] })
      toast.success("Đã cập nhật sản phẩm!")
    },
    onError: () => toast.error("Cập nhật sản phẩm thất bại"),
  })

  const createModGroupMutation = useMutation({
    mutationFn: () =>
      CatalogService.merchantCreateModifierGroup({
        path: { product_id: modProduct!.id },
        body: {
          name: newGroupName.trim(),
          is_required: newGroupRequired,
          min_select: newGroupRequired ? 1 : 0,
          max_select: Math.max(1, Number(newGroupMax) || 1),
        },
      }),
    onSuccess: () => {
      setNewGroupName("")
      queryClient.invalidateQueries({
        queryKey: ["merchant-product-detail", modProduct?.id],
      })
      toast.success("Đã thêm nhóm tùy chọn!")
    },
    onError: () => toast.error("Không thể tạo nhóm tùy chọn"),
  })

  const createModifierMutation = useMutation({
    mutationFn: ({
      groupId,
      name,
      priceDelta,
    }: {
      groupId: string
      name: string
      priceDelta: number
    }) =>
      CatalogService.merchantCreateModifier({
        path: { group_id: groupId },
        body: {
          name: name.trim(),
          price_delta: Math.max(0, priceDelta),
          is_available: true,
        },
      }),
    onSuccess: (_, vars) => {
      setModInputs((prev) => ({
        ...prev,
        [vars.groupId]: { name: "", price: "0" },
      }))
      queryClient.invalidateQueries({
        queryKey: ["merchant-product-detail", modProduct?.id],
      })
      toast.success("Đã thêm tùy chọn!")
    },
    onError: () => toast.error("Không thể thêm tùy chọn"),
  })

  const toggleModifierMutation = useMutation({
    mutationFn: ({
      modifierId,
      isAvailable,
    }: {
      modifierId: string
      isAvailable: boolean
    }) =>
      CatalogService.merchantUpdateModifier({
        path: { modifier_id: modifierId },
        body: { is_available: isAvailable },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["merchant-product-detail", modProduct?.id],
      })
      toast.success("Đã cập nhật trạng thái tùy chọn!")
    },
  })

  if (storeQuery.isLoading) {
    return (
      <p className="text-sm text-muted-foreground">
        Đang tải thông tin gian hàng...
      </p>
    )
  }

  if (!storeQuery.data) {
    return (
      <Card className="mx-auto max-w-xl">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <StoreIcon className="size-5 text-orange-600" />
            Đăng ký Gian hàng Merchant trên Unopizza
          </CardTitle>
          <CardDescription>
            Sau khi gửi đăng ký, gian hàng sẽ ở trạng thái PENDING cho tới khi
            Admin duyệt.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <Label>Tên quán Pizza / Thương hiệu</Label>
            <Input
              placeholder="vd: Venezia Woodfire Pizza"
              value={storeName}
              onChange={(e) => setStoreName(e.target.value)}
            />
          </div>
          <div>
            <Label>Địa chỉ</Label>
            <Input
              placeholder="vd: 22 Lê Lợi"
              value={storeAddress}
              onChange={(e) => setStoreAddress(e.target.value)}
            />
          </div>
          <div>
            <Label>Quận / Huyện</Label>
            <Input
              value={storeDistrict}
              onChange={(e) => setStoreDistrict(e.target.value)}
            />
          </div>
          <div>
            <Label>Mô tả ngắn</Label>
            <Input
              placeholder="Chuyên Pizza nướng củi & nguyên liệu thủ công"
              value={storeDesc}
              onChange={(e) => setStoreDesc(e.target.value)}
            />
          </div>
          <Button
            className="w-full bg-orange-600 hover:bg-orange-700"
            disabled={
              !storeName || !storeAddress || registerStoreMutation.isPending
            }
            onClick={() => registerStoreMutation.mutate()}
          >
            Gửi đăng ký gian hàng
          </Button>
        </CardContent>
      </Card>
    )
  }

  const store = storeQuery.data
  const dash = dashboardQuery.data
  const enableMockShipping =
    shippingConfigQuery.data?.enable_mock_shipping ?? true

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
            {store.address}, {store.district} · Hoa hồng sàn:{" "}
            {Math.round((store.commission_rate ?? 0.15) * 100)}%
          </p>
        </div>

        <Button
          variant={store.is_accepting_orders ? "default" : "destructive"}
          className="shrink-0 gap-2"
          disabled={toggleKitchenMutation.isPending}
          onClick={() =>
            toggleKitchenMutation.mutate(!store.is_accepting_orders)
          }
        >
          <Power className="size-4" />
          {store.is_accepting_orders
            ? "Bếp ĐANG MỞ (Bấm để tạm ngưng)"
            : "Bếp ĐANG TẠM NGƯNG (Bấm để mở lại)"}
        </Button>
      </div>

      {/* KPI Summary */}
      {dash && (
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
      )}

      <Tabs defaultValue="ORDERS" className="w-full min-w-0">
        <TabsList className="flex h-auto w-full flex-wrap justify-start">
          <TabsTrigger value="ORDERS" className="gap-1.5">
            <ChefHat className="size-4" />
            Quản lý Đơn hàng ({subOrdersQuery.data?.count ?? 0})
          </TabsTrigger>
          <TabsTrigger value="MENU" className="gap-1.5">
            <Package className="size-4" />
            Menu &amp; Tồn kho ({productsQuery.data?.count ?? 0})
          </TabsTrigger>
          <TabsTrigger value="LEDGER" className="gap-1.5">
            <DollarSign className="size-4" />
            Lịch sử Đối soát
          </TabsTrigger>
        </TabsList>

        {/* Orders State Machine + 3PL Dispatch Table */}
        <TabsContent value="ORDERS" className="mt-4 w-full min-w-0">
          <Card className="w-full min-w-0">
            <CardContent className="w-full min-w-0 overflow-x-auto pt-6">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Đơn con</TableHead>
                    <TableHead>Luồng</TableHead>
                    <TableHead>Món đặt</TableHead>
                    <TableHead>Thực nhận</TableHead>
                    <TableHead>Trạng thái &amp; 3PL</TableHead>
                    <TableHead className="text-right">Hành động</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(subOrdersQuery.data?.data ?? []).map((so) => {
                    const isInstant = so.fulfillment_type === "INSTANT"
                    const ship = so.shipment
                    return (
                      <TableRow key={so.id}>
                        <TableCell className="font-mono text-xs">
                          {so.id.slice(0, 8)}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className={
                              isInstant
                                ? "border-orange-400 text-orange-600"
                                : "border-blue-400 text-blue-600"
                            }
                          >
                            {so.fulfillment_type}
                          </Badge>
                        </TableCell>
                        <TableCell className="min-w-[200px] max-w-[260px] whitespace-normal text-xs leading-relaxed">
                          {(so.items ?? [])
                            .map((i) => {
                              const half = i.second_half_name_snapshot
                                ? ` / ½ ${i.second_half_name_snapshot}`
                                : ""
                              const mods =
                                i.modifiers && i.modifiers.length > 0
                                  ? ` (${i.modifiers
                                      .map((m) => m.modifier_name_snapshot)
                                      .join(", ")})`
                                  : ""
                              return `${i.quantity}x ${i.product_name_snapshot}${half}${mods}`
                            })
                            .join(", ")}
                        </TableCell>
                        <TableCell className="font-semibold text-emerald-600">
                          {formatVnd(so.merchant_payout)}
                        </TableCell>
                        <TableCell className="min-w-[170px] whitespace-normal">
                          <div className="flex flex-col gap-1">
                            <Badge
                              className="w-fit"
                              variant={
                                so.status === "CANCELLED"
                                  ? "destructive"
                                  : so.status === "COMPLETED"
                                    ? "default"
                                    : "secondary"
                              }
                            >
                              {ORDER_STATUS_LABELS[so.status] ?? so.status}
                            </Badge>
                            {ship && (
                              <div className="rounded border bg-muted/40 px-2 py-1 text-[11px] leading-tight">
                                <div className="flex items-center gap-1 font-semibold">
                                  <Truck className="size-3 text-orange-600" />
                                  <span>{ship.carrier}</span>
                                  <span className="font-mono text-muted-foreground">
                                    {ship.tracking_code}
                                  </span>
                                </div>
                                <div className="text-muted-foreground">
                                  {CARRIER_STATUS_LABELS[ship.carrier_status] ??
                                    ship.carrier_status}
                                </div>
                              </div>
                            )}
                            {so.cancel_reason && (
                              <span className="text-[11px] text-destructive">
                                Lý do: {so.cancel_reason}
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="min-w-[210px] whitespace-normal text-right">
                          <div className="flex flex-wrap justify-end gap-1.5">
                            {so.status === "PENDING" && (
                              <>
                                <Button
                                  size="sm"
                                  disabled={updateOrderStatusMutation.isPending}
                                  onClick={() =>
                                    updateOrderStatusMutation.mutate({
                                      id: so.id,
                                      status: isInstant
                                        ? "PREPARING"
                                        : "PACKING",
                                    })
                                  }
                                >
                                  →{" "}
                                  {isInstant
                                    ? "Đang nướng bánh"
                                    : "Đang đóng gói"}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="destructive"
                                  disabled={updateOrderStatusMutation.isPending}
                                  onClick={() =>
                                    updateOrderStatusMutation.mutate({
                                      id: so.id,
                                      status: "CANCELLED",
                                    })
                                  }
                                >
                                  Hủy
                                </Button>
                              </>
                            )}

                            {(so.status === "PREPARING" ||
                              so.status === "PACKING") && (
                              <>
                                <Button
                                  size="sm"
                                  className={
                                    isInstant
                                      ? "gap-1 bg-orange-600 hover:bg-orange-700"
                                      : "gap-1 bg-blue-600 hover:bg-blue-700"
                                  }
                                  disabled={dispatch3plMutation.isPending}
                                  onClick={() =>
                                    dispatch3plMutation.mutate(so.id)
                                  }
                                >
                                  <Send className="size-3.5" />
                                  {isInstant ? "Gọi AhaMove" : "Gọi GHN"}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="destructive"
                                  disabled={updateOrderStatusMutation.isPending}
                                  onClick={() =>
                                    updateOrderStatusMutation.mutate({
                                      id: so.id,
                                      status: "CANCELLED",
                                    })
                                  }
                                >
                                  Hủy
                                </Button>
                              </>
                            )}

                            {so.status === "DELIVERING" &&
                              ship &&
                              enableMockShipping && (
                                <>
                                  {ship.carrier_status !== "PICKED_UP" && (
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="gap-1 text-xs"
                                      disabled={
                                        simulateWebhookMutation.isPending
                                      }
                                      onClick={() =>
                                        simulateWebhookMutation.mutate({
                                          subOrderId: so.id,
                                          eventStatus: "PICKED_UP",
                                        })
                                      }
                                    >
                                      <Truck className="size-3.5" />
                                      Webhook: Đã lấy hàng
                                    </Button>
                                  )}
                                  <Button
                                    size="sm"
                                    className="gap-1 bg-emerald-600 text-xs hover:bg-emerald-700"
                                    disabled={simulateWebhookMutation.isPending}
                                    onClick={() =>
                                      simulateWebhookMutation.mutate({
                                        subOrderId: so.id,
                                        eventStatus: "DELIVERED",
                                      })
                                    }
                                  >
                                    <CheckCircle2 className="size-3.5" />
                                    Webhook: Giao thành công
                                  </Button>
                                </>
                              )}

                            {so.status === "DELIVERING" &&
                              (!ship || !enableMockShipping) && (
                                <Button
                                  size="sm"
                                  disabled={updateOrderStatusMutation.isPending}
                                  onClick={() =>
                                    updateOrderStatusMutation.mutate({
                                      id: so.id,
                                      status: "COMPLETED",
                                    })
                                  }
                                >
                                  → Hoàn thành
                                </Button>
                              )}
                          </div>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Menu & Stock & Store Voucher */}
        <TabsContent value="MENU" className="mt-4 w-full min-w-0 space-y-6">
          <div className="grid gap-6 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Plus className="size-4" />
                  Thêm sản phẩm mới
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div>
                  <Label>Tên món</Label>
                  <Input
                    placeholder="vd: Pizza Phô Mai Salami"
                    value={prodName}
                    onChange={(e) => setProdName(e.target.value)}
                  />
                </div>
                <div>
                  <Label>Mô tả (dùng cho AI Semantic Search)</Label>
                  <Input
                    placeholder="Mô tả hương vị, độ cay, nguyên liệu..."
                    value={prodDesc}
                    onChange={(e) => setProdDesc(e.target.value)}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label>Loại giao hàng</Label>
                    <select
                      className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                      value={prodType}
                      onChange={(e) =>
                        setProdType(e.target.value as FulfillmentType)
                      }
                    >
                      <option value="INSTANT">Pizza Tươi (INSTANT)</option>
                      <option value="STANDARD">
                        Nguyên Liệu / DIY (STANDARD)
                      </option>
                    </select>
                  </div>
                  <div>
                    <Label>Giá bán (VND)</Label>
                    <Input
                      type="number"
                      value={prodPrice}
                      onChange={(e) => setProdPrice(e.target.value)}
                    />
                  </div>
                </div>
                {prodType === "STANDARD" ? (
                  <div>
                    <Label>Tồn kho ban đầu</Label>
                    <Input
                      type="number"
                      min={0}
                      value={prodStock}
                      onChange={(e) => setProdStock(e.target.value)}
                    />
                  </div>
                ) : (
                  <Label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={prodHalf}
                      onCheckedChange={(v) => setProdHalf(Boolean(v))}
                    />
                    Cho phép ghép Half-and-Half
                  </Label>
                )}
                <Button
                  className="w-full bg-orange-600 hover:bg-orange-700"
                  disabled={!prodName || createProductMutation.isPending}
                  onClick={() => createProductMutation.mutate()}
                >
                  Lưu sản phẩm
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Tạo Voucher riêng của quán
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div>
                  <Label>Mã voucher</Label>
                  <Input
                    placeholder="vd: QUAN25K"
                    value={vCode}
                    onChange={(e) => setVCode(e.target.value)}
                  />
                </div>
                <div>
                  <Label>Mức giảm cố định (VND)</Label>
                  <Input
                    type="number"
                    value={vValue}
                    onChange={(e) => setVValue(e.target.value)}
                  />
                </div>
                <Button
                  variant="secondary"
                  className="w-full"
                  disabled={!vCode || createVoucherMutation.isPending}
                  onClick={() => createVoucherMutation.mutate()}
                >
                  Phát hành Voucher Quán
                </Button>
              </CardContent>
            </Card>
          </div>

          <Card className="w-full min-w-0">
            <CardContent className="w-full min-w-0 overflow-x-auto pt-6">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Tên sản phẩm</TableHead>
                    <TableHead>Loại</TableHead>
                    <TableHead>Giá gốc</TableHead>
                    <TableHead>Tồn kho</TableHead>
                    <TableHead>Trạng thái</TableHead>
                    <TableHead className="text-right">Quản lý</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(productsQuery.data?.data ?? []).map((p) => {
                    const stockVal =
                      stockEdits[p.id] ?? String(p.stock_quantity ?? 0)
                    return (
                      <TableRow key={p.id}>
                        <TableCell className="font-medium">
                          {p.name}
                          {p.is_half_eligible && (
                            <Badge variant="secondary" className="ml-2 text-xs">
                              Half-and-Half
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline">{p.fulfillment_type}</Badge>
                        </TableCell>
                        <TableCell>{formatVnd(p.base_price)}</TableCell>
                        <TableCell>
                          {p.fulfillment_type === "STANDARD" ? (
                            <div className="flex items-center gap-1.5">
                              <Input
                                type="number"
                                min={0}
                                className="h-8 w-20"
                                value={stockVal}
                                onChange={(e) =>
                                  setStockEdits((prev) => ({
                                    ...prev,
                                    [p.id]: e.target.value,
                                  }))
                                }
                              />
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-8"
                                disabled={updateProductMutation.isPending}
                                onClick={() =>
                                  updateProductMutation.mutate({
                                    productId: p.id,
                                    stockQuantity: Math.max(
                                      0,
                                      Number(stockVal) || 0,
                                    ),
                                  })
                                }
                              >
                                Lưu
                              </Button>
                            </div>
                          ) : (
                            "N/A (Tươi)"
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={p.is_active ? "default" : "secondary"}
                          >
                            {p.is_active ? "Đang bán" : "Tạm ẩn"}
                          </Badge>
                        </TableCell>
                        <TableCell className="space-x-2 text-right">
                          {p.fulfillment_type === "INSTANT" && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="gap-1"
                              onClick={() => setModProduct(p)}
                            >
                              <SlidersHorizontal className="size-3.5" />
                              Modifiers
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={updateProductMutation.isPending}
                            onClick={() =>
                              updateProductMutation.mutate({
                                productId: p.id,
                                isActive: !p.is_active,
                              })
                            }
                          >
                            {p.is_active ? "Ẩn món" : "Mở bán"}
                          </Button>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Reconciliation Ledger */}
        <TabsContent value="LEDGER" className="mt-4 w-full min-w-0">
          <Card className="w-full min-w-0">
            <CardContent className="w-full min-w-0 overflow-x-auto pt-6">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Đơn con</TableHead>
                    <TableHead>Trạng thái</TableHead>
                    <TableHead>Tạm tính</TableHead>
                    <TableHead>Giảm quán</TableHead>
                    <TableHead>Hoa hồng</TableHead>
                    <TableHead>Phí sàn</TableHead>
                    <TableHead>Thực nhận</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(dash?.recent_ledger ?? []).map((row) => (
                    <TableRow key={row.sub_order_id}>
                      <TableCell className="font-mono text-xs">
                        {row.sub_order_id.slice(0, 8)}
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary">
                          {ORDER_STATUS_LABELS[row.status] ?? row.status}
                        </Badge>
                      </TableCell>
                      <TableCell>{formatVnd(row.subtotal)}</TableCell>
                      <TableCell>-{formatVnd(row.store_discount)}</TableCell>
                      <TableCell>
                        {Math.round(row.commission_rate_snapshot * 100)}%
                      </TableCell>
                      <TableCell className="text-amber-600">
                        -{formatVnd(row.platform_fee)}
                      </TableCell>
                      <TableCell className="font-semibold text-emerald-600">
                        {formatVnd(row.merchant_payout)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Modifier Management Dialog for INSTANT Products */}
      <Dialog
        open={Boolean(modProduct)}
        onOpenChange={(o) => !o && setModProduct(null)}
      >
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Quản lý Tùy chọn (Modifiers)</DialogTitle>
            <DialogDescription>
              {modProduct?.name} — Thêm nhóm Size / Đế / Viền / Topping cho bánh
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2 rounded-lg border p-3">
              <p className="text-sm font-semibold">Tạo nhóm tùy chọn mới</p>
              <div className="grid gap-2 sm:grid-cols-3">
                <Input
                  className="sm:col-span-2"
                  placeholder="vd: Chọn Xốt Chấm"
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                />
                <Input
                  type="number"
                  min={1}
                  placeholder="Max chọn"
                  value={newGroupMax}
                  onChange={(e) => setNewGroupMax(e.target.value)}
                />
              </div>
              <div className="flex items-center justify-between">
                <Label className="flex items-center gap-2 text-xs">
                  <Checkbox
                    checked={newGroupRequired}
                    onCheckedChange={(v) => setNewGroupRequired(Boolean(v))}
                  />
                  Nhóm bắt buộc chọn
                </Label>
                <Button
                  size="sm"
                  disabled={
                    !newGroupName.trim() || createModGroupMutation.isPending
                  }
                  onClick={() => createModGroupMutation.mutate()}
                >
                  Thêm nhóm
                </Button>
              </div>
            </div>

            {(modDetailQuery.data?.modifier_groups ?? []).map((grp) => {
              const draft = modInputs[grp.id] ?? { name: "", price: "0" }
              return (
                <div key={grp.id} className="space-y-2 rounded-lg border p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-sm">{grp.name}</span>
                    <Badge variant="outline">
                      {grp.is_required ? "Bắt buộc" : "Tùy chọn"} · Max{" "}
                      {grp.max_select}
                    </Badge>
                  </div>
                  <div className="space-y-1.5">
                    {(grp.modifiers ?? []).map((m) => (
                      <div
                        key={m.id}
                        className="flex items-center justify-between rounded border px-2.5 py-1.5 text-xs"
                      >
                        <span
                          className={
                            !m.is_available
                              ? "line-through text-muted-foreground"
                              : ""
                          }
                        >
                          {m.name} (+{formatVnd(m.price_delta)})
                        </span>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-6 text-xs"
                          onClick={() =>
                            toggleModifierMutation.mutate({
                              modifierId: m.id,
                              isAvailable: !m.is_available,
                            })
                          }
                        >
                          {m.is_available ? "Tạm hết" : "Mở lại"}
                        </Button>
                      </div>
                    ))}
                  </div>
                  <div className="flex gap-2 pt-1">
                    <Input
                      className="h-8 text-xs"
                      placeholder="Tên lựa chọn mới..."
                      value={draft.name}
                      onChange={(e) =>
                        setModInputs((prev) => ({
                          ...prev,
                          [grp.id]: { ...draft, name: e.target.value },
                        }))
                      }
                    />
                    <Input
                      className="h-8 w-28 text-xs"
                      type="number"
                      min={0}
                      placeholder="+VND"
                      value={draft.price}
                      onChange={(e) =>
                        setModInputs((prev) => ({
                          ...prev,
                          [grp.id]: { ...draft, price: e.target.value },
                        }))
                      }
                    />
                    <Button
                      size="sm"
                      className="h-8"
                      disabled={
                        !draft.name.trim() || createModifierMutation.isPending
                      }
                      onClick={() =>
                        createModifierMutation.mutate({
                          groupId: grp.id,
                          name: draft.name,
                          priceDelta: Number(draft.price) || 0,
                        })
                      }
                    >
                      +
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
