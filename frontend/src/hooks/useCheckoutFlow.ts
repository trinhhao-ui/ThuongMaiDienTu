import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { AxiosError } from "axios"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"

import {
  AddressesService,
  CartsService,
  type CartType,
  OrdersService,
  type PaymentMethod,
  PaymentsService,
  ShippingService,
  type UserAddressPublic,
  VouchersService,
} from "@/client"
import { VN_PHONE_REGEX } from "@/components/Checkout/AddAddressDialog"
import type { ShippingAddressDraft } from "@/components/Checkout/AddressBookSection"
import type { VoucherPreviewInfo } from "@/components/Checkout/PaymentSummaryCard"
import { useDebounce } from "@/hooks/useDebounce"
import { formatVnd } from "@/lib/format"

const makeIdempotencyKey = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random()}`

const getApiErrorDetail = (err: unknown): string | undefined =>
  err instanceof AxiosError
    ? (err.response?.data as { detail?: string })?.detail
    : undefined

export function useCheckoutFlow(initialType?: CartType) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const [cartType, setCartType] = useState<CartType>(initialType ?? "INSTANT")
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("VNPAY")
  const [deliveryMode, setDeliveryMode] = useState<"DELIVERY" | "PICKUP">("DELIVERY")
  const [scheduleType, setScheduleType] = useState<"ASAP" | "SCHEDULED">("ASAP")
  const [scheduledAt, setScheduledAt] = useState("")
  const [customerNote, setCustomerNote] = useState("")
  const [paymentInitialized, setPaymentInitialized] = useState(false)
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(
    null,
  )
  const [draft, setDraft] = useState<ShippingAddressDraft>({
    recipientName: "",
    phone: "",
    addressLine: "",
    district: "",
    wardCode: "",
    city: "TP.HCM",
  })
  const [addressHydrated, setAddressHydrated] = useState(false)
  const [showAddressDialog, setShowAddressDialog] = useState(false)
  const [storeVouchers, setStoreVouchers] = useState<Record<string, string>>({})
  const [storeDiscountPreviews, setStoreDiscountPreviews] = useState<
    Record<string, VoucherPreviewInfo>
  >({})
  const [platformVoucher, setPlatformVoucher] = useState("")
  const [platformPreview, setPlatformPreview] =
    useState<VoucherPreviewInfo | null>(null)
  const idempotencyKeyRef = useRef<string>(makeIdempotencyKey())

  const debouncedDistrict = useDebounce(draft.district.trim(), 350)
  const debouncedCity = useDebounce(draft.city.trim(), 350)

  useEffect(() => {
    if (initialType) {
      setCartType(initialType)
      setPlatformPreview(null)
      setStoreVouchers({})
      setStoreDiscountPreviews({})
    }
  }, [initialType])

  const paymentConfigQuery = useQuery({
    queryKey: ["payment-config"],
    queryFn: async () => (await PaymentsService.getPaymentConfig()).data,
  })
  const enableMockPayment =
    paymentConfigQuery.data?.enable_mock_payment ?? false

  useEffect(() => {
    if (paymentInitialized || !paymentConfigQuery.data) return
    setPaymentMethod(
      paymentConfigQuery.data.enable_mock_payment ? "MOCK" : "VNPAY",
    )
    setPaymentInitialized(true)
  }, [paymentInitialized, paymentConfigQuery.data])

  const addressesQuery = useQuery({
    queryKey: ["my-addresses"],
    queryFn: async () => (await AddressesService.listMyAddresses()).data,
  })

  const applyAddress = useCallback((addr: UserAddressPublic) => {
    setSelectedAddressId(addr.id)
    setDraft({
      recipientName: addr.recipient_name,
      phone: addr.phone,
      addressLine: addr.address_line,
      district: addr.district,
      wardCode: addr.ward_code ?? "",
      city: addr.city ?? "TP.HCM",
    })
  }, [])

  useEffect(() => {
    if (addressHydrated || !addressesQuery.data) return
    const first = addressesQuery.data.data[0]
    if (first) applyAddress(first)
    setAddressHydrated(true)
  }, [addressHydrated, addressesQuery.data, applyAddress])

  const createAddressMutation = useMutation({
    mutationFn: (body: {
      recipient_name: string
      phone: string
      address_line: string
      district: string
      city: string
      is_default: boolean
    }) => AddressesService.createMyAddress({ body }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["my-addresses"] })
      applyAddress(res.data)
      setShowAddressDialog(false)
      toast.success("Đã lưu địa chỉ giao hàng mới!")
    },
    onError: () => toast.error("Không thể thêm địa chỉ mới"),
  })

  const setDefaultAddressMutation = useMutation({
    mutationFn: (addressId: string) =>
      AddressesService.updateMyAddress({
        path: { address_id: addressId },
        body: { is_default: true },
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["my-addresses"] })
      applyAddress(res.data)
      toast.success("Đã đặt làm địa chỉ mặc định!")
    },
  })

  const deleteAddressMutation = useMutation({
    mutationFn: (addressId: string) =>
      AddressesService.deleteMyAddress({ path: { address_id: addressId } }),
    onSuccess: (_, addressId) => {
      queryClient.invalidateQueries({ queryKey: ["my-addresses"] })
      if (selectedAddressId === addressId) setSelectedAddressId(null)
      toast.success("Đã xóa địa chỉ khỏi sổ địa chỉ!")
    },
  })

  const cartQuery = useQuery({
    queryKey: ["cart", cartType],
    queryFn: async () =>
      (await CartsService.getMyCart({ path: { cart_type: cartType } })).data,
  })

  const vouchersQuery = useQuery({
    queryKey: ["active-vouchers"],
    queryFn: async () => (await VouchersService.listActiveVouchers()).data,
  })

  const allActiveVouchers = vouchersQuery.data?.data ?? []
  const platformVouchersList = allActiveVouchers.filter(
    (v) => v.scope === "PLATFORM",
  )

  const cart = cartQuery.data
  const items = cart?.items ?? []
  const hasUnavailableItem = items.some((i) => i.is_available === false)

  const storeEntries = useMemo(() => {
    const grouped: Record<
      string,
      {
        storeName: string
        items: typeof items
        subtotal: number
        weightGrams: number
      }
    > = {}
    for (const item of items) {
      if (!grouped[item.store_id]) {
        grouped[item.store_id] = {
          storeName: item.store_name,
          items: [],
          subtotal: 0,
          weightGrams: 0,
        }
      }
      grouped[item.store_id].items.push(item)
      grouped[item.store_id].subtotal += item.line_total
      grouped[item.store_id].weightGrams +=
        (item.weight_grams ?? 500) * item.quantity
    }
    return Object.entries(grouped)
  }, [items])

  const quoteQueries = useQueries({
    queries: storeEntries.map(([storeId, grp]) => ({
      queryKey: [
        "shipping-quote",
        storeId,
        cartType,
        debouncedDistrict || "Quận 1",
        debouncedCity || "TP.HCM",
        Math.max(100, grp.weightGrams),
      ],
      queryFn: async () =>
        (
          await ShippingService.getShippingQuote({
            body: {
              store_id: storeId,
              to_district: debouncedDistrict || "Quận 1",
              to_city: debouncedCity || "TP.HCM",
              fulfillment_type: cartType,
              weight_grams: Math.max(100, grp.weightGrams),
            },
          })
        ).data,
      enabled: Boolean(debouncedDistrict),
    })),
  })

  const quotesByStore: Record<string, (typeof quoteQueries)[number]["data"]> =
    {}
  storeEntries.forEach(([storeId], idx) => {
    quotesByStore[storeId] = quoteQueries[idx]?.data
  })

  const estShipping =
    deliveryMode === "PICKUP"
      ? 0
      : storeEntries.reduce(
          (sum, [storeId]) =>
            sum + (quotesByStore[storeId]?.shipping_fee ?? 25_000),
          0,
        )
  const storeItemDiscount = Object.values(storeDiscountPreviews).reduce(
    (s, i) => s + (i.discountType === "FREESHIP" ? 0 : i.discountAmount),
    0,
  )
  const storeShippingDiscount = Object.values(storeDiscountPreviews).reduce(
    (s, i) => s + (i.discountType === "FREESHIP" ? i.discountAmount : 0),
    0,
  )
  const estNetAfterStore = Math.max(
    0,
    (cart?.subtotal ?? 0) - storeItemDiscount,
  )
  const estShippingAfterStore = Math.max(0, estShipping - storeShippingDiscount)

  const previewStoreMutation = useMutation({
    mutationFn: ({
      storeId,
      code,
      subtotal,
      shippingFee,
    }: {
      storeId: string
      code: string
      subtotal: number
      shippingFee: number
    }) =>
      VouchersService.previewVoucher({
        body: {
          code: code.trim(),
          subtotal,
          shipping_fee: shippingFee,
          store_id: storeId,
        },
      }).then((res) => ({ storeId, data: res.data })),
    onSuccess: ({ storeId, data }) => {
      setStoreDiscountPreviews((prev) => ({
        ...prev,
        [storeId]: {
          discountAmount: data.discount_amount,
          discountType: data.discount_type,
        },
      }))
      setPlatformPreview(null)
      toast.success(
        `Mã quán ${data.code}: giảm ${formatVnd(data.discount_amount)}`,
      )
    },
    onError: (err, vars) => {
      setStoreDiscountPreviews((prev) => {
        const next = { ...prev }
        delete next[vars.storeId]
        return next
      })
      setPlatformPreview(null)
      toast.error(getApiErrorDetail(err) || "Mã giảm giá của quán không hợp lệ")
    },
  })

  const previewPlatformMutation = useMutation({
    mutationFn: (overrideCode?: string) =>
      VouchersService.previewVoucher({
        body: {
          code: (overrideCode ?? platformVoucher).trim(),
          subtotal: estNetAfterStore,
          shipping_fee: estShippingAfterStore,
        },
      }),
    onSuccess: (res) => {
      setPlatformPreview({
        discountAmount: res.data.discount_amount,
        discountType: res.data.discount_type,
      })
      toast.success(
        `Áp dụng mã ${res.data.code}: giảm ${formatVnd(res.data.discount_amount)}`,
      )
    },
    onError: (err) => {
      setPlatformPreview(null)
      toast.error(getApiErrorDetail(err) || "Mã giảm giá không hợp lệ")
    },
  })

  const addressValidationError = useMemo(() => {
    if (!draft.recipientName.trim()) return "Vui lòng nhập tên người nhận"
    if (!VN_PHONE_REGEX.test(draft.phone.replace(/\s+/g, ""))) {
      return "Vui lòng nhập số điện thoại Việt Nam hợp lệ (vd: 0909123456)"
    }
    if (!draft.addressLine.trim() || !draft.district.trim()) {
      return "Vui lòng điền đầy đủ địa chỉ và quận/huyện giao hàng"
    }
    return null
  }, [draft])

  const checkoutMutation = useMutation({
    mutationFn: async () => {
      const cleanedStoreVouchers: Record<string, string> = {}
      for (const [sid, code] of Object.entries(storeVouchers)) {
        if (code.trim()) cleanedStoreVouchers[sid] = code.trim().toUpperCase()
      }

      const { data: order } = await OrdersService.checkoutCart({
        headers: { "Idempotency-Key": idempotencyKeyRef.current },
        body: {
          fulfillment_type: cartType,
          payment_method: paymentMethod,
          delivery_mode: deliveryMode,
          scheduled_at:
            scheduleType === "SCHEDULED" && scheduledAt
              ? new Date(scheduledAt).toISOString()
              : null,
          customer_note: customerNote.trim() || null,
          address_id: selectedAddressId ?? null,
          shipping_address: selectedAddressId
            ? null
            : {
                recipient_name: draft.recipientName.trim(),
                phone: draft.phone.replace(/\s+/g, ""),
                address_line: draft.addressLine.trim(),
                district: draft.district.trim(),
                city: draft.city.trim() || "TP.HCM",
                ...(draft.wardCode?.trim()
                  ? { ward_code: draft.wardCode.trim() }
                  : {}),
              },
          store_voucher_codes: cleanedStoreVouchers,
          platform_voucher_code: platformVoucher.trim()
            ? platformVoucher.trim().toUpperCase()
            : null,
        },
      })

      idempotencyKeyRef.current = makeIdempotencyKey()

      if (paymentMethod === "MOCK") {
        await PaymentsService.mockCompletePayment({
          body: { order_id: order.id, success: true },
        })
        return {
          order,
          redirectUrl: null as string | null,
          paymentStepFailed: false,
        }
      }
      if (paymentMethod === "VNPAY") {
        try {
          const { data: vnp } = await PaymentsService.createVnpayPaymentUrl({
            body: { order_id: order.id },
          })
          return {
            order,
            redirectUrl: vnp.payment_url,
            paymentStepFailed: false,
          }
        } catch {
          return {
            order,
            redirectUrl: null as string | null,
            paymentStepFailed: true,
          }
        }
      }
      return {
        order,
        redirectUrl: null as string | null,
        paymentStepFailed: false,
      }
    },
    onSuccess: ({ order, redirectUrl, paymentStepFailed }) => {
      queryClient.invalidateQueries({ queryKey: ["cart"] })
      queryClient.invalidateQueries({ queryKey: ["my-orders"] })
      if (redirectUrl) {
        toast.success("Đang chuyển hướng sang cổng VNPay Sandbox...")
        window.location.href = redirectUrl
        return
      }
      if (paymentStepFailed) {
        toast.warning(
          "Đơn hàng đã tạo nhưng chưa mở được cổng VNPay. Bạn có thể bấm 'Thanh toán lại VNPay' trong Đơn hàng của tôi.",
        )
        navigate({ to: "/orders" })
        return
      }
      toast.success(
        `Đặt hàng thành công (${order.sub_orders?.length ?? 1} đơn con)!`,
      )
      navigate({ to: "/orders" })
    },
    onError: (err) => {
      toast.error(
        getApiErrorDetail(err) ||
          "Đặt hàng thất bại. Vui lòng kiểm tra lại giỏ hàng.",
      )
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["cart"] })
      queryClient.invalidateQueries({ queryKey: ["my-orders"] })
    },
  })

  return {
    cartType,
    setCartType: (next: CartType) => {
      setCartType(next)
      setPlatformPreview(null)
      setStoreVouchers({})
      setStoreDiscountPreviews({})
    },
    paymentMethod,
    setPaymentMethod,
    enableMockPayment,
    selectedAddressId,
    draft,
    updateDraft: (patch: Partial<ShippingAddressDraft>) => {
      setSelectedAddressId(null)
      setDraft((prev) => ({ ...prev, ...patch }))
    },
    applyAddress,
    showAddressDialog,
    setShowAddressDialog,
    addressesQuery,
    createAddressMutation,
    setDefaultAddressMutation,
    deleteAddressMutation,
    cartQuery,
    cart,
    items,
    hasUnavailableItem,
    storeEntries,
    quotesByStore,
    estShipping,
    storeItemDiscount,
    storeShippingDiscount,
    allActiveVouchers,
    platformVouchersList,
    storeVouchers,
    updateStoreVoucher: (storeId: string, code: string) => {
      setStoreVouchers((prev) => ({ ...prev, [storeId]: code }))
      setStoreDiscountPreviews((prev) => {
        const next = { ...prev }
        delete next[storeId]
        return next
      })
      setPlatformPreview(null)
    },
    platformVoucher,
    updatePlatformVoucher: (code: string) => {
      setPlatformVoucher(code)
      setPlatformPreview(null)
    },
    platformPreview,
    previewStoreMutation,
    previewPlatformMutation,
    addressValidationError,
    checkoutMutation,
    deliveryMode,
    setDeliveryMode,
    scheduleType,
    setScheduleType,
    scheduledAt,
    setScheduledAt,
    customerNote,
    setCustomerNote,
  }
}
