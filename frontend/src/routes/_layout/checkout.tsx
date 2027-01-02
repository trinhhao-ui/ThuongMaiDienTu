import { createFileRoute, Link, redirect } from "@tanstack/react-router"
import {
  AlertTriangle,
  Clock,
  Flame,
  MapPin,
  Package,
  Phone,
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
import { DeliveryDistanceCard } from "@/components/Checkout/DeliveryDistanceCard"
import { PaymentSummaryCard } from "@/components/Checkout/PaymentSummaryCard"
import { StoreSubOrderCard } from "@/components/Checkout/StoreSubOrderCard"
import {
  QueryEmptyState,
  QueryErrorState,
} from "@/components/Common/QueryState"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useBranch } from "@/contexts/BranchContext"
import useAuth, { isLoggedIn } from "@/hooks/useAuth"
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
  const { user: currentUser } = useAuth()
  const isOpsUser = Boolean(
    currentUser?.is_superuser ||
      ["ADMIN", "STAFF", "STORE_MANAGER"].includes(currentUser?.role ?? ""),
  )
  const flow = useCheckoutFlow(type)
  const { selectedBranch, openPicker, branches, requestSelectBranch } =
    useBranch()
  const [isSwitchingBranch, setIsSwitchingBranch] = useState(false)

  const handleSelectSuggestedBranch = async (storeId: string) => {
    const target = branches.find((b) => b.id === storeId)
    if (!target) {
      openPicker()
      return
    }
    setIsSwitchingBranch(true)
    try {
      await requestSelectBranch(target)
    } finally {
      setIsSwitchingBranch(false)
    }
  }
  const [piiConsent, setPiiConsent] = useState(false)

  if (isOpsUser) {
    return (
      <Card className="mx-auto max-w-xl border-amber-300 bg-amber-50/60">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg text-amber-950">
            <ShieldCheck className="size-5 text-amber-700" />
            Trang Thanh toán chỉ dành cho Khách hàng
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-sm text-amber-900">
          <p>
            Bạn đang đăng nhập bằng tài khoản nội bộ (
            <strong>{currentUser?.role}</strong>). Để đảm bảo tính minh bạch tài
            chính, tài khoản nội bộ không thể tự đặt hàng. Vui lòng chuyển sang
            khu vực Quản trị để vận hành đơn hàng.
          </p>
          <Button asChild className="bg-[#D9362B] text-white hover:bg-[#B4271D]">
            <Link to="/admin">Đi tới Bảng điều khiển Quản trị</Link>
          </Button>
        </CardContent>
      </Card>
    )
  }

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
            Chọn luồng Giao Ngay (AhaMove, bán kính 10km) hoặc Nguyên Liệu &amp;
            DIY (GHN) — hệ thống tự động chọn bếp UnoPizza gần địa chỉ bạn nhất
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

      {/* Serving Branch Card (Auto-routed for DELIVERY, manual override available) */}
      {!selectedBranch ? (
        flow.deliveryMode === "DELIVERY" ? (
          <Alert className="border-amber-300 bg-amber-50/70 text-amber-950">
            <MapPin className="size-4 text-amber-700" />
            <AlertTitle className="font-bold">
              {flow.isFindingNearestBranch
                ? "Đang tìm bếp UnoPizza gần địa chỉ giao hàng của bạn..."
                : "Nhập địa chỉ giao hàng để tự động chọn bếp gần nhất"}
            </AlertTitle>
            <AlertDescription className="mt-1 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span>
                Hệ thống sẽ tự động điều phối chi nhánh UnoPizza gần nhất ngay
                khi bạn chọn hoặc nhập địa chỉ giao hàng, hoặc bạn có thể tự
                chọn chi nhánh mong muốn.
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="border-amber-700 text-xs font-bold text-amber-900 hover:bg-amber-100"
                onClick={() => openPicker()}
              >
                <MapPin className="mr-1.5 size-3.5" />
                Tự chọn chi nhánh
              </Button>
            </AlertDescription>
          </Alert>
        ) : (
          <Alert className="border-red-400 bg-red-50 text-red-950">
            <AlertTriangle className="size-4 text-red-600" />
            <AlertTitle className="font-extrabold">
              Chọn chi nhánh UnoPizza để đến quán nhận hàng (0đ ship)
            </AlertTitle>
            <AlertDescription className="mt-1 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span>
                Với hình thức đến quầy lấy (Pickup), vui lòng chọn chi nhánh
                UnoPizza bạn muốn ghé nhận.
              </span>
              <Button
                type="button"
                size="sm"
                className="bg-[#D9362B] font-bold text-white hover:bg-[#922820]"
                onClick={() =>
                  openPicker(
                    "Vui lòng chọn chi nhánh UnoPizza bạn sẽ ghé nhận hàng.",
                  )
                }
              >
                <MapPin className="mr-1.5 size-3.5" />
                Chọn chi nhánh ngay
              </Button>
            </AlertDescription>
          </Alert>
        )
      ) : (
        <Card className="border-[#DFCBB4] bg-[#FFFDF9] shadow-xs">
          <CardContent className="flex flex-wrap items-center justify-between gap-4 py-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-[11px] font-bold tracking-wider text-[#8D2525] uppercase">
                  Chi nhánh UnoPizza phục vụ đơn hàng
                </p>
                {flow.deliveryMode === "DELIVERY" &&
                  flow.nearestBranchInfo &&
                  flow.nearestBranchInfo.store_id === selectedBranch.id && (
                    <span className="inline-flex items-center rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                      Tự động chọn bếp gần nhất ·{" "}
                      {flow.nearestBranchInfo.distance_km} km
                    </span>
                  )}
              </div>
              <h2 className="flex items-center gap-1.5 text-base font-extrabold text-[#241B18]">
                <MapPin className="size-4 text-[#D9362B]" />
                {selectedBranch.name}
              </h2>
              <p className="text-xs text-stone-600">
                {selectedBranch.address}, {selectedBranch.district}
                {selectedBranch.phone && (
                  <span className="ml-3 inline-flex items-center gap-1">
                    <Phone className="size-3" />
                    {selectedBranch.phone}
                  </span>
                )}
              </p>
              <p className="text-[11px] text-stone-500">
                Thời gian giao dự kiến:{" "}
                <strong className="text-[#241B18]">
                  {flow.deliveryMode === "PICKUP"
                    ? "15 – 20 phút (nhận tại quầy)"
                    : flow.cartType === "INSTANT"
                      ? "25 – 35 phút (giao nóng)"
                      : "1 – 2 ngày (giao tiêu chuẩn)"}
                </strong>{" "}
                · Lưu ý: Không thể tự đổi chi nhánh sau khi đơn đã xác nhận.
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="border-[#8D2525] text-xs font-bold text-[#8D2525] hover:bg-[#8D2525] hover:text-white"
              onClick={() => openPicker()}
            >
              Đổi chi nhánh
            </Button>
          </CardContent>
        </Card>
      )}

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

      {flow.items.length > 0 && (
        <DeliveryDistanceCard
          deliveryMode={flow.deliveryMode}
          distanceInfo={flow.distanceInfo}
          errorMessage={flow.distanceErrorMessage}
          onOpenBranchPicker={() => openPicker()}
          onSwitchToPickup={() => flow.setDeliveryMode("PICKUP")}
          onSelectSuggestedBranch={handleSelectSuggestedBranch}
          isSwitchingBranch={isSwitchingBranch}
        />
      )}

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
                distanceKm={
                  flow.deliveryMode === "DELIVERY"
                    ? flow.distanceInfo?.distance_km
                    : undefined
                }
                isOutOfRange={flow.isOutOfDeliveryRange}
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
                    Tôi đã đọc và đồng ý với Điều kiện giao dịch chung, Chính
                    sách giao nhận/đổi trả (NĐ 52/2013/NĐ-CP) và đồng ý để
                    Unopizza xử lý, chia sẻ thông tin giao nhận nêu trên cho đối
                    tác vận chuyển nhằm thực hiện đơn hàng này (bắt buộc theo
                    Điều 11, NĐ 13/2023/NĐ-CP).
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
              onClearDiscountVoucher={flow.clearDiscountVoucher}
              isPreviewPlatformPending={flow.previewPlatformMutation.isPending}
              shippingVoucherCode={flow.shippingVoucher}
              onChangeShippingVoucher={flow.updateShippingVoucher}
              onPreviewShippingVoucher={(codeOverride) =>
                flow.previewShippingMutation.mutate(codeOverride)
              }
              onClearShippingVoucher={flow.clearShippingVoucher}
              isPreviewShippingPending={flow.previewShippingMutation.isPending}
              checkoutVoucherOptions={flow.checkoutVoucherOptions}
              onApplyBestCombo={flow.applyBestVoucherCombo}
              paymentMethod={flow.paymentMethod}
              onChangePaymentMethod={flow.setPaymentMethod}
              enableMockPayment={flow.enableMockPayment}
              subtotal={flow.cart?.subtotal ?? 0}
              estShipping={flow.estShipping}
              distanceKm={
                flow.deliveryMode === "DELIVERY"
                  ? flow.distanceInfo?.distance_km
                  : undefined
              }
              isOutOfRange={flow.isOutOfDeliveryRange}
              subOrderCount={flow.storeEntries.length}
              storeItemDiscount={flow.storeItemDiscount}
              storeShippingDiscount={flow.storeShippingDiscount}
              platformPreview={flow.platformPreview}
              shippingPreview={flow.shippingPreview}
              hasUnavailableItem={flow.hasUnavailableItem}
              canSubmit={
                Boolean(selectedBranch || flow.effectiveStoreId) &&
                !flow.addressValidationError &&
                !flow.isOutOfDeliveryRange &&
                !(flow.deliveryMode === "DELIVERY" && flow.isCheckingDistance) &&
                piiConsent
              }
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
