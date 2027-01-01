import { AlertTriangle, Store } from "lucide-react"

import { Button } from "@/components/ui/button"

export interface SuggestedStoreOption {
  store_id: string
  store_name: string
  store_address: string
  distance_km: number
}

export interface DeliveryDistanceInfo {
  store_id: string
  store_name: string
  store_address: string
  store_lat: number
  store_lng: number
  customer_address: string
  customer_lat: number
  customer_lng: number
  distance_km: number
  max_radius_km: number
  is_deliverable: boolean
  method: string
  message: string
  suggested_stores: SuggestedStoreOption[]
}

interface DeliveryDistanceCardProps {
  deliveryMode: "DELIVERY" | "PICKUP"
  distanceInfo?: DeliveryDistanceInfo
  errorMessage?: string | null
  onOpenBranchPicker: () => void
  onSwitchToPickup: () => void
  onSelectSuggestedBranch: (storeId: string) => void
  isSwitchingBranch?: boolean
}

/**
 * Only displays an inline warning banner when DELIVERY address is > 10 km
 * (or cannot be geocoded). When within <= 10 km, distance is shown compactly
 * next to the shipping fee.
 */
export function DeliveryDistanceCard({
  deliveryMode,
  distanceInfo,
  errorMessage,
  onOpenBranchPicker,
  onSwitchToPickup,
  onSelectSuggestedBranch,
  isSwitchingBranch = false,
}: DeliveryDistanceCardProps) {
  if (deliveryMode !== "DELIVERY") return null

  if (errorMessage) {
    return (
      <div className="flex items-start gap-2.5 rounded-xl border border-amber-400 bg-amber-50 p-3.5 text-xs text-amber-950">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
        <div>
          <p className="font-bold">Chưa xác định được tọa độ địa chỉ giao hàng</p>
          <p className="mt-0.5">{errorMessage}</p>
        </div>
      </div>
    )
  }

  if (!distanceInfo || distanceInfo.is_deliverable) {
    return null
  }

  return (
    <div className="space-y-3 rounded-2xl border border-red-400 bg-red-50 p-4 text-xs text-red-950 shadow-xs">
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 size-5 shrink-0 text-red-600" />
        <div className="space-y-1">
          <p className="text-sm font-extrabold text-red-800">
            Ngoài phạm vi giao hàng ({distanceInfo.distance_km.toFixed(1)} km &gt;
            10 km)
          </p>
          <p className="leading-relaxed font-medium text-red-900">
            {distanceInfo.message}
          </p>
        </div>
      </div>

      {distanceInfo.suggested_stores.length > 0 && (
        <div className="space-y-1.5 rounded-xl border border-red-200 bg-white p-2.5">
          <p className="text-[11px] font-bold text-[#241B18]">
            Chi nhánh UnoPizza gần địa chỉ của bạn hơn:
          </p>
          <div className="flex flex-wrap gap-2">
            {distanceInfo.suggested_stores.slice(0, 3).map((s) => (
              <Button
                key={s.store_id}
                type="button"
                size="sm"
                disabled={isSwitchingBranch}
                className="h-7 gap-1 bg-emerald-600 text-[11px] font-bold text-white hover:bg-emerald-700"
                onClick={() => onSelectSuggestedBranch(s.store_id)}
              >
                <Store className="size-3" />
                {s.store_name.replace(/^UnoPizza\s+/i, "")} (
                {s.distance_km.toFixed(1)} km)
              </Button>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-8 border-red-400 bg-white text-xs font-bold text-red-700 hover:bg-red-50"
          onClick={onOpenBranchPicker}
        >
          Đổi chi nhánh khác
        </Button>
        <Button
          type="button"
          size="sm"
          className="h-8 bg-[#241B18] text-xs font-bold text-white hover:bg-[#3A2B24]"
          onClick={onSwitchToPickup}
        >
          Chuyển sang Đến quán lấy (0đ ship)
        </Button>
      </div>
    </div>
  )
}
