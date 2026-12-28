import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { CheckCircle2, HeadphonesIcon } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import { EngagementService } from "@/client"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { formatDateTime } from "@/lib/format"

export function AdminSupportTab() {
  const queryClient = useQueryClient()
  const [notes, setNotes] = useState<Record<string, string>>({})

  const ticketsQuery = useQuery({
    queryKey: ["admin-support-tickets"],
    queryFn: async () => (await EngagementService.listSupportTickets()).data,
  })

  const resolveMutation = useMutation({
    mutationFn: ({
      id,
      status,
      note,
    }: {
      id: string
      status: "IN_PROGRESS" | "RESOLVED" | "REJECTED"
      note: string
    }) =>
      EngagementService.resolveSupportTicket({
        path: { ticket_id: id },
        body: { status, resolution_note: note || undefined },
      }),
    onSuccess: () => {
      toast.success("Đã cập nhật xử lý khiếu nại!")
      queryClient.invalidateQueries({ queryKey: ["admin-support-tickets"] })
    },
  })

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <HeadphonesIcon className="size-4 text-red-600" />
          Hàng đợi Khiếu nại &amp; Hỗ trợ Khách hàng (
          {ticketsQuery.data?.count ?? 0})
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {(ticketsQuery.data?.data ?? []).length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            Hiện chưa có khiếu nại nào cần xử lý.
          </p>
        ) : (
          (ticketsQuery.data?.data ?? []).map((t) => (
            <div key={t.id} className="space-y-2.5 rounded-xl border p-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold">
                  <span>{t.issue_type}</span>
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
              <p className="text-muted-foreground">{t.description}</p>
              <p className="text-[11px] text-muted-foreground">
                Gửi lúc {formatDateTime(t.created_at)}
              </p>

              {t.status !== "RESOLVED" && t.status !== "REJECTED" && t.id && (
                <div className="flex flex-wrap gap-2 pt-1">
                  <Input
                    className="h-8 flex-1 text-xs"
                    placeholder="Nhập phản hồi / phương án đổi món hoặc hoàn tiền..."
                    value={notes[t.id] ?? ""}
                    onChange={(e) => {
                      const tid = t.id!
                      setNotes((p) => ({ ...p, [tid]: e.target.value }))
                    }}
                  />
                  <Button
                    size="sm"
                    className="h-8 gap-1 bg-emerald-600 text-xs text-white hover:bg-emerald-700"
                    disabled={resolveMutation.isPending}
                    onClick={() =>
                      resolveMutation.mutate({
                        id: t.id!,
                        status: "RESOLVED",
                        note:
                          notes[t.id!] ||
                          "CSKH đã xác nhận xử lý và gửi voucher/hoàn tiền hỗ trợ.",
                      })
                    }
                  >
                    <CheckCircle2 className="size-3.5" />
                    Hoàn tất xử lý
                  </Button>
                </div>
              )}
            </div>
          ))
        )}
      </CardContent>
    </Card>
  )
}
