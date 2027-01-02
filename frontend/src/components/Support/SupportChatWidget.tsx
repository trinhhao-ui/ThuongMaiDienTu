import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Bot,
  Headphones,
  ImagePlus,
  Loader2,
  MessageCircle,
  Package,
  Send,
  Sparkles,
  UserCheck,
  Wifi,
  WifiOff,
  X,
} from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { isLoggedIn } from "@/hooks/useAuth"
import { getAuthHeaders } from "@/lib/api"

export interface ChatMessageItem {
  id: string
  conversation_id: string
  sender_role: "CUSTOMER" | "AI" | "STAFF" | "SYSTEM"
  sender_id: string | null
  sender_name: string
  content: string
  image_url: string | null
  is_read: boolean
  created_at: string
}

export interface SupportConversationData {
  id: string
  user_id: string | null
  customer_name: string
  customer_phone: string | null
  customer_email: string | null
  guest_token: string | null
  order_id: string | null
  mode: "AI" | "STAFF"
  status: string
  assigned_staff_name: string | null
  unread_by_customer: number
  unread_by_staff: number
  messages: ChatMessageItem[]
}

interface PresenceData {
  staff_online: boolean
  online_count: number
  ai_is_demo_mode: boolean
  ai_provider: string
}

export interface OpenSupportChatDetail {
  mode?: "AI" | "STAFF"
  orderId?: string
  initialMessage?: string
}

export function openSupportChat(detail?: OpenSupportChatDetail) {
  window.dispatchEvent(
    new CustomEvent<OpenSupportChatDetail>("unopizza:open-support-chat", {
      detail: detail ?? {},
    }),
  )
}

const STORAGE_CONV_KEY = "unopizza_support_conv_v1"

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString("vi-VN", {
      hour: "2-digit",
      minute: "2-digit",
    })
  } catch {
    return ""
  }
}

