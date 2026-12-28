import { createFileRoute, redirect } from "@tanstack/react-router"
import {
  AlertTriangle,
  Clock,
  Flame,
  Package,
  ShieldCheck,
  Store,
  Truck,
} from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

import type { CartType } from "@/client"
import { AddAddressDialog } from "@/components/Checkout/AddAddressDialog"
import { AddressBookSection } from "@/components/Checkout/AddressBookSection"
import { PaymentSummaryCard } from "@/components/Checkout/PaymentSummaryCard"
import { StoreSubOrderCard } from "@/components/Checkout/StoreSubOrderCard"
import {
  QueryEmptyState,
  QueryErrorState,
} from "@/components/Common/QueryState"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { isLoggedIn } from "@/hooks/useAuth"
import { useCheckoutFlow } from "@/hooks/useCheckoutFlow"

export const Route = createFileRoute("/_layout/checkout")({
  validateSearch: (search: Record<string, unknown>): { type?: CartType } => ({
    type:
      search.type === "INSTANT" || search.type === "STANDARD"
        ? search.type
        : undefined,
  }),
  beforeLoad: async () => {
    if (!isLoggedIn()) {
      throw redirect({ to: "/login" })
    }
  },
  component: CheckoutPage,
  head: () => ({
    meta: [{ title: "Thanh toán - Unopizza" }],
  }),
})

