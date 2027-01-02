import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  CheckCircle2,
  Gift,
  HeadphonesIcon,
  RefreshCw,
  TicketPercent,
} from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import { EngagementService } from "@/client"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { formatDateTime, formatVnd } from "@/lib/format"

const VOUCHER_PRESETS = [30_000, 50_000, 100_000, 150_000]

export function AdminSupportTab({
  canGrantVoucher = false,
  maxVoucherAmount = 100_000,
}: {
  canGrantVoucher?: boolean
  maxVoucherAmount?: number
}) {
  const queryClient = useQueryClient()
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [grantVoucherById, setGrantVoucherById] = useState<
    Record<string, boolean>
  >({})
  const [voucherAmountById, setVoucherAmountById] = useState<
    Record<string, number>
  >({})
  const allowedPresets = VOUCHER_PRESETS.filter((a) => a <= maxVoucherAmount)

  const ticketsQuery = useQuery({
    queryKey: ["admin-support-tickets"],
    queryFn: async () => (await EngagementService.listSupportTickets()).data,
    refetchInterval: 10_000,
  })

  const resolveMutation = useMutation({
    mutationFn: async (vars: {
      id: string
      status: "IN_PROGRESS" | "RESOLVED" | "REJECTED"
      note: string
      grantVoucher: boolean
      voucherAmount: number
    }) => {
      const token = localStorage.getItem("access_token") || ""
      const res = await fetch(`/api/v1/admin/support/tickets/${vars.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          status: vars.status,
          resolution_note: vars.note || undefined,
          grant_voucher: vars.grantVoucher,
          voucher_discount_amount: vars.grantVoucher
            ? vars.voucherAmount
            : undefined,
          voucher_min_order: 0,
          voucher_valid_days: 30,
        }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err?.detail || "Cập nhật xử lý thất bại")
      }
      return res.json() as Promise<{ resolution_note?: string | null }>
    },
    onSuccess: (updated, vars) => {
      toast.success(
        vars.grantVoucher
          ? `Đã hoàn tất & tặng Voucher ${formatVnd(vars.voucherAmount)} cho khách!`
          : "Đã cập nhật xử lý khiếu nại!",
      )
      if (updated?.resolution_note?.includes("SORRY")) {
        queryClient.invalidateQueries({ queryKey: ["admin-vouchers"] })
      }
      queryClient.invalidateQueries({ queryKey: ["admin-support-tickets"] })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <HeadphonesIcon className="size-4 text-red-600" />
          Hỗ trợ &amp; Khiếu nại CSKH (
          {ticketsQuery.data?.count ?? 0})
        </CardTitle>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-8 gap-1.5 text-xs"
          onClick={() => ticketsQuery.refetch()}
        >
          <RefreshCw className="size-3.5" />
          Làm mới
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        {(ticketsQuery.data?.data ?? []).length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Hiện chưa có khiếu nại hoặc tin nhắn liên hệ nào.
          </p>
        ) : (
          (ticketsQuery.data?.data ?? []).map((t) => {
            const raw = t as unknown as {
              guest_name?: string | null
              guest_phone?: string | null
              guest_email?: string | null
              channel?: string | null
              branch_name?: string | null
            }
            return (
            <div key={t.id} className="space-y-2.5 rounded-xl border p-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 font-bold">
                  <span>{t.issue_type}</span>
                  {raw.channel && (
                    <Badge variant="secondary" className="text-[11px]">
                      {raw.channel === "CONTACT_FORM"
                        ? "Form Liên hệ"
                        : raw.channel}
                    </Badge>
                  )}
                  {raw.branch_name && (
                    <Badge variant="outline" className="text-[11px]">
                      {raw.branch_name}
                    </Badge>
                  )}
                  {t.order_code && (
                    <Badge variant="outline" className="font-mono text-xs">
                      {t.order_code}
                    </Badge>
                  )}
                </div>
                <Badge
                  className={
                    t.status === "RESOLVED"
                      ? "bg-emerald-600 text-white"
                      : "bg-amber-500 text-stone-950"
                  }
                >
                  {t.status}
                </Badge>
              </div>
              {(raw.guest_name || raw.guest_phone || raw.guest_email) && (
                <p className="text-xs font-medium text-[#241B18]">
                  Khách gửi:{" "}
                  <strong>{raw.guest_name || "Khách hàng"}</strong>
                  {raw.guest_phone ? ` · SĐT: ${raw.guest_phone}` : ""}
                  {raw.guest_email ? ` · Email: ${raw.guest_email}` : ""}
                </p>
              )}
              <p className="text-muted-foreground">{t.description}</p>
              {t.resolution_note && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-xs text-emerald-900">
                  <strong>Phản hồi &amp; xử lý CSKH:</strong>{" "}
                  {t.resolution_note}
                </div>
              )}
              <p className="text-[11px] text-muted-foreground">
                Gửi lúc {formatDateTime(t.created_at)}
              </p>

              {t.status !== "RESOLVED" && t.status !== "REJECTED" && t.id && (
                <div className="space-y-2.5 rounded-xl border border-[#E6D8C5] bg-[#FAF4EC]/70 p-3">
                  {/* Tặng Voucher xin lỗi (chỉ ADMIN hoặc STORE_MANAGER theo mức trần) */}
                  {canGrantVoucher && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-[#8D2525]">
                      <input
                        type="checkbox"
                        checked={Boolean(grantVoucherById[t.id])}
                        onChange={(e) => {
                          const tid = t.id!
                          setGrantVoucherById((p) => ({
                            ...p,
                            [tid]: e.target.checked,
                          }))
                          if (e.target.checked && !voucherAmountById[tid]) {
                            setVoucherAmountById((p) => ({
                              ...p,
                              [tid]: Math.min(50_000, maxVoucherAmount),
                            }))
                          }
                        }}
                        className="size-4 accent-[#D9362B]"
                      />
                      <Gift className="size-3.5 text-[#D9362B]" />
                      Tặng Voucher xin lỗi (tối đa {formatVnd(maxVoucherAmount)})
                    </label>
                    {grantVoucherById[t.id] && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {allowedPresets.map((amt) => {
                          const active =
                            (voucherAmountById[t.id!] ?? 50_000) === amt
                          return (
                            <button
                              key={amt}
                              type="button"
                              onClick={() =>
                                setVoucherAmountById((p) => ({
                                  ...p,
                                  [t.id!]: amt,
                                }))
                              }
                              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition ${
                                active
                                  ? "border-[#D9362B] bg-[#D9362B] text-white"
                                  : "border-stone-300 bg-white text-stone-700 hover:border-[#D9362B]"
                              }`}
                            >
                              {formatVnd(amt)}
                            </button>
                          )
                        })}
                        <Input
                          type="number"
                          min={10000}
                          max={maxVoucherAmount}
                          step={5000}
                          className="h-7 w-24 bg-white text-xs"
                          value={voucherAmountById[t.id] ?? 50_000}
                          onChange={(e) =>
                            setVoucherAmountById((p) => ({
                              ...p,
                              [t.id!]: Math.max(
                                10_000,
                                Math.min(
                                  maxVoucherAmount,
                                  Number(e.target.value) || 10_000,
                                ),
                              ),
                            }))
                          }
                        />
                      </div>
                    )}
                  </div>
                  )}

                  <div className="flex flex-wrap gap-2">
                    <Input
                      className="h-8 flex-1 bg-white text-xs"
                      placeholder="Nhập phản hồi / lời xin lỗi / phương án đổi món..."
                      value={notes[t.id] ?? ""}
                      onChange={(e) => {
                        const tid = t.id!
                        setNotes((p) => ({ ...p, [tid]: e.target.value }))
                      }}
                    />
                    <Button
                      size="sm"
                      className={
                        grantVoucherById[t.id]
                          ? "h-8 gap-1.5 bg-[#D9362B] text-xs font-bold text-white hover:bg-[#922820]"
                          : "h-8 gap-1.5 bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-700"
                      }
                      disabled={resolveMutation.isPending}
                      onClick={() =>
                        resolveMutation.mutate({
                          id: t.id!,
                          status: "RESOLVED",
                          note:
                            notes[t.id!] ||
                            "UnoPizza thành thật xin lỗi về sự cố sản phẩm và đã tiếp nhận xử lý cho quý khách.",
                          grantVoucher: Boolean(grantVoucherById[t.id!]),
                          voucherAmount: voucherAmountById[t.id!] ?? 50_000,
                        })
                      }
                    >
                      {grantVoucherById[t.id] ? (
                        <>
                          <TicketPercent className="size-3.5" />
                          Hoàn tất &amp; Tặng Voucher
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="size-3.5" />
                          Hoàn tất xử lý
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              )}
            </div>
            )
          })
        )}
      </CardContent>
    </Card>
  )
}
