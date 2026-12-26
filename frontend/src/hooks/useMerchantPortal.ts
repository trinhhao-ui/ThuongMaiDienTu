import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { AxiosError } from "axios"
import { useState } from "react"
import { toast } from "sonner"

import {
  AnalyticsService,
  type CarrierStatus,
  CatalogService,
  type OrderStatus,
  OrdersService,
  type ProductCreate,
  type ProductPublic,
  type ProductUpdate,
  ShippingService,
  StoresService,
  type StoreUpdate,
  type VoucherCreate,
  VouchersService,
} from "@/client"
import { CARRIER_STATUS_LABELS } from "@/lib/format"

export function useMerchantPortal() {
  const queryClient = useQueryClient()
  const [dateFrom, setDateFrom] = useState("")
  const [dateTo, setDateTo] = useState("")
  const [modProduct, setModProduct] = useState<ProductPublic | null>(null)
  const [pendingSubOrderId, setPendingSubOrderId] = useState<string | null>(
    null,
  )
  const [pendingProductId, setPendingProductId] = useState<string | null>(null)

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
    queryKey: ["merchant-dashboard", dateFrom, dateTo],
    queryFn: async () =>
      (
        await AnalyticsService.getMerchantDashboard({
          query: {
            date_from: dateFrom || undefined,
            date_to: dateTo || undefined,
          },
        })
      ).data,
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

  const vouchersQuery = useQuery({
    queryKey: ["merchant-vouchers"],
    queryFn: async () =>
      (await VouchersService.merchantListStoreVouchers()).data,
    enabled: hasStore,
  })

  const shippingConfigQuery = useQuery({
    queryKey: ["shipping-config"],
    queryFn: async () => (await ShippingService.getShippingConfig()).data,
    enabled: hasStore,
  })

  const registerStoreMutation = useMutation({
    mutationFn: (payload: {
      name: string
      address: string
      district: string
      phone: string | null
      description: string | null
    }) =>
      StoresService.registerMerchantStore({
        body: { ...payload, open_time: "09:00:00", close_time: "22:30:00" },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["merchant-store"] })
      toast.success("Đã gửi đăng ký gian hàng (chờ Admin duyệt)!")
    },
    onError: () => toast.error("Đăng ký gian hàng thất bại"),
  })

  const updateStoreProfileMutation = useMutation({
    mutationFn: (body: StoreUpdate) =>
      StoresService.updateMerchantStore({ body }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["merchant-store"] })
      queryClient.invalidateQueries({ queryKey: ["stores"] })
      toast.success("Đã cập nhật thông tin cửa hàng!")
    },
    onError: (err) => {
      const detail =
        err instanceof AxiosError
          ? (err.response?.data as { detail?: string })?.detail
          : undefined
      toast.error(detail || "Cập nhật thông tin cửa hàng thất bại")
    },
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
    mutationFn: ({
      id,
      status,
      reason,
    }: {
      id: string
      status: OrderStatus
      reason?: string
    }) => {
      setPendingSubOrderId(id)
      return OrdersService.merchantUpdateSubOrderStatus({
        path: { sub_order_id: id },
        body: { status, cancel_reason: reason ?? null },
      })
    },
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
    onSettled: () => setPendingSubOrderId(null),
  })

  const dispatch3plMutation = useMutation({
    mutationFn: (subOrderId: string) => {
      setPendingSubOrderId(subOrderId)
      return ShippingService.merchantDispatchSubOrder({
        path: { sub_order_id: subOrderId },
      })
    },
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
    onSettled: () => setPendingSubOrderId(null),
  })

  const simulateWebhookMutation = useMutation({
    mutationFn: ({
      subOrderId,
      eventStatus,
    }: {
      subOrderId: string
      eventStatus: CarrierStatus
    }) => {
      setPendingSubOrderId(subOrderId)
      return ShippingService.simulateMockShippingEvent({
        body: { sub_order_id: subOrderId, event_status: eventStatus },
      })
    },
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
    onSettled: () => setPendingSubOrderId(null),
  })

  const createProductMutation = useMutation({
    mutationFn: (body: ProductCreate) =>
      CatalogService.merchantCreateProduct({ body }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["merchant-products"] })
      toast.success("Đã thêm món mới!")
    },
    onError: () => toast.error("Không thể tạo sản phẩm"),
  })

  const updateProductMutation = useMutation({
    mutationFn: ({
      productId,
      body,
    }: {
      productId: string
      body: ProductUpdate
    }) => {
      setPendingProductId(productId)
      return CatalogService.merchantUpdateProduct({
        path: { product_id: productId },
        body,
      })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["merchant-products"] })
      toast.success("Đã cập nhật sản phẩm!")
    },
    onError: () => toast.error("Cập nhật sản phẩm thất bại"),
    onSettled: () => setPendingProductId(null),
  })

  const deleteProductMutation = useMutation({
    mutationFn: (productId: string) => {
      setPendingProductId(productId)
      return CatalogService.merchantDeleteProduct({
        path: { product_id: productId },
      })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["merchant-products"] })
      toast.success("Đã xóa sản phẩm!")
    },
    onError: (err) => {
      const detail =
        err instanceof AxiosError
          ? (err.response?.data as { detail?: string })?.detail
          : undefined
      toast.error(detail || "Không thể xóa sản phẩm đã có đơn hàng")
    },
    onSettled: () => setPendingProductId(null),
  })

  const createVoucherMutation = useMutation({
    mutationFn: (body: VoucherCreate) =>
      VouchersService.merchantCreateStoreVoucher({ body }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["merchant-vouchers"] })
      queryClient.invalidateQueries({ queryKey: ["active-vouchers"] })
      toast.success("Đã phát hành voucher quán!")
    },
    onError: (err) => {
      const detail =
        err instanceof AxiosError
          ? (err.response?.data as { detail?: string })?.detail
          : undefined
      toast.error(detail || "Mã voucher bị trùng hoặc không hợp lệ")
    },
  })

  const toggleVoucherMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      VouchersService.merchantUpdateStoreVoucher({
        path: { voucher_id: id },
        body: { is_active: isActive },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["merchant-vouchers"] })
      queryClient.invalidateQueries({ queryKey: ["active-vouchers"] })
      toast.success("Đã cập nhật trạng thái voucher!")
    },
  })

  return {
    dateFrom,
    setDateFrom,
    dateTo,
    setDateTo,
    modProduct,
    setModProduct,
    pendingSubOrderId,
    pendingProductId,
    storeQuery,
    dashboardQuery,
    subOrdersQuery,
    productsQuery,
    vouchersQuery,
    shippingConfigQuery,
    registerStoreMutation,
    updateStoreProfileMutation,
    toggleKitchenMutation,
    updateOrderStatusMutation,
    dispatch3plMutation,
    simulateWebhookMutation,
    createProductMutation,
    updateProductMutation,
    deleteProductMutation,
    createVoucherMutation,
    toggleVoucherMutation,
  }
}
