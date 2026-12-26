import { createFileRoute, redirect } from "@tanstack/react-router"
import { AlertTriangle, Flame, Package, ShieldCheck } from "lucide-react"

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
                onPreviewVoucher={(shippingFee) =>
                  flow.previewStoreMutation.mutate({
                    storeId,
                    code: flow.storeVouchers[storeId] ?? "",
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
              <AlertDescription className="text-xs">
                Khi xác nhận đặt hàng, bạn đồng ý để Unopizza chia sẻ thông tin
                giao nhận (Họ tên người nhận, Số điện thoại, Địa chỉ giao hàng)
                cho đối tác vận chuyển bên thứ 3 (
                <strong>
                  {flow.cartType === "INSTANT"
                    ? "AhaMove (SGN-BIKE)"
                    : "Giao Hàng Nhanh (GHN)"}
                </strong>
                ) chỉ nhằm mục đích giao nhận đơn hàng và không lưu trữ dữ liệu
                PII trên log hệ thống.
              </AlertDescription>
            </Alert>
          </div>

          <div className="space-y-6">
            <PaymentSummaryCard
              platformVouchers={flow.platformVouchersList}
              platformVoucherCode={flow.platformVoucher}
              onChangePlatformVoucher={flow.updatePlatformVoucher}
              onPreviewPlatformVoucher={() =>
                flow.previewPlatformMutation.mutate()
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
              canSubmit={!flow.addressValidationError}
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
