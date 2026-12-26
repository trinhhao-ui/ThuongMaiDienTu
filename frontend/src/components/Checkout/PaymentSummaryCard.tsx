import { CreditCard, TicketPercent } from "lucide-react"

import type { DiscountType, PaymentMethod, VoucherPublic } from "@/client"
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

interface PaymentSummaryCardProps {
  platformVouchers: VoucherPublic[]
  platformVoucherCode: string
  onChangePlatformVoucher: (code: string) => void
  onPreviewPlatformVoucher: (codeOverride?: string) => void
  isPreviewPlatformPending: boolean
  paymentMethod: PaymentMethod
  onChangePaymentMethod: (method: PaymentMethod) => void
  enableMockPayment: boolean
  subtotal: number
  estShipping: number
  subOrderCount: number
  storeItemDiscount: number
  storeShippingDiscount: number
  platformPreview: VoucherPreviewInfo | null
  hasUnavailableItem: boolean
  canSubmit: boolean
  isCheckoutPending: boolean
  onConfirmCheckout: () => void
}

export function PaymentSummaryCard({
  platformVouchers,
  platformVoucherCode,
  onChangePlatformVoucher,
  onPreviewPlatformVoucher,
  isPreviewPlatformPending,
  paymentMethod,
  onChangePaymentMethod,
  enableMockPayment,
  subtotal,
  estShipping,
  subOrderCount,
  storeItemDiscount,
  storeShippingDiscount,
  platformPreview,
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

  const platformDiscount = platformPreview?.discountAmount ?? 0
  const platformShipDiscount =
    platformPreview?.discountType === "FREESHIP" ? platformDiscount : 0
  const platformItemDiscount =
    platformPreview?.discountType === "FREESHIP" ? 0 : platformDiscount

  const netItems = Math.max(
    0,
    subtotal - storeItemDiscount - platformItemDiscount,
  )
  const netShipping = Math.max(
    0,
    estShipping - storeShippingDiscount - platformShipDiscount,
  )
  const estGrandTotal = netItems + netShipping
  const totalStoreDiscount = storeItemDiscount + storeShippingDiscount

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <TicketPercent className="size-5 text-orange-600" />
          Voucher Sàn &amp; Thanh toán
        </CardTitle>
        <CardDescription>
          {platformVouchers.length > 0
            ? "Chọn nhanh mã sàn bên dưới hoặc nhập mã khác"
            : "Hiện chưa có mã voucher sàn khả dụng"}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {platformVouchers.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {platformVouchers.map((v) => (
              <button
                key={v.id}
                type="button"
                disabled={isPreviewPlatformPending}
                onClick={() => {
                  onChangePlatformVoucher(v.code)
                  onPreviewPlatformVoucher(v.code)
                }}
                className="cursor-pointer rounded-full border border-orange-300 bg-orange-50 px-2.5 py-0.5 font-mono text-xs font-medium text-orange-700 transition hover:bg-orange-100 disabled:opacity-50 dark:border-orange-800 dark:bg-orange-950/50 dark:text-orange-300"
              >
                {v.code}
              </button>
            ))}
          </div>
        )}
        <div className="flex gap-2">
          <Input
            placeholder="Mã voucher sàn (vd: UNOPIZZA30K)"
            value={platformVoucherCode}
            onChange={(e) => onChangePlatformVoucher(e.target.value)}
          />
          <Button
            type="button"
            variant="outline"
            disabled={!platformVoucherCode.trim() || isPreviewPlatformPending}
            onClick={() => onPreviewPlatformVoucher()}
          >
            Kiểm tra
          </Button>
        </div>

        <div className="space-y-2 border-t pt-3">
          <Label>Phương thức thanh toán</Label>
          <div className="grid gap-2">
            {paymentOptions.map((opt) => (
              <label
                key={opt.id}
                className="flex cursor-pointer items-center gap-2 rounded-md border p-2.5 text-sm hover:bg-muted/50"
              >
                <input
                  type="radio"
                  name="paymentMethod"
                  checked={paymentMethod === opt.id}
                  onChange={() => onChangePaymentMethod(opt.id)}
                />
                <span>{opt.label}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="space-y-1.5 border-t pt-3 text-sm">
          <div className="flex justify-between gap-2">
            <span className="text-muted-foreground">Tạm tính hàng hóa</span>
            <span className="whitespace-nowrap">{formatVnd(subtotal)}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-muted-foreground">
              Phí vận chuyển 3PL ({subOrderCount} đơn con)
            </span>
            <span className="whitespace-nowrap">{formatVnd(estShipping)}</span>
          </div>
          {totalStoreDiscount > 0 && (
            <div className="flex justify-between gap-2 text-emerald-600">
              <span>Ước tính giảm voucher quán</span>
              <span className="whitespace-nowrap">
                -{formatVnd(totalStoreDiscount)}
              </span>
            </div>
          )}
          {platformPreview !== null && (
            <div className="flex justify-between gap-2 text-emerald-600">
              <span>
                Ước tính giảm voucher sàn
                {platformPreview.discountType === "FREESHIP"
                  ? " (Freeship)"
                  : ""}
              </span>
              <span className="whitespace-nowrap">
                -{formatVnd(platformDiscount)}
              </span>
            </div>
          )}
          <div className="flex justify-between gap-2 border-t pt-2 text-base font-bold">
            <span>Ước tính tổng thanh toán</span>
            <span className="whitespace-nowrap text-orange-600">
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
          className="w-full gap-2 bg-orange-600 hover:bg-orange-700"
          disabled={!canSubmit || hasUnavailableItem || isCheckoutPending}
          onClick={onConfirmCheckout}
        >
          <CreditCard className="size-4" />
          {isCheckoutPending ? "Đang tạo đơn hàng..." : "Xác nhận đặt hàng"}
        </Button>
      </CardContent>
    </Card>
  )
}
