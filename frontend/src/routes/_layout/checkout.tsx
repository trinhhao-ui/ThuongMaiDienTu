import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { AxiosError } from "axios"
import {
  AlertTriangle,
  CreditCard,
  Flame,
  MapPin,
  Package,
  Plus,
  ShieldCheck,
  Star,
  TicketPercent,
  Trash2,
  Truck,
} from "lucide-react"
import { useEffect, useState } from "react"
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
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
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
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { CARRIER_LABELS, formatEta, formatVnd } from "@/lib/format"

export const Route = createFileRoute("/_layout/checkout")({
  validateSearch: (search: Record<string, unknown>): { type?: CartType } => ({
    type:
      search.type === "INSTANT" || search.type === "STANDARD"
        ? search.type
        : undefined,
  }),
  component: CheckoutPage,
  head: () => ({
    meta: [{ title: "Thanh toán - Unopizza" }],
  }),
})

function CheckoutPage() {
  const { type } = Route.useSearch()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const [cartType, setCartType] = useState<CartType>(type ?? "INSTANT")
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("MOCK")
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(
    null,
  )
  const [recipientName, setRecipientName] = useState("Nguyễn Minh Anh")
  const [phone, setPhone] = useState("0908889999")
  const [addressLine, setAddressLine] = useState("120 Nguyễn Huệ")
  const [district, setDistrict] = useState("Quận 1")
  const [city, setCity] = useState("TP.HCM")

  // Address Book Modal state
  const [showAddressDialog, setShowAddressDialog] = useState(false)
  const [newRecipient, setNewRecipient] = useState("")
  const [newPhone, setNewPhone] = useState("")
  const [newLine, setNewLine] = useState("")
  const [newDistrict, setNewDistrict] = useState("Quận 3")
  const [newCity, setNewCity] = useState("TP.HCM")
  const [newIsDefault, setNewIsDefault] = useState(false)

  const [storeVouchers, setStoreVouchers] = useState<Record<string, string>>({})
  const [storeDiscountPreviews, setStoreDiscountPreviews] = useState<
    Record<string, number>
  >({})
  const [platformVoucher, setPlatformVoucher] = useState("")
  const [previewPlatformDiscount, setPreviewPlatformDiscount] = useState<
    number | null
  >(null)
  const [addressHydrated, setAddressHydrated] = useState(false)

  // Sync tab when navigating to /checkout?type=... while already mounted
  useEffect(() => {
    if (type) {
      setCartType(type)
      setPreviewPlatformDiscount(null)
      setStoreVouchers({})
      setStoreDiscountPreviews({})
    }
  }, [type])

  const addressesQuery = useQuery({
    queryKey: ["my-addresses"],
    queryFn: async () => (await AddressesService.listMyAddresses()).data,
  })

  const applyAddress = (addr: UserAddressPublic) => {
    setSelectedAddressId(addr.id)
    setRecipientName(addr.recipient_name)
    setPhone(addr.phone)
    setAddressLine(addr.address_line)
    setDistrict(addr.district)
    setCity(addr.city ?? "TP.HCM")
  }

  useEffect(() => {
    if (addressHydrated || !addressesQuery.data) return
    const first = addressesQuery.data.data[0]
    if (first) {
      setSelectedAddressId(first.id)
      setRecipientName(first.recipient_name)
      setPhone(first.phone)
      setAddressLine(first.address_line)
      setDistrict(first.district)
      setCity(first.city ?? "TP.HCM")
    }
    setAddressHydrated(true)
  }, [addressHydrated, addressesQuery.data])

  const createAddressMutation = useMutation({
    mutationFn: () =>
      AddressesService.createMyAddress({
        body: {
          recipient_name: newRecipient.trim(),
          phone: newPhone.trim(),
          address_line: newLine.trim(),
          district: newDistrict.trim(),
          city: newCity.trim() || "TP.HCM",
          is_default: newIsDefault,
        },
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["my-addresses"] })
      applyAddress(res.data)
      setShowAddressDialog(false)
      setNewRecipient("")
      setNewPhone("")
      setNewLine("")
      setNewIsDefault(false)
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
      AddressesService.deleteMyAddress({
        path: { address_id: addressId },
      }),
    onSuccess: (_, addressId) => {
      queryClient.invalidateQueries({ queryKey: ["my-addresses"] })
      if (selectedAddressId === addressId) {
        setSelectedAddressId(null)
      }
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

  // Group items by store (including total parcel weight per store)
  const groupedByStore = items.reduce<
    Record<
      string,
      {
        storeName: string
        items: typeof items
        subtotal: number
        weightGrams: number
      }
    >
  >((acc, item) => {
    if (!acc[item.store_id]) {
      acc[item.store_id] = {
        storeName: item.store_name,
        items: [],
        subtotal: 0,
        weightGrams: 0,
      }
    }
    acc[item.store_id].items.push(item)
    acc[item.store_id].subtotal += item.line_total
    acc[item.store_id].weightGrams += (item.weight_grams ?? 500) * item.quantity
    return acc
  }, {})

  const storeEntries = Object.entries(groupedByStore)

  // Dynamic 3PL shipping quotes per store sub-order
  const quoteQueries = useQueries({
    queries: storeEntries.map(([storeId, grp]) => ({
      queryKey: [
        "shipping-quote",
        storeId,
        cartType,
        district.trim() || "Quận 1",
        Math.max(100, grp.weightGrams),
      ],
      queryFn: async () =>
        (
          await ShippingService.getShippingQuote({
            body: {
              store_id: storeId,
              to_district: district.trim() || "Quận 1",
              fulfillment_type: cartType,
              weight_grams: Math.max(100, grp.weightGrams),
            },
          })
        ).data,
      enabled: Boolean(district.trim()),
    })),
  })

  const quotesByStore: Record<string, (typeof quoteQueries)[number]["data"]> =
    {}
  storeEntries.forEach(([storeId], idx) => {
    quotesByStore[storeId] = quoteQueries[idx]?.data
  })

  const estShipping = storeEntries.reduce((sum, [storeId]) => {
    return sum + (quotesByStore[storeId]?.shipping_fee ?? 25_000)
  }, 0)

  const totalEstStoreDiscount = Object.values(storeDiscountPreviews).reduce(
    (sum, d) => sum + d,
    0,
  )
  const estNetAfterStore = Math.max(
    0,
    (cart?.subtotal ?? 0) - totalEstStoreDiscount,
  )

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
        [storeId]: data.discount_amount,
      }))
      setPreviewPlatformDiscount(null)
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
      setPreviewPlatformDiscount(null)
      const detail =
        err instanceof AxiosError
          ? (err.response?.data as { detail?: string })?.detail
          : undefined
      toast.error(detail || "Mã giảm giá của quán không hợp lệ")
    },
  })

  const previewPlatformMutation = useMutation({
    mutationFn: () =>
      VouchersService.previewVoucher({
        body: {
          code: platformVoucher.trim(),
          subtotal: estNetAfterStore,
          shipping_fee: estShipping,
        },
      }),
    onSuccess: (res) => {
      setPreviewPlatformDiscount(res.data.discount_amount)
      toast.success(
        `Áp dụng mã ${res.data.code}: giảm ${formatVnd(res.data.discount_amount)}`,
      )
    },
    onError: (err) => {
      setPreviewPlatformDiscount(null)
      const detail =
        err instanceof AxiosError
          ? (err.response?.data as { detail?: string })?.detail
          : undefined
      toast.error(detail || "Mã giảm giá không hợp lệ")
    },
  })

  const checkoutMutation = useMutation({
    mutationFn: async () => {
      const cleanedStoreVouchers: Record<string, string> = {}
      for (const [sid, code] of Object.entries(storeVouchers)) {
        if (code.trim()) cleanedStoreVouchers[sid] = code.trim().toUpperCase()
      }

      const { data: order } = await OrdersService.checkoutCart({
        body: {
          fulfillment_type: cartType,
          payment_method: paymentMethod,
          shipping_address: {
            recipient_name: recipientName,
            phone,
            address_line: addressLine,
            district,
            city,
          },
          store_voucher_codes: cleanedStoreVouchers,
          platform_voucher_code: platformVoucher.trim()
            ? platformVoucher.trim().toUpperCase()
            : null,
        },
      })

      if (paymentMethod === "MOCK") {
        await PaymentsService.mockCompletePayment({
          body: { order_id: order.id, success: true },
        })
        return { order, redirectUrl: null as string | null }
      }

      if (paymentMethod === "VNPAY") {
        const { data: vnp } = await PaymentsService.createVnpayPaymentUrl({
          body: { order_id: order.id },
        })
        return { order, redirectUrl: vnp.payment_url }
      }

      return { order, redirectUrl: null as string | null }
    },
    onSuccess: ({ order, redirectUrl }) => {
      queryClient.invalidateQueries({ queryKey: ["cart"] })
      queryClient.invalidateQueries({ queryKey: ["my-orders"] })
      if (redirectUrl) {
        toast.success("Đang chuyển hướng sang cổng VNPay Sandbox...")
        window.location.href = redirectUrl
        return
      }
      toast.success(
        `Đặt hàng thành công (${order.sub_orders?.length ?? 1} đơn con)!`,
      )
      navigate({ to: "/orders" })
    },
    onError: (err) => {
      const detail =
        err instanceof AxiosError
          ? (err.response?.data as { detail?: string })?.detail
          : undefined
      toast.error(detail || "Checkout thất bại. Vui lòng kiểm tra giỏ hàng.")
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["cart"] })
      queryClient.invalidateQueries({ queryKey: ["my-orders"] })
    },
  })

  const savedAddresses = addressesQuery.data?.data ?? []

  return (
    <div className="flex w-full min-w-0 flex-col gap-6">
      <Alert className="border-amber-400 bg-amber-50 text-amber-950 dark:bg-amber-950/30 dark:text-amber-100">
        <AlertTriangle className="size-4 text-amber-600" />
        <AlertTitle>Thông báo Sandbox học thuật</AlertTitle>
        <AlertDescription>
          Môi trường học thuật &amp; Thanh toán/Vận chuyển 3PL Sandbox — Không
          phát sinh giao dịch thật.
        </AlertDescription>
      </Alert>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Thanh toán đơn hàng
          </h1>
          <p className="text-sm text-muted-foreground">
            Chọn luồng Giao Ngay (AhaMove) hoặc Nguyên Liệu &amp; DIY (GHN, tự
            tách đa gian hàng)
          </p>
        </div>
        <Tabs
          value={cartType}
          onValueChange={(v) => {
            setCartType(v as CartType)
            setPreviewPlatformDiscount(null)
            setStoreVouchers({})
            setStoreDiscountPreviews({})
          }}
        >
          <TabsList>
            <TabsTrigger value="INSTANT" className="gap-1.5">
              <Flame className="size-4 text-orange-500" />
              Giao Ngay (INSTANT)
            </TabsTrigger>
            <TabsTrigger value="STANDARD" className="gap-1.5">
              <Package className="size-4 text-blue-500" />
              Nguyên Liệu &amp; DIY (STANDARD)
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {/* Customer Address Book Card (always visible so users can manage addresses anytime) */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-lg">
                <MapPin className="size-5 text-orange-600" />
                Sổ địa chỉ giao hàng
              </CardTitle>
              <CardDescription>
                Chọn nhanh địa chỉ đã lưu hoặc thêm mới — phí ship 3PL sẽ tự
                động tính lại theo quận
              </CardDescription>
            </div>
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5"
              onClick={() => setShowAddressDialog(true)}
            >
              <Plus className="size-4" />
              Thêm địa chỉ mới
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {savedAddresses.length > 0 && (
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {savedAddresses.map((addr) => {
                const isSelected = selectedAddressId === addr.id
                return (
                  <div
                    key={addr.id}
                    className={`flex flex-col justify-between rounded-lg border p-3 text-xs transition ${
                      isSelected
                        ? "border-orange-500 bg-orange-50/50 dark:bg-orange-950/20"
                        : "hover:border-muted-foreground/40"
                    }`}
                  >
                    <button
                      type="button"
                      className="text-left"
                      onClick={() => applyAddress(addr)}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-semibold text-sm">
                          {addr.recipient_name}
                        </span>
                        {addr.is_default && (
                          <Badge className="bg-emerald-600 text-[10px] text-white">
                            Mặc định
                          </Badge>
                        )}
                      </div>
                      <p className="mt-0.5 text-muted-foreground">
                        {addr.phone}
                      </p>
                      <p className="mt-1 text-foreground">
                        {addr.address_line}, {addr.district}, {addr.city}
                      </p>
                    </button>
                    <div className="mt-2 flex items-center justify-end gap-1 border-t pt-2">
                      {!addr.is_default && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-6 gap-1 px-2 text-[11px]"
                          disabled={setDefaultAddressMutation.isPending}
                          onClick={() =>
                            setDefaultAddressMutation.mutate(addr.id)
                          }
                        >
                          <Star className="size-3" />
                          Đặt mặc định
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-6 gap-1 px-2 text-[11px] text-destructive"
                        disabled={deleteAddressMutation.isPending}
                        onClick={() => deleteAddressMutation.mutate(addr.id)}
                      >
                        <Trash2 className="size-3" />
                        Xóa
                      </Button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          <div className="grid gap-3 border-t pt-4 sm:grid-cols-2">
            <div>
              <Label>Người nhận</Label>
              <Input
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
              />
            </div>
            <div>
              <Label>Số điện thoại</Label>
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
            <div className="sm:col-span-2">
              <Label>Địa chỉ cụ thể</Label>
              <Input
                value={addressLine}
                onChange={(e) => setAddressLine(e.target.value)}
              />
            </div>
            <div>
              <Label>Quận / Huyện</Label>
              <Input
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
              />
            </div>
            <div>
              <Label>Tỉnh / Thành phố</Label>
              <Input value={city} onChange={(e) => setCity(e.target.value)} />
            </div>
          </div>
        </CardContent>
      </Card>

      {items.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            Giỏ {cartType === "INSTANT" ? "Giao Ngay" : "Nguyên Liệu & DIY"}{" "}
            đang trống. Hãy thêm sản phẩm trước khi thanh toán.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          {/* Left: Store Sub-Orders with Dynamic 3PL Quotes */}
          <div className="space-y-6 lg:col-span-2">
            {storeEntries.map(([storeId, grp]) => {
              const quote = quotesByStore[storeId]
              const storeShipFee = quote?.shipping_fee ?? 25_000
              return (
                <Card key={storeId}>
                  <CardHeader className="pb-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <CardTitle className="text-base">
                        {grp.storeName}
                      </CardTitle>
                      <Badge
                        variant="outline"
                        className={
                          cartType === "INSTANT"
                            ? "gap-1 border-orange-400 text-orange-700 dark:text-orange-300"
                            : "gap-1 border-blue-400 text-blue-700 dark:text-blue-300"
                        }
                      >
                        <Truck className="size-3.5" />
                        {quote
                          ? `${CARRIER_LABELS[quote.carrier] ?? quote.carrier} · ${formatVnd(quote.shipping_fee)} · ${formatEta(quote.eta_minutes)}`
                          : `Tách thành 1 sub-order riêng · Ship ${formatVnd(storeShipFee)}`}
                      </Badge>
                    </div>
                    {quote && (
                      <CardDescription className="text-xs">
                        {quote.breakdown}
                      </CardDescription>
                    )}
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {grp.items.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between border-b pb-2 text-sm last:border-b-0"
                      >
                        <div>
                          <p className="font-medium">
                            {item.quantity}x {item.product_name}
                            {item.second_half_product_name
                              ? ` / ½ ${item.second_half_product_name}`
                              : ""}
                          </p>
                          {item.selected_modifier_names &&
                            item.selected_modifier_names.length > 0 && (
                              <p className="text-xs text-muted-foreground">
                                {item.selected_modifier_names.join(" · ")}
                              </p>
                            )}
                        </div>
                        <span className="font-semibold">
                          {formatVnd(item.line_total)}
                        </span>
                      </div>
                    ))}
                    <div className="space-y-1.5 pt-2">
                      <div className="flex items-center gap-2">
                        <Input
                          placeholder="Mã giảm giá riêng của quán (vd: NAPOLI15)"
                          value={storeVouchers[storeId] ?? ""}
                          onChange={(e) => {
                            setStoreVouchers((prev) => ({
                              ...prev,
                              [storeId]: e.target.value,
                            }))
                            setStoreDiscountPreviews((prev) => {
                              const next = { ...prev }
                              delete next[storeId]
                              return next
                            })
                            setPreviewPlatformDiscount(null)
                          }}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={
                            !(storeVouchers[storeId] ?? "").trim() ||
                            previewStoreMutation.isPending
                          }
                          onClick={() =>
                            previewStoreMutation.mutate({
                              storeId,
                              code: storeVouchers[storeId] ?? "",
                              subtotal: grp.subtotal,
                              shippingFee: storeShipFee,
                            })
                          }
                        >
                          Kiểm tra
                        </Button>
                      </div>
                      {allActiveVouchers.filter(
                        (v) => v.scope === "STORE" && v.store_id === storeId,
                      ).length > 0 && (
                        <p className="text-xs text-muted-foreground">
                          Mã của quán:{" "}
                          {allActiveVouchers
                            .filter(
                              (v) =>
                                v.scope === "STORE" && v.store_id === storeId,
                            )
                            .map((v) => v.code)
                            .join(", ")}
                        </p>
                      )}
                    </div>
                  </CardContent>
                </Card>
              )
            })}

            {/* Decree 13/2023/ND-CP PII Sharing Notice */}
            <Alert className="border-blue-300 bg-blue-50/50 text-blue-950 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-blue-100">
              <ShieldCheck className="size-4 text-blue-600" />
              <AlertTitle>
                Bảo vệ dữ liệu cá nhân (Nghị định 13/2023/NĐ-CP)
              </AlertTitle>
              <AlertDescription className="text-xs">
                Khi xác nhận đặt hàng, bạn đồng ý để Unopizza chia sẻ thông tin
                giao nhận (Họ tên người nhận, Số điện thoại, Địa chỉ giao hàng)
                cho đối tác vận chuyển bên thứ 3 (
                <strong>
                  {cartType === "INSTANT"
                    ? "AhaMove (SGN-BIKE)"
                    : "Giao Hàng Nhanh (GHN)"}
                </strong>
                ) chỉ nhằm mục đích giao nhận đơn hàng và không lưu trữ dữ liệu
                PII trên log hệ thống.
              </AlertDescription>
            </Alert>
          </div>

          {/* Right: Voucher & Payment Summary */}
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <TicketPercent className="size-5 text-orange-600" />
                  Voucher Sàn &amp; Thanh toán
                </CardTitle>
                <CardDescription>
                  Mã sàn khả dụng:{" "}
                  {platformVouchersList.map((v) => v.code).join(", ") ||
                    "Không có"}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex gap-2">
                  <Input
                    placeholder="Mã voucher sàn (vd: UNOPIZZA30K)"
                    value={platformVoucher}
                    onChange={(e) => {
                      setPlatformVoucher(e.target.value)
                      setPreviewPlatformDiscount(null)
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    disabled={
                      !platformVoucher.trim() ||
                      previewPlatformMutation.isPending
                    }
                    onClick={() => previewPlatformMutation.mutate()}
                  >
                    Kiểm tra
                  </Button>
                </div>

                <div className="space-y-2 border-t pt-3">
                  <Label>Phương thức thanh toán</Label>
                  <div className="grid gap-2">
                    {(
                      [
                        {
                          id: "MOCK",
                          label:
                            "Mock Payment Simulator (Demo Offline tức thì)",
                        },
                        {
                          id: "VNPAY",
                          label: "VNPay Sandbox (HMAC-SHA512 + IPN)",
                        },
                        { id: "COD", label: "Thanh toán khi nhận hàng (COD)" },
                      ] as { id: PaymentMethod; label: string }[]
                    ).map((opt) => (
                      <label
                        key={opt.id}
                        className="flex cursor-pointer items-center gap-2 rounded-md border p-2.5 text-sm hover:bg-muted/50"
                      >
                        <input
                          type="radio"
                          name="paymentMethod"
                          checked={paymentMethod === opt.id}
                          onChange={() => setPaymentMethod(opt.id)}
                        />
                        <span>{opt.label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5 border-t pt-3 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">
                      Tạm tính hàng hóa
                    </span>
                    <span>{formatVnd(cart?.subtotal ?? 0)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">
                      Phí vận chuyển 3PL ({storeEntries.length} đơn con)
                    </span>
                    <span>{formatVnd(estShipping)}</span>
                  </div>
                  {totalEstStoreDiscount > 0 && (
                    <div className="flex justify-between text-emerald-600">
                      <span>Ước tính giảm voucher quán</span>
                      <span>-{formatVnd(totalEstStoreDiscount)}</span>
                    </div>
                  )}
                  {previewPlatformDiscount !== null && (
                    <div className="flex justify-between text-emerald-600">
                      <span>Ước tính giảm voucher sàn</span>
                      <span>-{formatVnd(previewPlatformDiscount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between border-t pt-2 text-base font-bold">
                    <span>Ước tính tổng thanh toán</span>
                    <span className="text-orange-600">
                      {formatVnd(
                        Math.max(
                          0,
                          estNetAfterStore +
                            estShipping -
                            (previewPlatformDiscount ?? 0),
                        ),
                      )}
                    </span>
                  </div>
                </div>

                <Button
                  className="w-full gap-2 bg-orange-600 hover:bg-orange-700"
                  disabled={checkoutMutation.isPending}
                  onClick={() => checkoutMutation.mutate()}
                >
                  <CreditCard className="size-4" />
                  {checkoutMutation.isPending
                    ? "Đang xử lý giao dịch ACID..."
                    : "Xác nhận đặt hàng"}
                </Button>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* Add Address Modal */}
      <Dialog open={showAddressDialog} onOpenChange={setShowAddressDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <MapPin className="size-5 text-orange-600" />
              Thêm địa chỉ giao hàng mới
            </DialogTitle>
            <DialogDescription>
              Lưu địa chỉ vào sổ địa chỉ để tự động tính phí ship 3PL cho các
              lần đặt sau.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Người nhận</Label>
              <Input
                placeholder="vd: Trần Gia Bảo"
                value={newRecipient}
                onChange={(e) => setNewRecipient(e.target.value)}
              />
            </div>
            <div>
              <Label>Số điện thoại</Label>
              <Input
                placeholder="vd: 0909123456"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
              />
            </div>
            <div>
              <Label>Địa chỉ cụ thể</Label>
              <Input
                placeholder="vd: 45 Võ Văn Tần"
                value={newLine}
                onChange={(e) => setNewLine(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Quận / Huyện</Label>
                <Input
                  placeholder="vd: Quận 3"
                  value={newDistrict}
                  onChange={(e) => setNewDistrict(e.target.value)}
                />
              </div>
              <div>
                <Label>Tỉnh / Thành phố</Label>
                <Input
                  value={newCity}
                  onChange={(e) => setNewCity(e.target.value)}
                />
              </div>
            </div>
            <Label className="flex cursor-pointer items-center gap-2 text-sm">
              <Checkbox
                checked={newIsDefault}
                onCheckedChange={(v) => setNewIsDefault(Boolean(v))}
              />
              Đặt làm địa chỉ mặc định
            </Label>
            <Button
              className="w-full bg-orange-600 hover:bg-orange-700"
              disabled={
                !newRecipient.trim() ||
                !newPhone.trim() ||
                !newLine.trim() ||
                !newDistrict.trim() ||
                createAddressMutation.isPending
              }
              onClick={() => createAddressMutation.mutate()}
            >
              Lưu địa chỉ
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
