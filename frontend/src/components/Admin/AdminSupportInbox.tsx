import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Bot,
  Headphones,
  ImagePlus,
  Loader2,
  MessageSquare,
  Package,
  Send,
  User,
  Wifi,
} from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"

import type {
  ChatMessageItem,
  SupportConversationData,
} from "@/components/Support/SupportChatWidget"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { getAuthHeaders } from "@/lib/api"
import { formatVnd } from "@/lib/format"

interface LinkedOrderSummary {
  id: string
  status: string
  total_amount: number
  delivery_mode: string
  recipient_name: string
  created_at: string
  item_summary: string
  store_names: string[]
}

interface AdminConvItem extends SupportConversationData {
  last_message_preview: string | null
  last_message_at: string
  order_summary: LinkedOrderSummary | null
}

const STATUS_LABELS: Record<string, { label: string; cls: string }> = {
  NEW: { label: "Mới tiếp nhận", cls: "bg-red-600 text-white" },
  IN_PROGRESS: { label: "Đang xử lý", cls: "bg-amber-500 text-stone-950" },
  WAITING_CUSTOMER: { label: "Chờ phản hồi khách", cls: "bg-blue-600 text-white" },
  RESOLVED: { label: "Đã giải quyết", cls: "bg-emerald-600 text-white" },
  CLOSED: { label: "Đã đóng", cls: "bg-stone-500 text-white" },
}

