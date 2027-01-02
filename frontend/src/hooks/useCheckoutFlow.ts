import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"

import {
  CartsService,
  type CartType,
  OrdersService,
  type PaymentMethod,
  PaymentsService,
  ShippingService,
  type UserAddressPublic,
  VouchersService,
} from "@/client"
import type { ShippingAddressDraft } from "@/components/Checkout/AddressBookSection"
import type { DeliveryDistanceInfo } from "@/components/Checkout/DeliveryDistanceCard"
import type {
  CheckoutVoucherOptionsData,
  VoucherPreviewInfo,
} from "@/components/Checkout/PaymentSummaryCard"
import { useBranch } from "@/contexts/BranchContext"
import { useAddressBook } from "@/hooks/useAddressBook"
import { useDebounce } from "@/hooks/useDebounce"
import { api, getApiErrorDetail, makeIdempotencyKey } from "@/lib/api"
import { formatVnd, VN_PHONE_REGEX } from "@/lib/format"

export interface NearestBranchInfo {
  store_id: string
  store_name: string
  store_address: string
  store_district: string
  distance_km: number
  is_deliverable: boolean
  max_radius_km: number
  estimated_minutes: number
  alternatives: Array<{
    store_id: string
    store_name: string
    store_district: string
    distance_km: number
  }>
}

