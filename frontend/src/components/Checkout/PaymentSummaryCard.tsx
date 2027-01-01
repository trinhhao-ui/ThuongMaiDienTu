import {
  CheckCircle2,
  CreditCard,
  Sparkles,
  TicketPercent,
  Truck,
  X,
} from "lucide-react"

import type { DiscountType, PaymentMethod, VoucherPublic } from "@/client"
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
import { formatVnd } from "@/lib/format"

export interface VoucherPreviewInfo {
  discountAmount: number
  discountType: DiscountType
}

export interface CheckoutVoucherOptionItem {
  voucher: VoucherPublic & {
    name?: string | null
    description?: string | null
    is_stackable?: boolean
    no_expiry?: boolean
  }
  eligible: boolean
  ineligible_reason?: string | null
  estimated_discount: number
}

export interface CheckoutVoucherOptionsData {
  discount_vouchers: CheckoutVoucherOptionItem[]
  shipping_vouchers: CheckoutVoucherOptionItem[]
  best_combo: {
    discount_voucher_code?: string | null
    shipping_voucher_code?: string | null
    discount_amount: number
    shipping_discount_amount: number
    total_savings: number
  }
}

interface PaymentSummaryCardProps {
  platformVouchers: VoucherPublic[]
  platformVoucherCode: string
  onChangePlatformVoucher: (code: string) => void
  onPreviewPlatformVoucher: (codeOverride?: string) => void
  onClearDiscountVoucher?: () => void
  isPreviewPlatformPending: boolean
  shippingVoucherCode?: string
  onChangeShippingVoucher?: (code: string) => void
  onPreviewShippingVoucher?: (codeOverride?: string) => void
  onClearShippingVoucher?: () => void
  isPreviewShippingPending?: boolean
  checkoutVoucherOptions?: CheckoutVoucherOptionsData
  onApplyBestCombo?: () => void
  paymentMethod: PaymentMethod
  onChangePaymentMethod: (method: PaymentMethod) => void
  enableMockPayment: boolean
  subtotal: number
  estShipping: number
  distanceKm?: number
  isOutOfRange?: boolean
  subOrderCount: number
  storeItemDiscount: number
  storeShippingDiscount: number
  platformPreview: VoucherPreviewInfo | null
  shippingPreview?: VoucherPreviewInfo | null
  hasUnavailableItem: boolean
  canSubmit: boolean
  isCheckoutPending: boolean
  onConfirmCheckout: () => void
}

