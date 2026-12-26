import type { FulfillmentType, OrderStatus } from "@/client"

export function OrderStepper({
  status,
  fulfillmentType,
}: {
  status: OrderStatus
  fulfillmentType: FulfillmentType | null | undefined
}) {
  if (status === "CANCELLED") {
    return null
  }
  const isInstant = fulfillmentType === "INSTANT"
  const steps = [
    { key: "PENDING", label: "Chờ xác nhận" },
    {
      key: isInstant ? "PREPARING" : "PACKING",
      label: isInstant ? "Bếp đang nướng" : "Đang đóng gói",
    },
    {
      key: "DELIVERING",
      label: isInstant ? "Đang giao (AhaMove)" : "Đang giao (GHN)",
    },
    { key: "COMPLETED", label: "Hoàn tất" },
  ]
  const currentIdx = Math.max(
    0,
    steps.findIndex((s) => s.key === status),
  )

  return (
    <div
      data-testid="order-stepper"
      className="grid grid-cols-4 gap-2 rounded-md border bg-background/80 p-3"
    >
      {steps.map((step, idx) => {
        const reached = idx <= currentIdx
        const active = idx === currentIdx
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
                      ? "bg-orange-500"
                      : "bg-muted"
                }`}
              />
              <span
                className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                  reached
                    ? "bg-orange-600 text-white"
                    : "border bg-muted text-muted-foreground"
                } ${active ? "ring-2 ring-orange-300 ring-offset-1" : ""}`}
              >
                {idx + 1}
              </span>
              <div
                className={`h-0.5 flex-1 ${
                  idx === steps.length - 1
                    ? "bg-transparent"
                    : idx < currentIdx
                      ? "bg-orange-500"
                      : "bg-muted"
                }`}
              />
            </div>
            <span
              className={`mt-1.5 text-[11px] leading-tight ${
                reached
                  ? "font-semibold text-foreground"
                  : "text-muted-foreground"
              }`}
            >
              {step.label}
            </span>
          </div>
        )
      })}
    </div>
  )
}