export function AdminSupportInbox() {
  const queryClient = useQueryClient()
  const [statusFilter, setStatusFilter] = useState<string>("")
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [replyText, setReplyText] = useState("")
  const [pendingImg, setPendingImg] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const [wsConnected, setWsConnected] = useState(false)
  const fileRef = useRef<HTMLInputElement | null>(null)
  const selectedIdRef = useRef<string | null>(null)
  selectedIdRef.current = selectedId

  // Real-time WebSocket connection to Admin Support Inbox (+ heartbeat & auto-reconnect)
  useEffect(() => {
    const token = localStorage.getItem("access_token")
    if (!token) return
    let ws: WebSocket | null = null
    let pingTimer: number | null = null
    let reconnectTimer: number | null = null
    let closed = false

    const connect = () => {
      if (closed) return
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:"
      const url = `${proto}//${window.location.host}/api/v1/support-chat/ws/admin?token=${encodeURIComponent(token)}`
      try {
        ws = new WebSocket(url)
      } catch {
        setWsConnected(false)
        return
      }
      ws.onopen = () => {
        setWsConnected(true)
        pingTimer = window.setInterval(() => {
          if (ws?.readyState === WebSocket.OPEN) {
            ws.send("ping")
          }
        }, 25_000)
      }
      ws.onmessage = (evt) => {
        if (evt.data === "pong") return
        queryClient.invalidateQueries({
          queryKey: ["admin-support-conversations"],
        })
        try {
          const parsed = JSON.parse(evt.data as string) as {
            conversation_id?: string
          }
          if (
            parsed.conversation_id &&
            parsed.conversation_id === selectedIdRef.current
          ) {
            queryClient.invalidateQueries({
              queryKey: ["admin-support-detail", parsed.conversation_id],
            })
          }
        } catch {
          if (selectedIdRef.current) {
            queryClient.invalidateQueries({
              queryKey: ["admin-support-detail", selectedIdRef.current],
            })
          }
        }
      }
      ws.onclose = () => {
        setWsConnected(false)
        if (pingTimer !== null) {
          window.clearInterval(pingTimer)
          pingTimer = null
        }
        if (!closed) {
          reconnectTimer = window.setTimeout(connect, 4000)
        }
      }
      ws.onerror = () => {
        ws?.close()
      }
    }

    connect()
    return () => {
      closed = true
      if (pingTimer !== null) window.clearInterval(pingTimer)
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer)
      ws?.close()
    }
  }, [queryClient])

  // Real live staff presence heartbeat while Admin/Staff is viewing the Support Center
  useEffect(() => {
    const ping = () => {
      fetch("/api/v1/support-chat/staff/heartbeat", {
        method: "POST",
        headers: getAuthHeaders(),
      }).catch(() => {})
    }
    ping()
    const timer = window.setInterval(ping, 30_000)
    return () => window.clearInterval(timer)
  }, [])

  const listQuery = useQuery<{
    data: AdminConvItem[]
    count: number
    total_unread_staff: number
  }>({
    queryKey: ["admin-support-conversations", statusFilter],
    queryFn: async () => {
      const qs = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : ""
      const res = await fetch(`/api/v1/support-chat/admin/conversations${qs}`, {
        headers: getAuthHeaders(),
      })
      if (!res.ok) throw new Error("Không tải được hộp thư hỗ trợ")
      return await res.json()
    },
    refetchInterval: wsConnected ? 30_000 : 5000,
  })

  const detailQuery = useQuery<AdminConvItem | null>({
    queryKey: ["admin-support-detail", selectedId],
    enabled: Boolean(selectedId),
    queryFn: async () => {
      if (!selectedId) return null
      const res = await fetch(
        `/api/v1/support-chat/conversations/${selectedId}`,
        { headers: getAuthHeaders() },
      )
      if (!res.ok) return null
      return (await res.json()) as AdminConvItem
    },
    refetchInterval: wsConnected ? 20_000 : 3500,
  })

  // Mark read when staff opens a conversation with unread customer messages
  useEffect(() => {
    if (selectedId && (detailQuery.data?.unread_by_staff ?? 0) > 0) {
      fetch(`/api/v1/support-chat/conversations/${selectedId}/read`, {
        method: "POST",
        headers: getAuthHeaders(),
      }).then(() => {
        queryClient.invalidateQueries({ queryKey: ["admin-support-conversations"] })
      })
    }
  }, [selectedId, detailQuery.data?.unread_by_staff, queryClient])

  const replyMutation = useMutation({
    mutationFn: async () => {
      if (!selectedId) throw new Error("Chưa chọn hội thoại")
      const res = await fetch(
        `/api/v1/support-chat/admin/conversations/${selectedId}/reply`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", ...getAuthHeaders() },
          body: JSON.stringify({
            content: replyText.trim() || "[Hình ảnh đính kèm]",
            image_url: pendingImg,
          }),
        },
      )
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.detail || "Gửi phản hồi thất bại")
      }
      return (await res.json()) as ChatMessageItem
    },
    onSuccess: () => {
      setReplyText("")
      setPendingImg(null)
      queryClient.invalidateQueries({ queryKey: ["admin-support-detail", selectedId] })
      queryClient.invalidateQueries({ queryKey: ["admin-support-conversations"] })
    },
    onError: (err: Error) => toast.error(err.message),
  })

  const updateStatusMutation = useMutation({
    mutationFn: async (nextStatus: string) => {
      if (!selectedId) return
      const res = await fetch(
        `/api/v1/support-chat/admin/conversations/${selectedId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json", ...getAuthHeaders() },
          body: JSON.stringify({ status: nextStatus }),
        },
      )
      if (!res.ok) throw new Error("Cập nhật trạng thái thất bại")
      return await res.json()
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-support-detail", selectedId] })
      queryClient.invalidateQueries({ queryKey: ["admin-support-conversations"] })
      toast.success("Đã cập nhật trạng thái hội thoại")
    },
  })

  const handleImageUpload = async (file: File | undefined) => {
    if (!file) return
    setUploading(true)
    try {
      const fd = new FormData()
      fd.append("file", file)
      const res = await fetch("/api/v1/support-chat/upload", {
        method: "POST",
        headers: getAuthHeaders(),
        body: fd,
      })
      if (!res.ok) throw new Error("Tải ảnh thất bại")
      const data = (await res.json()) as { url: string }
      setPendingImg(data.url)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Tải ảnh thất bại")
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ""
    }
  }

  const convs = listQuery.data?.data ?? []
  const active = detailQuery.data

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h2 className="flex items-center gap-2 text-xl font-bold">
            <MessageSquare className="size-5 text-red-600" />
            Trung tâm Hỗ trợ Trực tuyến (Live Chat &amp; AI Handoff)
          </h2>
          <Badge
            className={
              wsConnected
                ? "gap-1 bg-emerald-600 text-white"
                : "gap-1 bg-amber-500 text-stone-950"
            }
          >
            <Wifi className="size-3" />
            {wsConnected
              ? "Trực tuyến Realtime (WebSocket)"
              : "Đang đồng bộ CSKH (Polling)"}
          </Badge>
          {(listQuery.data?.total_unread_staff ?? 0) > 0 && (
            <Badge className="bg-red-600 text-white">
              {listQuery.data?.total_unread_staff} tin chưa đọc
            </Badge>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {[
            { val: "", label: "Tất cả" },
            { val: "NEW", label: "Mới tiếp nhận" },
            { val: "IN_PROGRESS", label: "Đang xử lý" },
            { val: "WAITING_CUSTOMER", label: "Chờ khách" },
            { val: "RESOLVED", label: "Đã giải quyết" },
            { val: "CLOSED", label: "Đã đóng" },
          ].map((f) => (
            <Button
              key={f.val || "ALL"}
              size="sm"
              variant={statusFilter === f.val ? "default" : "outline"}
              className={
                statusFilter === f.val
                  ? "bg-red-600 text-white hover:bg-red-700"
                  : ""
              }
              onClick={() => setStatusFilter(f.val)}
            >
              {f.label}
            </Button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        {/* Left: Conversation List */}
        <Card className="lg:col-span-4">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">
              Danh sách hội thoại ({convs.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="max-h-[560px] space-y-2 overflow-y-auto p-3 pt-0">
            {convs.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                Chưa có cuộc hội thoại nào.
              </p>
            ) : (
              convs.map((c) => {
                const st = STATUS_LABELS[c.status] ?? {
                  label: c.status,
                  cls: "bg-muted",
                }
                const isSelected = selectedId === c.id
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedId(c.id)}
                    className={`w-full rounded-xl border p-3 text-left transition ${
                      isSelected
                        ? "border-red-500 bg-red-50/70 shadow-xs dark:bg-red-950/30"
                        : "hover:bg-muted/60"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-bold">
                        {c.customer_name}
                      </span>
                      {c.unread_by_staff > 0 && (
                        <Badge className="bg-red-600 px-1.5 py-0 text-[11px] text-white">
                          {c.unread_by_staff}
                        </Badge>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <Badge className={`text-[10.5px] ${st.cls}`}>{st.label}</Badge>
                      <Badge variant="outline" className="text-[10.5px]">
                        {c.mode === "STAFF" ? "Nhân viên" : "AI"}
                      </Badge>
                      {c.order_id && (
                        <Badge variant="secondary" className="text-[10.5px]">
                          #{c.order_id.slice(0, 8).toUpperCase()}
                        </Badge>
                      )}
                    </div>
                    <p className="mt-1.5 line-clamp-1 text-xs text-muted-foreground">
                      {c.last_message_preview || "Chưa có tin nhắn"}
                    </p>
                  </button>
                )
              })
            )}
          </CardContent>
        </Card>

        {/* Right: Active Conversation Thread */}
        <Card className="flex flex-col lg:col-span-8">
          {!active ? (
            <div className="flex h-[560px] flex-col items-center justify-center gap-2 text-muted-foreground">
              <Headphones className="size-10 opacity-40" />
              <p className="text-sm font-medium">
                Chọn một cuộc hội thoại bên trái để xem lịch sử và phản hồi khách hàng.
              </p>
            </div>
          ) : (
            <>
              <CardHeader className="border-b pb-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <User className="size-4 text-red-600" />
                      {active.customer_name}
                      {active.customer_phone && (
                        <span className="text-xs font-normal text-muted-foreground">
                          · {active.customer_phone}
                        </span>
                      )}
                    </CardTitle>
                    {active.assigned_staff_name && (
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Phụ trách: <strong>{active.assigned_staff_name}</strong>
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        "IN_PROGRESS",
                        "WAITING_CUSTOMER",
                        "RESOLVED",
                        "CLOSED",
                      ] as const
                    ).map((st) => (
                      <Button
                        key={st}
                        size="sm"
                        variant={active.status === st ? "default" : "outline"}
                        className={
                          active.status === st
                            ? "h-8 bg-red-600 text-xs text-white hover:bg-red-700"
                            : "h-8 text-xs"
                        }
                        onClick={() => updateStatusMutation.mutate(st)}
                      >
                        {STATUS_LABELS[st].label}
                      </Button>
                    ))}
                  </div>
                </div>

                {/* Linked Order Context Card */}
                {active.order_summary && (
                  <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs dark:border-amber-900/40 dark:bg-stone-900">
                    <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
                      <span className="flex items-center gap-1.5 text-red-700 dark:text-red-400">
                        <Package className="size-3.5" />
                        Đơn hàng #{active.order_summary.id.slice(0, 8).toUpperCase()}
                      </span>
                      <span>
                        {formatVnd(active.order_summary.total_amount)} ·{" "}
                        {active.order_summary.status}
                      </span>
                    </div>
                    <p className="mt-1 text-muted-foreground">
                      Món: {active.order_summary.item_summary}
                    </p>
                    {active.order_summary.store_names.length > 0 && (
                      <p className="text-muted-foreground">
                        Chi nhánh: {active.order_summary.store_names.join(", ")}
                      </p>
                    )}
                  </div>
                )}
              </CardHeader>

              <CardContent className="flex h-[430px] flex-col p-0">
                <div className="flex-1 space-y-3 overflow-y-auto p-4">
                  {(active.messages ?? []).map((m) => {
                    const isStaff = m.sender_role === "STAFF"
                    const isSystem = m.sender_role === "SYSTEM"
                    if (isSystem) {
                      return (
                        <div
                          key={m.id}
                          className="mx-auto max-w-[90%] rounded-lg bg-amber-50 px-3 py-1.5 text-center text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
                        >
                          {m.content}
                        </div>
                      )
                    }
                    return (
                      <div
                        key={m.id}
                        className={`flex gap-2 ${isStaff ? "justify-end" : "justify-start"}`}
                      >
                        {!isStaff && (
                          <div className="mt-1 flex size-7 shrink-0 items-center justify-center rounded-full bg-stone-200 dark:bg-stone-800">
                            {m.sender_role === "AI" ? (
                              <Bot className="size-4 text-red-600" />
                            ) : (
                              <User className="size-4" />
                            )}
                          </div>
                        )}
                        <div
                          className={`max-w-[78%] space-y-1 rounded-2xl px-3.5 py-2 text-sm ${
                            isStaff
                              ? "rounded-br-sm bg-red-600 text-white"
                              : "rounded-bl-sm border bg-muted/60"
                          }`}
                        >
                          <p className="text-[11px] font-bold opacity-80">
                            {m.sender_name} ({m.sender_role})
                          </p>
                          {m.image_url && (
                            <a href={m.image_url} target="_blank" rel="noreferrer">
                              <img
                                src={m.image_url}
                                alt="Đính kèm"
                                className="max-h-48 rounded-lg object-cover"
                              />
                            </a>
                          )}
                          <p className="whitespace-pre-wrap">{m.content}</p>
                        </div>
                      </div>
                    )
                  })}
                </div>

                {pendingImg && (
                  <div className="flex items-center justify-between border-t bg-muted/40 px-4 py-1.5 text-xs">
                    <span>Ảnh đính kèm sẵn sàng gửi</span>
                    <button
                      type="button"
                      className="text-red-600 underline"
                      onClick={() => setPendingImg(null)}
                    >
                      Xóa
                    </button>
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (!replyText.trim() && !pendingImg) return
                    replyMutation.mutate()
                  }}
                  className="flex items-center gap-2 border-t p-3"
                >
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleImageUpload(e.target.files?.[0])}
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    disabled={uploading}
                    onClick={() => fileRef.current?.click()}
                  >
                    {uploading ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : (
                      <ImagePlus className="size-4" />
                    )}
                  </Button>
                  <Input
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Nhập câu trả lời trực tiếp cho khách hàng..."
                    className="flex-1"
                  />
                  <Button
                    type="submit"
                    disabled={
                      replyMutation.isPending || (!replyText.trim() && !pendingImg)
                    }
                    className="gap-1.5 bg-red-600 font-bold text-white hover:bg-red-700"
                  >
                    <Send className="size-4" />
                    Gửi
                  </Button>
                </form>
              </CardContent>
            </>
          )}
        </Card>
      </div>
    </div>
  )
}
