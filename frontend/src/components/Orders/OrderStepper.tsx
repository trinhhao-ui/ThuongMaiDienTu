import { Check, Clock } from "lucide-react"

import type {
  FulfillmentType,
  OrderStatus,
  OrderStatusHistoryPublic,
} from "@/client"
import { PIZZA_TRACKER_STAGES } from "@/lib/categories"

function inferStageFromStatus(status: OrderStatus): string {
  if (status === "PENDING") return "PENDING"
  if (status === "PREPARING" || status === "PACKING") return "MAKING"
  if (status === "DISPATCHING") return "READY"
  if (status === "DELIVERING") return "DELIVERING"
  if (status === "COMPLETED") return "COMPLETED"
  return "CANCELLED"
}

export function OrderStepper({
  status,
  trackerStage,
  statusHistory = [],
}: {
  status: OrderStatus
  trackerStage?: string | null
  fulfillmentType?: FulfillmentType | null
  statusHistory?: OrderStatusHistoryPublic[]
}) {
  if (status === "CANCELLED" || trackerStage === "CANCELLED") {
    return null
  }

  const effectiveStage = trackerStage || inferStageFromStatus(status)
  const currentIdx = Math.max(
    0,
    PIZZA_TRACKER_STAGES.findIndex((s) => s.key === effectiveStage),
  )

  // Map latest timestamp per stage from real order_status_history
  const timeByStage: Record<string, string> = {}
  for (const h of statusHistory) {
    timeByStage[h.tracker_stage] = new Date(h.created_at).toLocaleTimeString(
      "vi-VN",
      { hour: "2-digit", minute: "2-digit" },
    )
  }

  return (
    <div
      data-testid="order-stepper"
      className="space-y-3 rounded-xl border border-red-200/70 bg-gradient-to-br from-amber-50/50 via-background to-red-50/30 p-4 dark:border-red-950/60 dark:from-stone-900"
    >
      {/* 8-Step Horizontal Progress Bar */}
      <div className="grid grid-cols-4 gap-y-4 sm:grid-cols-8">
        {PIZZA_TRACKER_STAGES.map((step, idx) => {
          const reached = idx <= currentIdx
          const active = idx === currentIdx
          const stageTime = timeByStage[step.key]
          return (
            <div
              key={step.key}
              className="flex flex-col items-center text-center"
            >
              <div className="flex w-full items-center">
                <div
                  className={`h-0.5 flex-1 ${
                    idx === 0
                      ? "bg-transparent"
                      : reached
                        ? "bg-red-600"
                        : "bg-muted"
                  }`}
                />
                <span
                  className={`flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold transition ${
                    reached
                      ? "bg-red-600 text-white shadow-sm"
                      : "border bg-muted text-muted-foreground"
                  } ${active ? "ring-2 ring-red-400 ring-offset-2" : ""}`}
                >
                  {idx < currentIdx ? <Check className="size-3.5" /> : idx + 1}
                </span>
                <div
                  className={`h-0.5 flex-1 ${
                    idx === PIZZA_TRACKER_STAGES.length - 1
                      ? "bg-transparent"
                      : idx < currentIdx
                        ? "bg-red-600"
                        : "bg-muted"
                  }`}
                />
              </div>
              <span
                className={`mt-1.5 px-0.5 text-[10px] leading-tight sm:text-[11px] ${
                  active
                    ? "font-bold text-red-700 dark:text-red-400"
                    : reached
                      ? "font-semibold text-foreground"
                      : "text-muted-foreground"
                }`}
              >
                {step.shortLabel}
              </span>
              {stageTime && (
                <span className="mt-0.5 text-[10px] text-muted-foreground">
                  {stageTime}
                </span>
              )}
            </div>
          )
        })}
      </div>

      {/* Real Chronological History Log */}
      {statusHistory.length > 0 && (
        <div className="space-y-1 border-t pt-2.5 text-xs">
          <p className="flex items-center gap-1 font-semibold text-muted-foreground">
            <Clock className="size-3" />
            Lịch sử cập nhật trạng thái:
          </p>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {statusHistory.map((h) => (
              <span key={h.id} className="text-muted-foreground">
                <strong className="text-foreground">
                  {new Date(h.created_at).toLocaleTimeString("vi-VN", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </strong>{" "}
                — {h.note || h.tracker_stage}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