export function PaymentSummaryCard({
  platformVoucherCode,
  onChangePlatformVoucher,
  onPreviewPlatformVoucher,
  onClearDiscountVoucher,
  isPreviewPlatformPending,
  shippingVoucherCode = "",
  onChangeShippingVoucher,
  onPreviewShippingVoucher,
  onClearShippingVoucher,
  isPreviewShippingPending = false,
  checkoutVoucherOptions,
  onApplyBestCombo,
  paymentMethod,
  onChangePaymentMethod,
  enableMockPayment,
  subtotal,
  estShipping,
  distanceKm,
  isOutOfRange,
  storeItemDiscount,
  storeShippingDiscount,
  platformPreview,
  shippingPreview = null,
  hasUnavailableItem,
  canSubmit,
  isCheckoutPending,
  onConfirmCheckout,
}: PaymentSummaryCardProps) {
  const paymentOptions: { id: PaymentMethod; label: string }[] = [
    ...(enableMockPayment
      ? [
          {
            id: "MOCK" as PaymentMethod,
            label: "Thanh toán Mô phỏng Sandbox (Demo tức thì)",
          },
        ]
      : []),
    {
      id: "VNPAY",
      label: "VNPay Sandbox (ATM / QR / Thẻ nội địa)",
    },
    { id: "COD", label: "Thanh toán khi nhận hàng (COD)" },
  ]

  const orderDiscount =
    platformPreview?.discountType === "FREESHIP"
      ? 0
      : (platformPreview?.discountAmount ?? 0)
  const freeshipDiscount =
    (shippingPreview?.discountAmount ?? 0) +
    (platformPreview?.discountType === "FREESHIP"
      ? platformPreview.discountAmount
      : 0)

  const netItems = Math.max(0, subtotal - storeItemDiscount - orderDiscount)
  const netShipping = Math.max(
    0,
    estShipping - storeShippingDiscount - freeshipDiscount,
  )
  const estGrandTotal = netItems + netShipping
  const totalSaved =
    storeItemDiscount + storeShippingDiscount + orderDiscount + freeshipDiscount

  const discountOpts = checkoutVoucherOptions?.discount_vouchers ?? []
  const shippingOpts = checkoutVoucherOptions?.shipping_vouchers ?? []
  const bestCombo = checkoutVoucherOptions?.best_combo

  return (
    <Card className="border-[#DFCBB4] bg-white shadow-sm">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-lg text-[#241B18]">
            <TicketPercent className="size-5 text-[#D9362B]" />
            Ưu đãi Voucher &amp; Thanh toán
          </CardTitle>
        </div>
        <CardDescription className="text-xs">
          Kết hợp đồng thời <strong>1 Voucher giảm giá</strong> +{" "}
          <strong>1 Voucher Freeship</strong>
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* Auto-Best Combo Recommender */}
        {bestCombo && bestCombo.total_savings > 0 && onApplyBestCombo && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-300 bg-[#FFF4E5] px-3 py-2.5 text-xs">
            <div className="min-w-0">
              <p className="flex items-center gap-1 font-extrabold text-[#8D2525]">
                <Sparkles className="size-3.5 text-[#D9362B]" />
                Gợi ý tiết kiệm nhất: -{formatVnd(bestCombo.total_savings)}
              </p>
              <p className="truncate text-[11px] text-stone-600">
                {[bestCombo.discount_voucher_code, bestCombo.shipping_voucher_code]
                  .filter(Boolean)
                  .join(" + ")}
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              className="h-7 shrink-0 bg-[#D9362B] px-2.5 text-[11px] font-bold text-white hover:bg-[#922820]"
              onClick={onApplyBestCombo}
            >
              Áp dụng ngay
            </Button>
          </div>
        )}

        {/* A. Voucher giảm giá đơn hàng */}
        <div className="space-y-2 rounded-xl border border-[#EFE3D3] bg-[#FFFDF9] p-3">
          <div className="flex items-center justify-between">
            <Label className="flex items-center gap-1.5 text-xs font-extrabold text-[#241B18]">
              <TicketPercent className="size-3.5 text-[#D9362B]" />
              A. Voucher giảm giá đơn hàng
            </Label>
            {platformPreview && onClearDiscountVoucher && (
              <button
                type="button"
                onClick={onClearDiscountVoucher}
                className="inline-flex items-center gap-0.5 text-[11px] font-bold text-red-600 hover:underline"
              >
                <X className="size-3" />
                Gỡ mã
              </button>
            )}
          </div>

          <div className="flex gap-1.5">
            <Input
              className="h-8 bg-white text-xs"
              placeholder="Nhập mã giảm giá (vd: UNOPIZZA30K)"
              value={platformVoucherCode}
              onChange={(e) => onChangePlatformVoucher(e.target.value)}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 shrink-0 text-xs font-bold"
              disabled={!platformVoucherCode.trim() || isPreviewPlatformPending}
              onClick={() => onPreviewPlatformVoucher()}
            >
              Áp dụng
            </Button>
          </div>

          {discountOpts.length > 0 && (
            <div className="max-h-40 space-y-1.5 overflow-y-auto pr-0.5">
              {discountOpts.slice(0, 8).map((opt) => {
                const v = opt.voucher
                const isSelected =
                  platformVoucherCode.trim().toUpperCase() === v.code &&
                  Boolean(platformPreview)
                return (
                  <button
                    key={v.id}
                    type="button"
                    disabled={!opt.eligible || isPreviewPlatformPending}
                    onClick={() => {
                      onChangePlatformVoucher(v.code)
                      onPreviewPlatformVoucher(v.code)
                    }}
                    className={`flex w-full items-start justify-between gap-2 rounded-lg border p-2 text-left text-xs transition ${
                      isSelected
                        ? "border-[#D9362B] bg-red-50/70 ring-1 ring-[#D9362B]"
                        : opt.eligible
                          ? "border-stone-200 bg-white hover:border-[#C99A56]"
                          : "cursor-not-allowed border-stone-200 bg-stone-50/80 opacity-65"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono font-extrabold text-[#8D2525]">
                          {v.code}
                        </span>
                        <Badge
                          variant="secondary"
                          className="px-1.5 py-0 text-[10px]"
                        >
                          {v.discount_type === "PERCENT"
                            ? `Giảm ${v.discount_value}%`
                            : `Giảm ${formatVnd(v.discount_value)}`}
                        </Badge>
                        {!v.is_stackable && (
                          <span className="text-[10px] text-amber-700">
                            (Không cộng dồn)
                          </span>
                        )}
                      </div>
                      <p className="line-clamp-1 text-[11px] text-stone-600">
                        {v.name || `Đơn tối thiểu ${formatVnd(v.min_order_amount)}`}
                      </p>
                      {!opt.eligible && opt.ineligible_reason && (
                        <p className="mt-0.5 text-[10.5px] font-medium text-red-600">
                          {opt.ineligible_reason}
                        </p>
                      )}
                    </div>
                    {opt.eligible && (
                      <span className="shrink-0 text-right font-extrabold text-emerald-700">
                        {isSelected ? (
                          <CheckCircle2 className="size-4 text-[#D9362B]" />
                        ) : (
                          `-${formatVnd(opt.estimated_discount)}`
                        )}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {/* B. Voucher vận chuyển (Freeship) */}
        <div className="space-y-2 rounded-xl border border-[#EFE3D3] bg-[#FFFDF9] p-3">
          <div className="flex items-center justify-between">
            <Label className="flex items-center gap-1.5 text-xs font-extrabold text-[#241B18]">
              <Truck className="size-3.5 text-emerald-600" />
              B. Voucher vận chuyển (Freeship)
            </Label>
            {shippingPreview && onClearShippingVoucher && (
              <button
                type="button"
                onClick={onClearShippingVoucher}
                className="inline-flex items-center gap-0.5 text-[11px] font-bold text-red-600 hover:underline"
              >
                <X className="size-3" />
                Gỡ mã
              </button>
            )}
          </div>

          {onChangeShippingVoucher && onPreviewShippingVoucher && (
            <div className="flex gap-1.5">
              <Input
                className="h-8 bg-white text-xs"
                placeholder="Nhập mã Freeship (vd: UNOFREESHIP)"
                value={shippingVoucherCode}
                onChange={(e) => onChangeShippingVoucher(e.target.value)}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 shrink-0 text-xs font-bold"
                disabled={
                  !shippingVoucherCode.trim() || isPreviewShippingPending
                }
                onClick={() => onPreviewShippingVoucher()}
              >
                Áp dụng
              </Button>
            </div>
          )}

          {shippingOpts.length > 0 && (
            <div className="max-h-36 space-y-1.5 overflow-y-auto pr-0.5">
              {shippingOpts.map((opt) => {
                const v = opt.voucher
                const isSelected =
                  shippingVoucherCode.trim().toUpperCase() === v.code &&
                  Boolean(shippingPreview)
                return (
                  <button
                    key={v.id}
                    type="button"
                    disabled={!opt.eligible || isPreviewShippingPending}
                    onClick={() => {
                      onChangeShippingVoucher?.(v.code)
                      onPreviewShippingVoucher?.(v.code)
                    }}
                    className={`flex w-full items-start justify-between gap-2 rounded-lg border p-2 text-left text-xs transition ${
                      isSelected
                        ? "border-emerald-600 bg-emerald-50/70 ring-1 ring-emerald-600"
                        : opt.eligible
                          ? "border-stone-200 bg-white hover:border-emerald-400"
                          : "cursor-not-allowed border-stone-200 bg-stone-50/80 opacity-65"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono font-extrabold text-emerald-700">
                          {v.code}
                        </span>
                        <Badge className="bg-emerald-600 px-1.5 py-0 text-[10px] text-white">
                          Giảm ship tới {formatVnd(v.discount_value)}
                        </Badge>
                      </div>
                      {!opt.eligible && opt.ineligible_reason && (
                        <p className="mt-0.5 text-[10.5px] font-medium text-red-600">
                          {opt.ineligible_reason}
                        </p>
                      )}
                    </div>
                    {opt.eligible && (
                      <span className="shrink-0 font-extrabold text-emerald-700">
                        {isSelected ? (
                          <CheckCircle2 className="size-4 text-emerald-600" />
                        ) : (
                          `-${formatVnd(opt.estimated_discount)}`
                        )}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          )}
        </div>

        {/* Phương thức thanh toán */}
        <div className="space-y-2 border-t pt-3">
          <Label className="text-xs font-extrabold text-[#241B18]">
            Phương thức thanh toán
          </Label>
          <div className="grid gap-1.5">
            {paymentOptions.map((opt) => (
              <label
                key={opt.id}
                className="flex cursor-pointer items-center gap-2 rounded-lg border p-2.5 text-xs font-medium hover:bg-muted/50"
              >
                <input
                  type="radio"
                  name="paymentMethod"
                  checked={paymentMethod === opt.id}
                  onChange={() => onChangePaymentMethod(opt.id)}
                  className="accent-[#D9362B]"
                />
                <span>{opt.label}</span>
              </label>
            ))}
          </div>
        </div>

        {/* Bảng tổng tiền chi tiết */}
        <div className="space-y-1.5 rounded-xl border border-[#E6D8C5] bg-[#FAF2E6]/70 p-3.5 text-sm">
          <div className="flex justify-between gap-2 text-xs">
            <span className="text-stone-600">Tổng tiền món ăn</span>
            <span className="font-semibold text-[#241B18]">
              {formatVnd(subtotal)}
            </span>
          </div>
          {storeItemDiscount > 0 && (
            <div className="flex justify-between gap-2 text-xs text-emerald-700">
              <span>Voucher chi nhánh</span>
              <span className="font-semibold">
                -{formatVnd(storeItemDiscount)}
              </span>
            </div>
          )}
          {orderDiscount > 0 && (
            <div className="flex justify-between gap-2 text-xs text-emerald-700">
              <span>Voucher giảm giá ({platformVoucherCode.toUpperCase()})</span>
              <span className="font-bold">-{formatVnd(orderDiscount)}</span>
            </div>
          )}
          <div className="flex justify-between gap-2 text-xs">
            <span className="text-stone-600">
              Phí vận chuyển
              {distanceKm != null && (
                <span
                  className={`ml-1 font-semibold ${isOutOfRange ? "text-red-600" : "text-emerald-700"}`}
                >
                  ({distanceKm.toFixed(1)} km)
                </span>
              )}
            </span>
            <span className="font-semibold text-[#241B18]">
              {formatVnd(estShipping)}
            </span>
          </div>
          {freeshipDiscount > 0 && (
            <div className="flex justify-between gap-2 text-xs text-emerald-700">
              <span>
                Voucher Freeship (
                {(shippingVoucherCode || platformVoucherCode).toUpperCase()})
              </span>
              <span className="font-bold">-{formatVnd(freeshipDiscount)}</span>
            </div>
          )}
          {totalSaved > 0 && (
            <div className="flex justify-between gap-2 text-[11px] font-semibold text-[#8D2525]">
              <span>Tổng tiết kiệm</span>
              <span>-{formatVnd(totalSaved)}</span>
            </div>
          )}
          <div className="flex justify-between gap-2 border-t border-[#DFCBB4] pt-2 text-base font-black">
            <span className="text-[#241B18]">Tổng thanh toán</span>
            <span className="whitespace-nowrap text-[#D9362B]">
              {formatVnd(estGrandTotal)}
            </span>
          </div>
        </div>

        {hasUnavailableItem && (
          <p className="text-xs font-medium text-destructive">
            Giỏ hàng có sản phẩm đã hết hàng / ngưng bán. Hãy xóa trong Giỏ hàng
            trước khi đặt.
          </p>
        )}

        <Button
          className="h-11 w-full gap-2 rounded-xl bg-[#D9362B] text-sm font-extrabold text-white shadow-md hover:bg-[#922820]"
          disabled={!canSubmit || hasUnavailableItem || isCheckoutPending}
          onClick={onConfirmCheckout}
        >
          <CreditCard className="size-4" />
          {isCheckoutPending ? "Đang tạo đơn hàng..." : "XÁC NHẬN ĐẶT HÀNG"}
        </Button>
      </CardContent>
    </Card>
  )
}