export function useCheckoutFlow(initialType?: CartType) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { selectedBranch, openPicker, autoSelectBranchById } = useBranch()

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
  const [shippingVoucher, setShippingVoucher] = useState("")
  const [shippingPreview, setShippingPreview] =
    useState<VoucherPreviewInfo | null>(null)
  const idempotencyKeyRef = useRef<string>(makeIdempotencyKey())
  const lastAutoRoutedKeyRef = useRef<string | null>(null)

  const debouncedAddressLine = useDebounce(draft.addressLine.trim(), 450)
  const debouncedDistrict = useDebounce(draft.district.trim(), 350)
  const debouncedCity = useDebounce(draft.city.trim(), 350)

  useEffect(() => {
    if (initialType) {
      setCartType(initialType)
      setPlatformPreview(null)
      setShippingPreview(null)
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

  const {
    addressesQuery,
    createAddressMutation,
    setDefaultAddressMutation,
    deleteAddressMutation,
  } = useAddressBook({
    onCreated: (addr) => {
      applyAddress(addr)
      setShowAddressDialog(false)
    },
    onUpdated: (addr) => applyAddress(addr),
    onDeleted: (addressId) => {
      if (selectedAddressId === addressId) setSelectedAddressId(null)
    },
  })

  useEffect(() => {
    if (addressHydrated || !addressesQuery.data) return
    const first = addressesQuery.data.data[0]
    if (first) applyAddress(first)
    setAddressHydrated(true)
  }, [addressHydrated, addressesQuery.data, applyAddress])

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

  const cartProductIds = useMemo(
    () => items.map((i) => i.product_id).filter(Boolean),
    [items],
  )
  const cartCategories = useMemo(() => {
    const cats = new Set<string>()
    for (const item of items) {
      const cat = (item as { product_category?: string | null })
        .product_category
      if (cat) cats.add(cat)
    }
    return Array.from(cats)
  }, [items])
  const cartProductSubtotals = useMemo(() => {
    const map: Record<string, number> = {}
    for (const item of items) {
      if (item.product_id) {
        map[item.product_id] = (map[item.product_id] ?? 0) + item.line_total
      }
      if (
        item.second_half_product_id &&
        item.second_half_product_id !== item.product_id
      ) {
        map[item.second_half_product_id] =
          (map[item.second_half_product_id] ?? 0) + item.line_total
      }
    }
    return map
  }, [items])
  const hasGeocodableAddress = Boolean(debouncedAddressLine && debouncedDistrict)

  // D2C Auto-routing: resolve nearest open UnoPizza branch for customer delivery address
  const nearestBranchQuery = useQuery({
    queryKey: [
      "nearest-branch",
      debouncedAddressLine,
      debouncedDistrict,
      debouncedCity || "TP.HCM",
    ],
    queryFn: async () => {
      const res = await api.post<NearestBranchInfo>(
        "/shipping/nearest-branch",
        {
          address_line: debouncedAddressLine,
          district: debouncedDistrict,
          city: debouncedCity || "TP.HCM",
        },
      )
      return res.data
    },
    enabled: Boolean(deliveryMode === "DELIVERY" && hasGeocodableAddress),
    retry: false,
  })
  const nearestBranchInfo = nearestBranchQuery.data

  useEffect(() => {
    if (deliveryMode !== "DELIVERY" || !nearestBranchInfo) return
    const addrKey = `${debouncedAddressLine}|${debouncedDistrict}|${debouncedCity || "TP.HCM"}`
    if (lastAutoRoutedKeyRef.current === addrKey) return
    lastAutoRoutedKeyRef.current = addrKey
    if (nearestBranchInfo.store_id !== selectedBranch?.id) {
      setStoreVouchers({})
      setStoreDiscountPreviews({})
      void autoSelectBranchById(nearestBranchInfo.store_id)
    }
  }, [
    deliveryMode,
    nearestBranchInfo,
    debouncedAddressLine,
    debouncedDistrict,
    debouncedCity,
    selectedBranch?.id,
    autoSelectBranchById,
  ])

  const effectiveStoreId =
    selectedBranch?.id ??
    nearestBranchInfo?.store_id ??
    storeEntries[0]?.[0] ??
    null
  const activeStoreId = effectiveStoreId

  const distanceQuery = useQuery({
    queryKey: [
      "delivery-distance",
      activeStoreId,
      debouncedAddressLine,
      debouncedDistrict,
      debouncedCity || "TP.HCM",
    ],
    queryFn: async () => {
      const res = await api.post<DeliveryDistanceInfo>(
        "/shipping/check-distance",
        {
          store_id: activeStoreId,
          address_line: debouncedAddressLine,
          district: debouncedDistrict,
          city: debouncedCity || "TP.HCM",
        },
      )
      return res.data
    },
    enabled: Boolean(
      cartType === "INSTANT" &&
        deliveryMode === "DELIVERY" &&
        activeStoreId &&
        hasGeocodableAddress,
    ),
    retry: false,
  })
  const distanceInfo = cartType === "INSTANT" ? distanceQuery.data : undefined
  const distanceErrorMessage =
    cartType === "INSTANT" && distanceQuery.isError
      ? getApiErrorDetail(distanceQuery.error) ||
        "Không thể kiểm tra khoảng cách cho địa chỉ này"
      : null
  const isOutOfDeliveryRange =
    cartType === "INSTANT" &&
    deliveryMode === "DELIVERY" &&
    (distanceInfo?.is_deliverable === false || distanceQuery.isError)

  const checkoutVoucherOptionsQuery = useQuery({
    queryKey: [
      "checkout-voucher-options",
      estNetAfterStore,
      estShippingAfterStore,
      activeStoreId,
      deliveryMode,
      cartProductIds.join(","),
      cartCategories.join(","),
    ],
    queryFn: async () => {
      const res = await api.post<CheckoutVoucherOptionsData>(
        "/vouchers/checkout-options",
        {
          subtotal: estNetAfterStore,
          shipping_fee: estShippingAfterStore,
          store_id: activeStoreId,
          delivery_mode: deliveryMode,
          product_ids: cartProductIds,
          categories: cartCategories,
          product_subtotals: cartProductSubtotals,
        },
      )
      return res.data
    },
    enabled: items.length > 0,
  })
  const checkoutVoucherOptions = checkoutVoucherOptionsQuery.data

  // Auto-revalidate active voucher previews whenever cart subtotal / shipping / branch / delivery mode changes
  useEffect(() => {
    if (!checkoutVoucherOptions) return
    if (platformVoucher.trim()) {
      const match = checkoutVoucherOptions.discount_vouchers.find(
        (opt) =>
          opt.voucher.code.toUpperCase() === platformVoucher.trim().toUpperCase(),
      )
      if (match) {
        if (match.eligible) {
          setPlatformPreview({
            discountAmount: match.estimated_discount,
            discountType: match.voucher.discount_type,
          })
        } else {
          setPlatformPreview(null)
        }
      }
    }
    if (shippingVoucher.trim()) {
      const match = checkoutVoucherOptions.shipping_vouchers.find(
        (opt) =>
          opt.voucher.code.toUpperCase() === shippingVoucher.trim().toUpperCase(),
      )
      if (match) {
        if (match.eligible) {
          setShippingPreview({
            discountAmount: match.estimated_discount,
            discountType: match.voucher.discount_type,
          })
        } else {
          setShippingPreview(null)
        }
      }
    }
  }, [checkoutVoucherOptions, platformVoucher, shippingVoucher])

  // Support "Sử dụng ngay" handoff from /vouchers via sessionStorage
  useEffect(() => {
    const pendingCode = sessionStorage.getItem("unopizza_apply_voucher_code")
    const pendingSlot = sessionStorage.getItem("unopizza_apply_voucher_slot")
    if (!pendingCode || items.length === 0) return
    sessionStorage.removeItem("unopizza_apply_voucher_code")
    sessionStorage.removeItem("unopizza_apply_voucher_slot")
    if (pendingSlot === "SHIPPING") {
      setShippingVoucher(pendingCode)
    } else {
      setPlatformVoucher(pendingCode)
    }
  }, [items.length])

  const previewStoreMutation = useMutation({
    mutationFn: async ({
      storeId,
      code,
      subtotal,
      shippingFee,
    }: {
      storeId: string
      code: string
      subtotal: number
      shippingFee: number
    }) => {
      const res = await api.post<{
        code: string
        scope: "PLATFORM" | "STORE"
        discount_type: VoucherPreviewInfo["discountType"]
        discount_amount: number
      }>("/vouchers/preview", {
        code: code.trim().toUpperCase(),
        subtotal,
        shipping_fee: shippingFee,
        store_id: storeId,
        delivery_mode: deliveryMode,
        product_ids: cartProductIds,
        categories: cartCategories,
        product_subtotals: cartProductSubtotals,
      })
      return { storeId, data: res.data }
    },
    onSuccess: ({ storeId, data }) => {
      // If customer typed a PLATFORM voucher (e.g. NEWUSER50K, UNOPIZZA30, UNOFREESHIP) into the store voucher box, route it cleanly to the right slot!
      if (data.scope === "PLATFORM") {
        setStoreVouchers((prev) => {
          const next = { ...prev }
          delete next[storeId]
          return next
        })
        if (data.discount_type === "FREESHIP") {
          setShippingVoucher(data.code)
          setShippingPreview({
            discountAmount: data.discount_amount,
            discountType: "FREESHIP",
          })
          toast.success(
            `Áp dụng mã Freeship ${data.code}: giảm ${formatVnd(data.discount_amount)}`,
          )
        } else {
          setPlatformVoucher(data.code)
          setPlatformPreview({
            discountAmount: data.discount_amount,
            discountType: data.discount_type,
          })
          toast.success(
            `Áp dụng mã giảm giá ${data.code}: giảm ${formatVnd(data.discount_amount)}`,
          )
        }
        return
      }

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
    mutationFn: async (overrideCode?: string) => {
      const code = (overrideCode ?? platformVoucher).trim().toUpperCase()
      const res = await api.post<{
        code: string
        discount_type: VoucherPreviewInfo["discountType"]
        discount_amount: number
        shipping_discount_amount?: number
      }>("/vouchers/preview", {
        code,
        shipping_voucher_code: shippingVoucher.trim()
          ? shippingVoucher.trim().toUpperCase()
          : null,
        subtotal: estNetAfterStore,
        shipping_fee: estShippingAfterStore,
        store_id: activeStoreId,
        delivery_mode: deliveryMode,
        product_ids: cartProductIds,
        categories: cartCategories,
        product_subtotals: cartProductSubtotals,
      })
      return res
    },
    onSuccess: (res) => {
      if (res.data.discount_type === "FREESHIP") {
        setShippingVoucher(res.data.code)
        setShippingPreview({
          discountAmount:
            res.data.shipping_discount_amount ?? res.data.discount_amount,
          discountType: "FREESHIP",
        })
        setPlatformVoucher("")
        setPlatformPreview(null)
        toast.success(
          `Áp dụng mã Freeship ${res.data.code}: giảm ${formatVnd(res.data.shipping_discount_amount ?? res.data.discount_amount)}`,
        )
        return
      }
      setPlatformVoucher(res.data.code)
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

  const previewShippingMutation = useMutation({
    mutationFn: async (overrideCode?: string) => {
      const code = (overrideCode ?? shippingVoucher).trim().toUpperCase()
      const res = await api.post<{
        code: string
        discount_type: VoucherPreviewInfo["discountType"]
        discount_amount: number
        shipping_discount_amount?: number
      }>("/vouchers/preview", {
        code: platformVoucher.trim() ? platformVoucher.trim().toUpperCase() : code,
        shipping_voucher_code: platformVoucher.trim() ? code : null,
        subtotal: estNetAfterStore,
        shipping_fee: estShippingAfterStore,
        store_id: activeStoreId,
        delivery_mode: deliveryMode,
        product_ids: cartProductIds,
        categories: cartCategories,
        product_subtotals: cartProductSubtotals,
      })
      return { res, requestedCode: code }
    },
    onSuccess: ({ res, requestedCode }) => {
      const shipDisc =
        res.data.discount_type === "FREESHIP"
          ? res.data.discount_amount
          : (res.data.shipping_discount_amount ?? 0)
      setShippingVoucher(requestedCode)
      setShippingPreview({
        discountAmount: shipDisc,
        discountType: "FREESHIP",
      })
      toast.success(
        `Áp dụng mã vận chuyển ${requestedCode}: giảm ${formatVnd(shipDisc)}`,
      )
    },
    onError: (err) => {
      setShippingPreview(null)
      toast.error(getApiErrorDetail(err) || "Mã Freeship không hợp lệ")
    },
  })

  const applyBestVoucherCombo = useCallback(() => {
    const best = checkoutVoucherOptions?.best_combo
    if (!best || best.total_savings <= 0) {
      toast.info("Hiện chưa có tổ hợp voucher phù hợp cho đơn hàng này.")
      return
    }
    if (best.discount_voucher_code) {
      const opt = checkoutVoucherOptions.discount_vouchers.find(
        (d) => d.voucher.code === best.discount_voucher_code,
      )
      if (opt?.voucher.scope === "STORE" && activeStoreId) {
        setStoreVouchers({ [activeStoreId]: best.discount_voucher_code })
        setStoreDiscountPreviews({
          [activeStoreId]: {
            discountAmount: best.discount_amount,
            discountType: opt.voucher.discount_type ?? "FIXED",
          },
        })
        setPlatformVoucher("")
        setPlatformPreview(null)
      } else {
        setPlatformVoucher(best.discount_voucher_code)
        setPlatformPreview({
          discountAmount: best.discount_amount,
          discountType: opt?.voucher.discount_type ?? "FIXED",
        })
      }
    } else {
      setPlatformVoucher("")
      setPlatformPreview(null)
    }

    if (best.shipping_voucher_code) {
      setShippingVoucher(best.shipping_voucher_code)
      setShippingPreview({
        discountAmount: best.shipping_discount_amount,
        discountType: "FREESHIP",
      })
    } else {
      setShippingVoucher("")
      setShippingPreview(null)
    }
    toast.success(
      `Đã áp dụng tổ hợp tiết kiệm nhất: giảm ${formatVnd(best.total_savings)}!`,
    )
  }, [checkoutVoucherOptions, activeStoreId])

  const addressValidationError = useMemo(() => {
    if (!draft.recipientName.trim()) return "Vui lòng nhập tên người nhận"
    if (!VN_PHONE_REGEX.test(draft.phone.replace(/\s+/g, ""))) {
      return "Vui lòng nhập số điện thoại Việt Nam hợp lệ (vd: 0909123456)"
    }
    if (
      deliveryMode === "DELIVERY" &&
      (!draft.addressLine.trim() || !draft.district.trim())
    ) {
      return "Vui lòng điền đầy đủ địa chỉ và quận/huyện giao hàng"
    }
    return null
  }, [draft, deliveryMode])

  const checkoutMutation = useMutation({
    mutationFn: async () => {
      const targetStoreId = effectiveStoreId
      if (!targetStoreId) {
        openPicker(
          "Vui lòng chọn chi nhánh UnoPizza phục vụ trước khi đặt hàng và thanh toán.",
        )
        throw new Error("Vui lòng chọn chi nhánh UnoPizza trước khi thanh toán.")
      }
      const cleanedStoreVouchers: Record<string, string> = {}
      for (const [sid, code] of Object.entries(storeVouchers)) {
        if (code.trim() && sid === targetStoreId) {
          cleanedStoreVouchers[sid] = code.trim().toUpperCase()
        }
      }
      // If a STORE-scoped voucher ended up in platformVoucher (e.g. from /vouchers handoff or picker), route it to store_voucher_codes
      let finalPlatformVoucherCode: string | null = platformVoucher.trim()
        ? platformVoucher.trim().toUpperCase()
        : null
      if (finalPlatformVoucherCode) {
        const matchedOpt =
          checkoutVoucherOptions?.discount_vouchers.find(
            (d) => d.voucher.code.toUpperCase() === finalPlatformVoucherCode,
          )?.voucher ??
          allActiveVouchers.find(
            (v) => v.code.toUpperCase() === finalPlatformVoucherCode,
          )
        if (matchedOpt?.scope === "STORE") {
          cleanedStoreVouchers[targetStoreId] = finalPlatformVoucherCode
          finalPlatformVoucherCode = null
        }
      }

      const { data: order } = await OrdersService.checkoutCart({
        headers: { "Idempotency-Key": idempotencyKeyRef.current },
        body: {
          fulfillment_type: cartType,
          store_id: targetStoreId,
          payment_method: paymentMethod,
          delivery_mode: deliveryMode,
          pii_consent_accepted: true,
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
          platform_voucher_code: finalPlatformVoucherCode,
          shipping_voucher_code: shippingVoucher.trim()
            ? shippingVoucher.trim().toUpperCase()
            : null,
        } as never,
      })

      idempotencyKeyRef.current = makeIdempotencyKey()

      if (paymentMethod === "MOCK") {
        try {
          await PaymentsService.mockCompletePayment({
            body: { order_id: order.id, success: true },
          })
          return {
            order,
            redirectUrl: null as string | null,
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
      setPlatformVoucher("")
      setPlatformPreview(null)
      setShippingVoucher("")
      setShippingPreview(null)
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
    clearDiscountVoucher: () => {
      setPlatformVoucher("")
      setPlatformPreview(null)
    },
    platformPreview,
    shippingVoucher,
    updateShippingVoucher: (code: string) => {
      setShippingVoucher(code)
      setShippingPreview(null)
    },
    clearShippingVoucher: () => {
      setShippingVoucher("")
      setShippingPreview(null)
    },
    shippingPreview,
    checkoutVoucherOptions,
    applyBestVoucherCombo,
    previewStoreMutation,
    previewPlatformMutation,
    previewShippingMutation,
    addressValidationError,
    hasGeocodableAddress,
    effectiveStoreId,
    nearestBranchInfo,
    isFindingNearestBranch: nearestBranchQuery.isFetching,
    distanceInfo,
    isCheckingDistance: distanceQuery.isFetching,
    distanceErrorMessage,
    isOutOfDeliveryRange,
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