function CheckoutPage() {
  const { type } = Route.useSearch()
  const flow = useCheckoutFlow(type)
  const [piiConsent, setPiiConsent] = useState(false)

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
          value={flow.cartType}
          onValueChange={(v) => flow.setCartType(v as CartType)}
        >
          <TabsList className="flex h-auto flex-wrap">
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

      {/* Step 1 & 3: Delivery vs Pickup + Time Schedule + Customer Note */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">
            1. Phương thức &amp; Thời gian nhận hàng
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-3">
          <div className="space-y-2">
            <Label className="text-xs font-semibold">Phương thức nhận</Label>
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                size="sm"
                variant={flow.deliveryMode === "DELIVERY" ? "default" : "outline"}
                className={
                  flow.deliveryMode === "DELIVERY"
                    ? "gap-1.5 bg-red-600 text-white hover:bg-red-700"
                    : "gap-1.5"
                }
                onClick={() => flow.setDeliveryMode("DELIVERY")}
              >
                <Truck className="size-3.5" />
                Giao tận nơi
              </Button>
              <Button
                type="button"
                size="sm"
                variant={flow.deliveryMode === "PICKUP" ? "default" : "outline"}
                className={
                  flow.deliveryMode === "PICKUP"
                    ? "gap-1.5 bg-red-600 text-white hover:bg-red-700"
                    : "gap-1.5"
                }
                onClick={() => flow.setDeliveryMode("PICKUP")}
              >
                <Store className="size-3.5" />
                Đến quán lấy (0đ ship)
              </Button>
            </div>
          </div>

          <div className="space-y-2">
            <Label className="text-xs font-semibold">Thời gian nhận hàng</Label>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant={flow.scheduleType === "ASAP" ? "default" : "outline"}
                className={
                  flow.scheduleType === "ASAP"
                    ? "gap-1 bg-red-600 text-white hover:bg-red-700"
                    : "gap-1"
                }
                onClick={() => flow.setScheduleType("ASAP")}
              >
                <Clock className="size-3.5" />
                Sớm nhất
              </Button>
              <Button
                type="button"
                size="sm"
                variant={flow.scheduleType === "SCHEDULED" ? "default" : "outline"}
                className={
                  flow.scheduleType === "SCHEDULED"
                    ? "gap-1 bg-red-600 text-white hover:bg-red-700"
                    : "gap-1"
                }
                onClick={() => flow.setScheduleType("SCHEDULED")}
              >
                Hẹn giờ
              </Button>
            </div>
            {flow.scheduleType === "SCHEDULED" && (
              <Input
                type="datetime-local"
                value={flow.scheduledAt}
                onChange={(e) => flow.setScheduledAt(e.target.value)}
              />
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="customer-note" className="text-xs font-semibold">
              Ghi chú giao hàng / cửa hàng
            </Label>
            <Input
              id="customer-note"
              maxLength={500}
              placeholder="Vd: Gọi trước khi giao, xin thêm tương ớt..."
              value={flow.customerNote}
              onChange={(e) => flow.setCustomerNote(e.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      <AddressBookSection
        savedAddresses={flow.addressesQuery.data?.data ?? []}
        selectedAddressId={flow.selectedAddressId}
        draft={flow.draft}
        validationError={
          flow.items.length > 0 ? flow.addressValidationError : null
        }
        onChangeDraft={flow.updateDraft}
        onSelectAddress={flow.applyAddress}
        onOpenAddDialog={() => flow.setShowAddressDialog(true)}
        onSetDefault={(id) => flow.setDefaultAddressMutation.mutate(id)}
        onDelete={(id) => flow.deleteAddressMutation.mutate(id)}
        isUpdatingDefault={flow.setDefaultAddressMutation.isPending}
        isDeleting={flow.deleteAddressMutation.isPending}
      />

      {flow.cartQuery.isError ? (
        <QueryErrorState
          title="Không tải được giỏ hàng"
          onRetry={() => flow.cartQuery.refetch()}
        />
      ) : flow.items.length === 0 ? (
        <QueryEmptyState
          title={`Giỏ ${flow.cartType === "INSTANT" ? "Giao Ngay" : "Nguyên Liệu & DIY"} đang trống`}
          description="Hãy thêm sản phẩm từ thực đơn cửa hàng trước khi thanh toán."
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            {flow.storeEntries.map(([storeId, grp]) => (
              <StoreSubOrderCard
                key={storeId}
                storeId={storeId}
                storeName={grp.storeName}
                items={grp.items}
                subtotal={grp.subtotal}
                cartType={flow.cartType}
                quote={flow.quotesByStore[storeId]}
                voucherCode={flow.storeVouchers[storeId] ?? ""}
                availableStoreVouchers={flow.allActiveVouchers.filter(
                  (v) => v.scope === "STORE" && v.store_id === storeId,
                )}
                isPreviewPending={flow.previewStoreMutation.isPending}
                onChangeVoucherCode={(code) =>
                  flow.updateStoreVoucher(storeId, code)
                }
                onPreviewVoucher={(shippingFee, codeOverride) =>
                  flow.previewStoreMutation.mutate({
                    storeId,
                    code: codeOverride ?? flow.storeVouchers[storeId] ?? "",
                    subtotal: grp.subtotal,
                    shippingFee,
                  })
                }
              />
            ))}

            <Alert className="border-blue-300 bg-blue-50/50 text-blue-950 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-blue-100">
              <ShieldCheck className="size-4 text-blue-600" />
              <AlertTitle>
                Bảo vệ dữ liệu cá nhân (Nghị định 13/2023/NĐ-CP)
              </AlertTitle>
              <AlertDescription className="space-y-2.5 text-xs">
                <p>
                  Để giao nhận đơn hàng, Unopizza cần chia sẻ Họ tên người nhận,
                  Số điện thoại và Địa chỉ giao hàng cho đối tác vận chuyển (
                  <strong>
                    {flow.cartType === "INSTANT"
                      ? "AhaMove (SGN-BIKE)"
                      : "Giao Hàng Nhanh (GHN)"}
                  </strong>
                  ). Dữ liệu PII không bị ghi vào log hệ thống và bạn có thể yêu
                  cầu xóa/ẩn danh hóa bất cứ lúc nào trong phần Cài đặt tài
                  khoản.
                </p>
                <label
                  htmlFor="pii-consent-checkbox"
                  className="flex cursor-pointer items-start gap-2.5 rounded-md border border-blue-200 bg-white/80 p-2.5 text-xs font-medium text-blue-950 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-100"
                >
                  <input
                    id="pii-consent-checkbox"
                    type="checkbox"
                    checked={piiConsent}
                    onChange={(e) => setPiiConsent(e.target.checked)}
                    className="mt-0.5 size-4 shrink-0 cursor-pointer accent-blue-600"
                  />
                  <span>
                    Tôi đồng ý để Unopizza xử lý và chia sẻ thông tin giao nhận
                    nêu trên cho đối tác vận chuyển nhằm thực hiện đơn hàng này
                    (bắt buộc theo Điều 11, NĐ 13/2023/NĐ-CP).
                  </span>
                </label>
              </AlertDescription>
            </Alert>
          </div>

          <div className="space-y-6">
            <PaymentSummaryCard
              platformVouchers={flow.platformVouchersList}
              platformVoucherCode={flow.platformVoucher}
              onChangePlatformVoucher={flow.updatePlatformVoucher}
              onPreviewPlatformVoucher={(codeOverride) =>
                flow.previewPlatformMutation.mutate(codeOverride)
              }
              isPreviewPlatformPending={flow.previewPlatformMutation.isPending}
              paymentMethod={flow.paymentMethod}
              onChangePaymentMethod={flow.setPaymentMethod}
              enableMockPayment={flow.enableMockPayment}
              subtotal={flow.cart?.subtotal ?? 0}
              estShipping={flow.estShipping}
              subOrderCount={flow.storeEntries.length}
              storeItemDiscount={flow.storeItemDiscount}
              storeShippingDiscount={flow.storeShippingDiscount}
              platformPreview={flow.platformPreview}
              hasUnavailableItem={flow.hasUnavailableItem}
              canSubmit={!flow.addressValidationError && piiConsent}
              isCheckoutPending={flow.checkoutMutation.isPending}
              onConfirmCheckout={() => flow.checkoutMutation.mutate()}
            />
          </div>
        </div>
      )}

      <AddAddressDialog
        open={flow.showAddressDialog}
        onOpenChange={flow.setShowAddressDialog}
        isPending={flow.createAddressMutation.isPending}
        onSubmit={(payload) => flow.createAddressMutation.mutate(payload)}
      />
    </div>
  )
}
