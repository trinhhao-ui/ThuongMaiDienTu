import { Truck } from "lucide-react"

import type {
  CartItemPublic,
  CartType,
  ShippingQuoteResponse,
  VoucherPublic,
} from "@/client"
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
import { CARRIER_LABELS, formatEta, formatVnd } from "@/lib/format"

interface StoreSubOrderCardProps {
  storeId: string
  storeName: string
  items: CartItemPublic[]
  subtotal: number
  cartType: CartType
  quote: ShippingQuoteResponse | undefined
  distanceKm?: number
  isOutOfRange?: boolean
  voucherCode: string
  availableStoreVouchers: VoucherPublic[]
  isPreviewPending: boolean
  onChangeVoucherCode: (code: string) => void
  onPreviewVoucher: (shippingFee: number, codeOverride?: string) => void
}

export function StoreSubOrderCard({
  storeName,
  items,
  cartType,
  quote,
  distanceKm,
  isOutOfRange,
  voucherCode,
  availableStoreVouchers,
  isPreviewPending,
  onChangeVoucherCode,
  onPreviewVoucher,
}: StoreSubOrderCardProps) {
  const storeShipFee = quote?.shipping_fee ?? 25_000

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">{storeName}</CardTitle>
          <Badge
            variant="outline"
            className={
              isOutOfRange
                ? "gap-1 border-red-500 bg-red-50 text-red-700"
                : cartType === "INSTANT"
                  ? "gap-1 border-orange-400 text-orange-700 dark:text-orange-300"
                  : "gap-1 border-blue-400 text-blue-700 dark:text-blue-300"
            }
          >
            <Truck className="size-3.5" />
            {quote
              ? `${CARRIER_LABELS[quote.carrier] ?? quote.carrier}${distanceKm != null ? ` · ${distanceKm.toFixed(1)} km` : ""} · ${formatVnd(quote.shipping_fee)} · ${formatEta(quote.eta_minutes)}`
              : `Đang tính phí ship 3PL${distanceKm != null ? ` · ${distanceKm.toFixed(1)} km` : ""} · Ước tính ${formatVnd(storeShipFee)}`}
          </Badge>
        </div>
        {quote && (
          <CardDescription className="text-xs">
            {quote.breakdown}
          </CardDescription>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        {items.map((item) => (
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
              {item.is_available === false && (
                <Badge variant="destructive" className="mt-1 text-[10px]">
                  Ngưng bán / Hết hàng — vui lòng xóa khỏi giỏ
                </Badge>
              )}
              {item.selected_modifier_names &&
                item.selected_modifier_names.length > 0 && (
                  <p className="text-xs text-muted-foreground">
                    {item.selected_modifier_names.join(" · ")}
                  </p>
                )}
            </div>
            <span className="shrink-0 whitespace-nowrap font-semibold">
              {formatVnd(item.line_total)}
            </span>
          </div>
        ))}
        <div className="space-y-1.5 pt-2">
          <div className="flex items-center gap-2">
            <Input
              placeholder="Mã ưu đãi chi nhánh UnoPizza (nếu có)"
              value={voucherCode}
              onChange={(e) => onChangeVoucherCode(e.target.value)}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!voucherCode.trim() || isPreviewPending}
              onClick={() => onPreviewVoucher(storeShipFee)}
            >
              Kiểm tra
            </Button>
          </div>
          {availableStoreVouchers.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-xs text-muted-foreground">
              <span>Chọn nhanh mã ưu đãi chi nhánh:</span>
              {availableStoreVouchers.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  disabled={isPreviewPending}
                  onClick={() => {
                    onChangeVoucherCode(v.code)
                    onPreviewVoucher(storeShipFee, v.code)
                  }}
                  className="cursor-pointer rounded-full border border-orange-300 bg-orange-50 px-2.5 py-0.5 font-mono text-[11px] font-medium text-orange-700 transition hover:bg-orange-100 disabled:opacity-50 dark:border-orange-800 dark:bg-orange-950/50 dark:text-orange-300"
                >
                  {v.code}
                </button>
              ))}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
