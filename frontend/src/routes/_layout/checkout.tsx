import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { AxiosError } from "axios"
import {
  AlertTriangle,
  CreditCard,
  Flame,
  Package,
  TicketPercent,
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
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { formatVnd } from "@/lib/format"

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
  const [recipientName, setRecipientName] = useState("Nguyễn Minh Anh")
  const [phone, setPhone] = useState("0908889999")
  const [addressLine, setAddressLine] = useState("120 Nguyễn Huệ")
  const [district, setDistrict] = useState("Quận 1")
  const [city, setCity] = useState("TP.HCM")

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

  useEffect(() => {
    if (addressHydrated || !addressesQuery.data) return
    const first = addressesQuery.data.data[0]
    if (first) {
      setRecipientName(first.recipient_name)
      setPhone(first.phone)
      setAddressLine(first.address_line)
      setDistrict(first.district)
      setCity(first.city ?? "TP.HCM")
    }
    setAddressHydrated(true)
  }, [addressHydrated, addressesQuery.data])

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

  // Group items by store
  const groupedByStore = items.reduce<
    Record<string, { storeName: string; items: typeof items; subtotal: number }>
  >((acc, item) => {
    if (!acc[item.store_id]) {
      acc[item.store_id] = {
        storeName: item.store_name,
        items: [],
        subtotal: 0,
      }
    }
    acc[item.store_id].items.push(item)
    acc[item.store_id].subtotal += item.line_total
    return acc
  }, {})

  const storeEntries = Object.entries(groupedByStore)
  const estShipping = storeEntries.length * 25_000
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
    }: {
      storeId: string
      code: string
      subtotal: number
    }) =>
      VouchersService.previewVoucher({
        body: {
          code: code.trim(),
          subtotal,
          shipping_fee: 25_000,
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

  return (
    <div className="flex flex-col gap-6">
      <Alert className="border-amber-400 bg-amber-50 text-amber-950 dark:bg-amber-950/30 dark:text-amber-100">
        <AlertTriangle className="size-4 text-amber-600" />
        <AlertTitle>Thông báo Sandbox học thuật</AlertTitle>
        <AlertDescription>
          Môi trường học thuật &amp; Thanh toán Sandbox — Không phát sinh giao
          dịch thật.
        </AlertDescription>
      </Alert>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Thanh toán đơn hàng
          </h1>
          <p className="text-sm text-muted-foreground">
            Chọn luồng Giỏ Giao Ngay (1 quán) hoặc Giỏ Nguyên Liệu &amp; DIY (tự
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

      {items.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            Giỏ {cartType === "INSTANT" ? "Giao Ngay" : "Nguyên Liệu & DIY"}{" "}
            đang trống. Hãy thêm sản phẩm trước khi thanh toán.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          {/* Left: Shipping + Store Sub-Orders */}
          <div className="space-y-6 lg:col-span-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Địa chỉ giao hàng</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label>Người nhận</Label>
                  <Input
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                  />
                </div>
                <div>
                  <Label>Số điện thoại</Label>
                  <Input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                  />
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
                  <Input
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                  />
                </div>
              </CardContent>
            </Card>

            {storeEntries.map(([storeId, grp]) => (
              <Card key={storeId}>
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-base">{grp.storeName}</CardTitle>
                    <Badge variant="outline">
                      Tách thành 1 sub-order riêng · Ship 25.000 ₫
                    </Badge>
                  </div>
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
            ))}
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
                      Phí vận chuyển ({storeEntries.length} đơn con)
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
    </div>
  )
}