export function SupportChatWidget() {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [activeTab, setActiveTab] = useState<"AI" | "STAFF">("AI")
  const [convId, setConvId] = useState<string | null>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_CONV_KEY) || "null")
      return saved?.id ?? null
    } catch {
      return null
    }
  })
  const [guestToken, setGuestToken] = useState<string | null>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_CONV_KEY) || "null")
      return saved?.guestToken ?? null
    } catch {
      return null
    }
  })
  const [guestName, setGuestName] = useState("")
  const [guestPhone, setGuestPhone] = useState("")
  const [inputText, setInputText] = useState("")
  const [pendingImageUrl, setPendingImageUrl] = useState<string | null>(null)
  const [uploadingImage, setUploadingImage] = useState(false)
  const [suggestHandoff, setSuggestHandoff] = useState(false)
  const [pendingOrderId, setPendingOrderId] = useState<string | null>(null)
  const scrollEndRef = useRef<HTMLDivElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const loggedIn = isLoggedIn()

  const presenceQuery = useQuery<PresenceData>({
    queryKey: ["support-presence"],
    queryFn: async () => {
      const res = await fetch("/api/v1/support-chat/presence")
      if (!res.ok) {
        return {
          staff_online: false,
          online_count: 0,
          ai_is_demo_mode: true,
          ai_provider: "Demo",
        }
      }
      return (await res.json()) as PresenceData
    },
    refetchInterval: 25_000,
  })

  const convQuery = useQuery<SupportConversationData | null>({
    queryKey: ["support-conversation", convId, guestToken],
    enabled: Boolean(convId),
    queryFn: async () => {
      if (!convId) return null
      const qs = guestToken
        ? `?guest_token=${encodeURIComponent(guestToken)}`
        : ""
      const res = await fetch(
        `/api/v1/support-chat/conversations/${convId}${qs}`,
        { headers: getAuthHeaders() },
      )
      if (!res.ok) {
        if (res.status === 403 || res.status === 404) {
          localStorage.removeItem(STORAGE_CONV_KEY)
          setConvId(null)
          setGuestToken(null)
        }
        return null
      }
      return (await res.json()) as SupportConversationData
    },
    refetchInterval: open ? 4000 : 12_000,
  })

  // Real-time WebSocket connection for instant Staff replies
  useEffect(() => {
    if (!convId) return
    const proto = window.location.protocol === "https:" ? "wss" : "ws"
    const wsParams = new URLSearchParams()
    const accessToken = localStorage.getItem("access_token")
    if (accessToken) wsParams.set("token", accessToken)
    if (guestToken) wsParams.set("guest_token", guestToken)
    const qs = wsParams.toString() ? `?${wsParams.toString()}` : ""
    const wsUrl = `${proto}://${window.location.host}/api/v1/support-chat/ws/${convId}${qs}`
    let ws: WebSocket | null = null
    let pingTimer: number | null = null
    try {
      ws = new WebSocket(wsUrl)
      ws.onopen = () => {
        pingTimer = window.setInterval(() => {
          if (ws && ws.readyState === WebSocket.OPEN) ws.send("ping")
        }, 25_000)
      }
      ws.onmessage = (ev) => {
        if (ev.data === "pong") return
        queryClient.invalidateQueries({
          queryKey: ["support-conversation", convId, guestToken],
        })
      }
    } catch {
      // Polling fallback handles updates gracefully
    }
    return () => {
      if (pingTimer) window.clearInterval(pingTimer)
      ws?.close()
    }
  }, [convId, guestToken, queryClient])

  // Auto-scroll to newest message
  const messageCount = convQuery.data?.messages?.length ?? 0
  useEffect(() => {
    if (open && messageCount >= 0) {
      scrollEndRef.current?.scrollIntoView({ behavior: "smooth" })
    }
  }, [open, messageCount])

  // Mark messages read when customer opens chat with unread staff replies
  useEffect(() => {
    if (open && convId && (convQuery.data?.unread_by_customer ?? 0) > 0) {
      const qs = guestToken
        ? `?guest_token=${encodeURIComponent(guestToken)}`
        : ""
      fetch(`/api/v1/support-chat/conversations/${convId}/read${qs}`, {
        method: "POST",
        headers: getAuthHeaders(),
      }).then(() => {
        queryClient.invalidateQueries({
          queryKey: ["support-conversation", convId, guestToken],
        })
      })
    }
  }, [open, convId, guestToken, convQuery.data?.unread_by_customer, queryClient])

  const createConvMutation = useMutation({
    mutationFn: async (payload: {
      mode: "AI" | "STAFF"
      orderId?: string | null
      initialMessage?: string
      gName?: string
      gPhone?: string
    }) => {
      const res = await fetch("/api/v1/support-chat/conversations", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify({
          mode: payload.mode,
          order_id: payload.orderId || null,
          guest_name: payload.gName || undefined,
          guest_phone: payload.gPhone || undefined,
          initial_message: payload.initialMessage || undefined,
        }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.detail || "Không thể khởi tạo phiên hỗ trợ")
      }
      return (await res.json()) as SupportConversationData
    },
    onSuccess: (data) => {
      setConvId(data.id)
      setGuestToken(data.guest_token)
      setActiveTab(data.mode)
      setPendingOrderId(null)
      localStorage.setItem(
        STORAGE_CONV_KEY,
        JSON.stringify({ id: data.id, guestToken: data.guest_token }),
      )
      queryClient.setQueryData(
        ["support-conversation", data.id, data.guest_token],
        data,
      )
    },
    onError: (err: Error) => toast.error(err.message),
  })

  const sendMsgMutation = useMutation({
    mutationFn: async (payload: {
      targetConvId: string
      targetGuestToken: string | null
      content: string
      imageUrl?: string | null
    }) => {
      const res = await fetch(
        `/api/v1/support-chat/conversations/${payload.targetConvId}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", ...getAuthHeaders() },
          body: JSON.stringify({
            content: payload.content,
            image_url: payload.imageUrl || null,
            guest_token: payload.targetGuestToken || null,
          }),
        },
      )
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.detail || "Không thể gửi tin nhắn")
      }
      return (await res.json()) as {
        suggest_handoff: boolean
        staff_online: boolean
      }
    },
    onSuccess: (data) => {
      setInputText("")
      setPendingImageUrl(null)
      if (data.suggest_handoff) setSuggestHandoff(true)
      queryClient.invalidateQueries({
        queryKey: ["support-conversation", convId, guestToken],
      })
    },
    onError: (err: Error) => toast.error(err.message),
  })

  const handoffMutation = useMutation({
    mutationFn: async () => {
      if (!convId) {
        return createConvMutation.mutateAsync({
          mode: "STAFF",
          orderId: pendingOrderId,
          gName: guestName,
          gPhone: guestPhone,
        })
      }
      const params = new URLSearchParams()
      if (guestToken) params.set("guest_token", guestToken)
      if (!loggedIn && guestName.trim()) params.set("guest_name", guestName.trim())
      if (!loggedIn && guestPhone.trim()) params.set("guest_phone", guestPhone.trim())
      const res = await fetch(
        `/api/v1/support-chat/conversations/${convId}/handoff?${params.toString()}`,
        { method: "POST", headers: getAuthHeaders() },
      )
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.detail || "Không thể chuyển sang nhân viên")
      }
      return (await res.json()) as SupportConversationData
    },
    onSuccess: (data) => {
      setActiveTab("STAFF")
      setSuggestHandoff(false)
      if (data?.id) {
        queryClient.setQueryData(
          ["support-conversation", data.id, guestToken],
          data,
        )
      }
      toast.success("Đã chuyển hội thoại kèm toàn bộ lịch sử cho nhân viên hỗ trợ!")
    },
    onError: (err: Error) => toast.error(err.message),
  })

  const createConvMutateRef = useRef(createConvMutation.mutate)
  createConvMutateRef.current = createConvMutation.mutate
  const handoffMutateRef = useRef(handoffMutation.mutate)
  handoffMutateRef.current = handoffMutation.mutate
  const convIdRef = useRef(convId)
  convIdRef.current = convId
  const convModeRef = useRef(convQuery.data?.mode)
  convModeRef.current = convQuery.data?.mode
  const hasAutoInitRef = useRef(false)

  // Listen to global open-support-chat events (from Order Detail / Tracker buttons)
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<OpenSupportChatDetail>).detail || {}
      setOpen(true)
      const targetMode = detail.mode ?? "STAFF"
      setActiveTab(targetMode)
      if (detail.orderId) {
        setPendingOrderId(detail.orderId)
        // Start a fresh order-linked conversation so staff immediately sees the exact order summary
        if (loggedIn) {
          createConvMutateRef.current({
            mode: targetMode,
            orderId: detail.orderId,
            initialMessage: detail.initialMessage,
          })
        } else if (detail.initialMessage) {
          setInputText(detail.initialMessage)
        }
      } else {
        if (
          targetMode === "STAFF" &&
          loggedIn &&
          convIdRef.current &&
          convModeRef.current === "AI"
        ) {
          handoffMutateRef.current()
        }
        if (detail.initialMessage) {
          setInputText(detail.initialMessage)
        }
      }
    }
    window.addEventListener("unopizza:open-support-chat", handler)
    return () => window.removeEventListener("unopizza:open-support-chat", handler)
  }, [loggedIn])

  // Auto-initialize AI conversation once when user opens widget in AI mode
  useEffect(() => {
    if (open && !convId && activeTab === "AI" && !hasAutoInitRef.current) {
      hasAutoInitRef.current = true
      createConvMutateRef.current({ mode: "AI" })
    }
  }, [open, convId, activeTab])

  const handleImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setUploadingImage(true)
    try {
      const fd = new FormData()
      fd.append("file", file)
      const uploadParams = new URLSearchParams()
      if (convId) uploadParams.set("conversation_id", convId)
      if (guestToken) uploadParams.set("guest_token", guestToken)
      const uploadQs = uploadParams.toString()
        ? `?${uploadParams.toString()}`
        : ""
      const res = await fetch(`/api/v1/support-chat/upload${uploadQs}`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: fd,
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.detail || "Tải ảnh thất bại")
      }
      const data = (await res.json()) as { url: string }
      setPendingImageUrl(data.url)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Tải ảnh thất bại")
    } finally {
      setUploadingImage(false)
      if (fileInputRef.current) fileInputRef.current.value = ""
    }
  }

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault()
    const text = inputText.trim()
    if (!text && !pendingImageUrl) return

    if (!convId) {
      if (!loggedIn && activeTab === "STAFF" && (!guestName.trim() || !guestPhone.trim())) {
        toast.error("Vui lòng nhập họ tên và số điện thoại trước khi chat với nhân viên")
        return
      }
      createConvMutation.mutate({
        mode: activeTab,
        orderId: pendingOrderId,
        initialMessage: text || "[Hình ảnh đính kèm]",
        gName: guestName,
        gPhone: guestPhone,
      })
      return
    }

    sendMsgMutation.mutate({
      targetConvId: convId,
      targetGuestToken: guestToken,
      content: text || "[Hình ảnh đính kèm]",
      imageUrl: pendingImageUrl,
    })
  }

  const handleQuickPrompt = (q: string) => {
    setInputText(q)
    if (convId && convQuery.data?.mode === "AI") {
      sendMsgMutation.mutate({
        targetConvId: convId,
        targetGuestToken: guestToken,
        content: q,
      })
    }
  }

  const unreadCount = convQuery.data?.unread_by_customer ?? 0
  const staffOnline = presenceQuery.data?.staff_online ?? false
  const aiDemoMode = presenceQuery.data?.ai_is_demo_mode ?? true
  const currentMode = convQuery.data?.mode ?? activeTab
  const messages = convQuery.data?.messages ?? []

  return (
    <div className="fixed right-4 bottom-4 z-50 sm:right-6 sm:bottom-6">
      {/* Chat Window */}
      {open && (
        <div className="mb-3 flex h-[76vh] max-h-[600px] w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-stone-200 bg-background shadow-2xl sm:w-[405px] dark:border-stone-800">
          {/* Header */}
          <div className="bg-gradient-to-r from-[#922820] via-[#D9362B] to-[#B83227] px-4 py-3.5 text-[#FFF4E5]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex size-9 items-center justify-center rounded-full bg-white/20">
                  {currentMode === "AI" ? (
                    <Bot className="size-5" />
                  ) : (
                    <Headphones className="size-5" />
                  )}
                </div>
                <div>
                  <h3 className="text-[16px] font-extrabold leading-tight">
                    UnoPizza Support
                  </h3>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[12px] text-red-100">
                    {staffOnline ? (
                      <>
                        <span className="size-2 rounded-full bg-emerald-400" />
                        <Wifi className="size-3" />
                        <span>Nhân viên đang trực tuyến</span>
                      </>
                    ) : (
                      <>
                        <span className="size-2 rounded-full bg-stone-300" />
                        <WifiOff className="size-3" />
                        <span>Nhân viên ngoại tuyến · AI trực 24/7</span>
                      </>
                    )}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Đóng cửa sổ hỗ trợ"
                className="flex size-8 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
              >
                <X className="size-4" />
              </button>
            </div>

            {/* Mode Switcher Tabs */}
            <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-xl bg-black/20 p-1">
              <button
                type="button"
                onClick={() => {
                  setActiveTab("AI")
                  if (convQuery.data?.mode === "STAFF") {
                    // Start a fresh AI session while keeping previous staff conversation saved in DB
                    localStorage.removeItem(STORAGE_CONV_KEY)
                    setConvId(null)
                    setGuestToken(null)
                  }
                }}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[13.5px] font-bold transition ${
                  currentMode === "AI"
                    ? "bg-white text-red-700 shadow-sm"
                    : "text-white/85 hover:bg-white/10"
                }`}
              >
                <Sparkles className="size-3.5" />
                Trợ lý AI
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab("STAFF")
                  if (convId && convQuery.data?.mode === "AI") {
                    if (
                      loggedIn ||
                      (guestName.trim().length >= 2 &&
                        guestPhone.replace(/\D/g, "").length >= 8)
                    ) {
                      handoffMutation.mutate()
                    }
                  }
                }}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[13.5px] font-bold transition ${
                  currentMode === "STAFF"
                    ? "bg-white text-red-700 shadow-sm"
                    : "text-white/85 hover:bg-white/10"
                }`}
              >
                <UserCheck className="size-3.5" />
                Nhân viên hỗ trợ
              </button>
            </div>
          </div>

          {/* Context Banner: Demo AI Notice or Linked Order */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/40 px-3.5 py-2 text-[12px]">
            {currentMode === "AI" ? (
              <span className="text-muted-foreground">
                {aiDemoMode
                  ? "Chế độ Demo dữ liệu thực tế UnoPizza (chưa cấu hình LLM API Key)"
                  : `Đang kết nối ${presenceQuery.data?.ai_provider}`}
              </span>
            ) : (
              <span className="font-medium text-muted-foreground">
                {staffOnline
                  ? "Nhân viên CSKH đang trực tuyến — tin nhắn realtime"
                  : "Nhân viên đang ngoại tuyến — tin nhắn sẽ được lưu và phản hồi sau"}
              </span>
            )}
            {(convQuery.data?.order_id || pendingOrderId) && (
              <Badge variant="outline" className="gap-1 border-red-300 text-red-700">
                <Package className="size-3" />
                Đơn #{(convQuery.data?.order_id || pendingOrderId || "").slice(0, 8).toUpperCase()}
              </Badge>
            )}
          </div>

          {/* Guest info form if unauthenticated & choosing Staff directly or before handoff */}
          {!loggedIn &&
            activeTab === "STAFF" &&
            (!convId || convQuery.data?.mode !== "STAFF") && (
              <div className="space-y-2 border-b bg-amber-50/70 p-3 dark:bg-stone-900">
                <p className="text-[13px] font-semibold text-amber-900 dark:text-amber-200">
                  Vui lòng để lại thông tin để nhân viên UnoPizza phản hồi bạn:
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <Input
                    placeholder="Họ và tên *"
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    className="h-9 text-[13.5px]"
                  />
                  <Input
                    placeholder="Số điện thoại *"
                    value={guestPhone}
                    onChange={(e) => setGuestPhone(e.target.value)}
                    className="h-9 text-[13.5px]"
                  />
                </div>
                {convId && convQuery.data?.mode === "AI" && (
                  <Button
                    type="button"
                    size="sm"
                    className="h-8 w-full bg-red-600 text-xs font-bold text-white hover:bg-red-700"
                    disabled={
                      handoffMutation.isPending ||
                      guestName.trim().length < 2 ||
                      guestPhone.replace(/\D/g, "").length < 8
                    }
                    onClick={() => handoffMutation.mutate()}
                  >
                    Kết nối Nhân viên hỗ trợ
                  </Button>
                )}
              </div>
            )}

          {/* Message Feed */}
          <div className="flex-1 space-y-3 overflow-y-auto p-3.5">
            {messages.length === 0 && createConvMutation.isPending && (
              <div className="flex items-center justify-center py-10 text-sm text-muted-foreground">
                <Loader2 className="mr-2 size-4 animate-spin" />
                Đang kết nối UnoPizza Support...
              </div>
            )}

            {messages.map((m) => {
              const isCustomer = m.sender_role === "CUSTOMER"
              const isSystem = m.sender_role === "SYSTEM"
              if (isSystem) {
                return (
                  <div
                    key={m.id}
                    className="mx-auto max-w-[92%] rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-center text-[12.5px] text-amber-900 dark:border-amber-900/40 dark:bg-amber-950/30 dark:text-amber-200"
                  >
                    {m.content}
                  </div>
                )
              }
              return (
                <div
                  key={m.id}
                  className={`flex gap-2 ${isCustomer ? "justify-end" : "justify-start"}`}
                >
                  {!isCustomer && (
                    <div
                      className={`mt-1 flex size-7 shrink-0 items-center justify-center rounded-full text-white ${
                        m.sender_role === "AI" ? "bg-red-600" : "bg-emerald-600"
                      }`}
                    >
                      {m.sender_role === "AI" ? (
                        <Bot className="size-4" />
                      ) : (
                        <Headphones className="size-4" />
                      )}
                    </div>
                  )}
                  <div
                    className={`max-w-[82%] space-y-1 rounded-2xl px-3.5 py-2.5 text-[14px] leading-relaxed shadow-xs ${
                      isCustomer
                        ? "rounded-br-sm bg-red-600 text-white"
                        : "rounded-bl-sm border bg-muted/60 text-foreground"
                    }`}
                  >
                    {!isCustomer && (
                      <p className="text-[11.5px] font-bold text-red-700 dark:text-red-400">
                        {m.sender_name}
                      </p>
                    )}
                    {m.image_url && (
                      <a
                        href={m.image_url}
                        target="_blank"
                        rel="noreferrer"
                        className="block overflow-hidden rounded-lg"
                      >
                        <img
                          src={m.image_url}
                          alt="Ảnh đính kèm"
                          className="max-h-44 w-full rounded-lg object-cover"
                        />
                      </a>
                    )}
                    <p className="whitespace-pre-wrap break-words">{m.content}</p>
                    <p
                      className={`text-right text-[11px] ${
                        isCustomer ? "text-red-100" : "text-muted-foreground"
                      }`}
                    >
                      {formatTime(m.created_at)}
                    </p>
                  </div>
                </div>
              )
            })}

            {sendMsgMutation.isPending && (
              <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin text-red-600" />
                <span>
                  {currentMode === "AI"
                    ? "Trợ lý AI đang kiểm tra dữ liệu UnoPizza..."
                    : "Đang gửi tin nhắn..."}
                </span>
              </div>
            )}

            {/* Quick AI suggestions */}
            {currentMode === "AI" && messages.length <= 2 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {[
                  "Pizza nào phù hợp cho 2 người?",
                  "Hiện tại có mã giảm giá nào không?",
                  "Giao đến địa chỉ tôi mất bao lâu?",
                  "Tôi muốn kiểm tra đơn hàng",
                ].map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => handleQuickPrompt(q)}
                    className="rounded-full border border-red-200 bg-red-50/70 px-3 py-1 text-[12.5px] font-medium text-red-700 transition hover:bg-red-100 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300"
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}

            {/* One-click Handoff to Human Staff */}
            {currentMode === "AI" && (suggestHandoff || messages.length >= 2) && (
              <div className="pt-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={handoffMutation.isPending}
                  onClick={() => handoffMutation.mutate()}
                  className="w-full gap-2 border-red-300 text-[13.5px] font-bold text-red-700 hover:bg-red-50"
                >
                  <Headphones className="size-4" />
                  Chuyển sang nhân viên hỗ trợ
                </Button>
              </div>
            )}

            <div ref={scrollEndRef} />
          </div>

          {/* Pending Image Preview */}
          {pendingImageUrl && (
            <div className="flex items-center justify-between border-t bg-muted/40 px-3.5 py-2">
              <div className="flex items-center gap-2">
                <img
                  src={pendingImageUrl}
                  alt="Preview"
                  className="size-10 rounded-md object-cover"
                />
                <span className="text-[12.5px] text-muted-foreground">
                  Ảnh sẵn sàng gửi
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPendingImageUrl(null)}
                className="text-muted-foreground hover:text-red-600"
              >
                <X className="size-4" />
              </button>
            </div>
          )}

          {/* Input Bar */}
          <form
            onSubmit={handleSend}
            className="flex items-center gap-2 border-t bg-background p-2.5"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleImageSelect}
            />
            <Button
              type="button"
              size="icon"
              variant="ghost"
              disabled={uploadingImage}
              onClick={() => fileInputRef.current?.click()}
              title="Đính kèm hình ảnh"
              className="shrink-0 text-muted-foreground hover:text-red-600"
            >
              {uploadingImage ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <ImagePlus className="size-5" />
              )}
            </Button>
            <Input
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={
                currentMode === "AI"
                  ? "Hỏi AI về pizza, mã giảm giá, đơn hàng..."
                  : "Nhập tin nhắn gửi nhân viên UnoPizza..."
              }
              className="h-10 flex-1 text-[14.5px]"
            />
            <Button
              type="submit"
              size="icon"
              disabled={
                sendMsgMutation.isPending ||
                (!inputText.trim() && !pendingImageUrl)
              }
              className="size-10 shrink-0 rounded-xl bg-red-600 text-white hover:bg-red-700"
            >
              <Send className="size-4" />
            </Button>
          </form>
        </div>
      )}

      {/* Floating Toggle Button */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Mở hỗ trợ khách hàng UnoPizza"
        className="relative flex items-center gap-2.5 rounded-full border border-[#FFF4E5]/25 bg-[#D9362B] px-5 py-3.5 text-[15px] font-extrabold text-white shadow-xl shadow-[#922820]/35 transition hover:scale-[1.03] hover:bg-[#922820] active:scale-[0.98]"
      >
        <MessageCircle className="size-5" />
        <span className="hidden sm:inline">UnoPizza Support</span>
        {staffOnline && (
          <span
            title="Nhân viên đang trực tuyến"
            className="size-2.5 rounded-full bg-emerald-400 ring-2 ring-red-600"
          />
        )}
        {unreadCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 flex size-6 items-center justify-center rounded-full bg-amber-400 text-[12px] font-black text-stone-950 shadow">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>
    </div>
  )
}
