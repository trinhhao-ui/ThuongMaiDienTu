import { useQuery } from "@tanstack/react-query"
import { createFileRoute, Link, redirect } from "@tanstack/react-router"
import {
  Award,
  Bell,
  CheckCircle2,
  CreditCard,
  Edit3,
  Heart,
  Mail,
  MapPin,
  Phone,
  Pizza,
  ReceiptText,
  Shield,
  ShieldCheck,
  Sparkles,
  TicketPercent,
  User as UserIcon,
  Wallet,
} from "lucide-react"
import { useEffect, useState } from "react"
import { toast } from "sonner"

import {
  CatalogService,
  EngagementService,
  OrdersService,
  PaymentsService,
} from "@/client"
import { AccountAddressBook } from "@/components/UserSettings/AccountAddressBook"
import { AccountLoyaltyAndOrders } from "@/components/UserSettings/AccountLoyaltyAndOrders"
import ChangePassword from "@/components/UserSettings/ChangePassword"
import DeleteAccount from "@/components/UserSettings/DeleteAccount"
import UserInformation from "@/components/UserSettings/UserInformation"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import useAuth, { isLoggedIn } from "@/hooks/useAuth"
import { api } from "@/lib/api"
import { formatDateTime } from "@/lib/format"

export const Route = createFileRoute("/_layout/settings")({
  component: UserSettings,
  beforeLoad: async () => {
    if (!isLoggedIn()) {
      throw redirect({ to: "/login" })
    }
  },
  head: () => ({
    meta: [
      {
        title: "Trung tâm Tài khoản - UnoPizza",
      },
    ],
  }),
})

interface WalletApiResponse {
  data: Array<{
    voucher: {
      code: string
      name?: string | null
      discount_type: string
      discount_value: number
    }
    status_bucket: "AVAILABLE" | "EXPIRING_SOON" | "USED" | "EXPIRED"
  }>
  counts: {
    DISCOUNT: number
    FREESHIP: number
  }
}

interface NotificationPrefs {
  orderUpdates: boolean
  promotions: boolean
  voucherAlerts: boolean
}

const NOTIF_PREFS_KEY = "unopizza_notification_prefs"

function UserSettings() {
  const { user: currentUser } = useAuth()
  const [activeTab, setActiveTab] = useState("profile")
  const [editProfileSignal, setEditProfileSignal] = useState(0)
  const [notifPrefs, setNotifPrefs] = useState<NotificationPrefs>(() => {
    try {
      const saved = localStorage.getItem(NOTIF_PREFS_KEY)
      if (saved) return JSON.parse(saved) as NotificationPrefs
    } catch {
      // ignore storage error
    }
    return { orderUpdates: true, promotions: true, voucherAlerts: true }
  })

  useEffect(() => {
    try {
      localStorage.setItem(NOTIF_PREFS_KEY, JSON.stringify(notifPrefs))
    } catch {
      // ignore storage error
    }
  }, [notifPrefs])

  const ordersQuery = useQuery({
    queryKey: ["my-orders"],
    queryFn: async () => (await OrdersService.listMyOrders()).data,
    enabled: Boolean(currentUser),
  })

  const loyaltyQuery = useQuery({
    queryKey: ["loyalty-me"],
    queryFn: async () => (await EngagementService.getMyLoyalty()).data,
    enabled: Boolean(currentUser),
  })

  const favoritesQuery = useQuery({
    queryKey: ["favorites"],
    queryFn: async () => (await CatalogService.listMyFavorites()).data,
    enabled: Boolean(currentUser),
  })

  const walletQuery = useQuery({
    queryKey: ["voucher-wallet"],
    queryFn: async () =>
      (await api.get<WalletApiResponse>("/vouchers/wallet")).data,
    enabled: Boolean(currentUser),
  })

  const notificationsQuery = useQuery({
    queryKey: ["notifications"],
    queryFn: async () => (await EngagementService.listMyNotifications()).data,
    enabled: Boolean(currentUser),
  })

  const paymentConfigQuery = useQuery({
    queryKey: ["payment-config"],
    queryFn: async () => (await PaymentsService.getPaymentConfig()).data,
    enabled: Boolean(currentUser),
  })

  if (!currentUser) {
    return null
  }

  const userExt = currentUser as typeof currentUser & { phone?: string | null }
  const displayName =
    currentUser.full_name?.trim() || currentUser.email.split("@")[0]
  const initials = displayName
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase()

  const orders = ordersQuery.data?.data ?? []
  const loyalty = loyaltyQuery.data
  const favoritesCount = favoritesQuery.data?.count ?? 0
  const usableWalletItems = (walletQuery.data?.data ?? []).filter(
    (item) =>
      item.status_bucket === "AVAILABLE" ||
      item.status_bucket === "EXPIRING_SOON",
  )
  const usableVoucherCount = usableWalletItems.length
  const notifications = notificationsQuery.data?.data ?? []
  const enableMockPayment =
    paymentConfigQuery.data?.enable_mock_payment ?? false

  const handleQuickEditProfile = () => {
    setActiveTab("profile")
    setEditProfileSignal((n) => n + 1)
    document
      .getElementById("account-hub-section")
      ?.scrollIntoView({ behavior: "smooth", block: "start" })
  }

  const togglePref = (key: keyof NotificationPrefs, label: string) => {
    setNotifPrefs((prev) => {
      const next = { ...prev, [key]: !prev[key] }
      toast.success(
        `${next[key] ? "Đã bật" : "Đã tắt"} ${label.toLowerCase()} trên thiết bị này`,
      )
      return next
    })
  }

  const statCards = [
    {
      label: "Tổng số đơn hàng",
      value: ordersQuery.isLoading
        ? "..."
        : String(ordersQuery.data?.count ?? orders.length),
      desc: "Xem lịch sử & theo dõi đơn",
      icon: ReceiptText,
      to: "/orders" as const,
      accent: "from-[#D9362B] to-[#922820]",
    },
    {
      label: "Điểm thưởng hiện có",
      value: loyaltyQuery.isLoading
        ? "..."
        : (loyalty?.points_balance ?? 0).toLocaleString("vi-VN"),
      desc: loyalty?.tier_label ?? "Đổi điểm nhận voucher",
      icon: Award,
      to: "/loyalty" as const,
      accent: "from-amber-500 to-orange-600",
    },
    {
      label: "Voucher khả dụng",
      value: walletQuery.isLoading ? "..." : String(usableVoucherCount),
      desc: "Dùng ngay tại bước thanh toán",
      icon: TicketPercent,
      to: "/vouchers" as const,
      accent: "from-emerald-600 to-teal-700",
    },
    {
      label: "Sản phẩm yêu thích",
      value: favoritesQuery.isLoading ? "..." : String(favoritesCount),
      desc: "Pizza & Combo đã lưu",
      icon: Heart,
      to: "/favorites" as const,
      accent: "from-rose-600 to-pink-700",
    },
  ]

  return (
    <div className="space-y-6 pb-12">
      {/* 1. Premium Account Hero Header */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#1F1714] via-[#4A1713] to-[#B4271D] p-6 text-white shadow-xl sm:p-8">
        {/* Decorative subtle pizza glow */}
        <div className="pointer-events-none absolute -top-12 -right-12 size-56 rounded-full bg-amber-400/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-16 left-1/3 size-48 rounded-full bg-[#D9362B]/25 blur-3xl" />
        <Pizza className="pointer-events-none absolute right-6 bottom-4 size-28 rotate-12 text-white/[0.06]" />

        <div className="relative z-10 flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <div className="relative flex size-20 shrink-0 items-center justify-center rounded-2xl border-2 border-amber-300/60 bg-gradient-to-br from-[#D9362B] to-[#7A1B14] text-2xl font-black text-white shadow-lg">
              {initials}
              <span
                className="absolute -right-1 -bottom-1 flex size-6 items-center justify-center rounded-full border-2 border-[#2A1914] bg-emerald-500 text-white"
                title="Tài khoản đang hoạt động"
              >
                <CheckCircle2 className="size-3.5" />
              </span>
            </div>

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge className="gap-1 bg-amber-400 font-extrabold text-[#1F1714] hover:bg-amber-400">
                  <Sparkles className="size-3" />
                  {loyalty?.tier_label ?? "Thành viên UnoPizza"}
                </Badge>
                <Badge className="gap-1 border border-emerald-400/40 bg-emerald-500/20 text-emerald-100 hover:bg-emerald-500/20">
                  <CheckCircle2 className="size-3" />
                  {currentUser.is_active ? "Đang hoạt động" : "Tạm khóa"}
                </Badge>
              </div>
              <h1 className="font-display text-2xl font-black tracking-tight sm:text-3xl">
                Xin chào, {displayName}!
              </h1>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-amber-100/90 sm:text-sm">
                <span className="inline-flex items-center gap-1.5">
                  <Mail className="size-3.5 text-amber-300" />
                  {currentUser.email}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Phone className="size-3.5 text-amber-300" />
                  {userExt.phone || "Chưa cập nhật SĐT"}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              type="button"
              onClick={handleQuickEditProfile}
              className="gap-1.5 bg-amber-400 font-extrabold text-[#1F1714] shadow-md hover:bg-amber-300"
            >
              <Edit3 className="size-4" />
              Chỉnh sửa hồ sơ
            </Button>
            <Button
              asChild
              variant="outline"
              className="border-white/25 bg-white/10 font-semibold text-white hover:bg-white/20 hover:text-white"
            >
              <Link to="/menu">Đặt Pizza ngay</Link>
            </Button>
          </div>
        </div>
      </section>

      {/* 2. 4 Interactive Real-Data Overview Stat Cards */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {statCards.map((stat) => {
          const Icon = stat.icon
          return (
            <Link
              key={stat.label}
              to={stat.to}
              className="group relative flex items-center gap-4 overflow-hidden rounded-2xl border border-[#E6D3BF] bg-white p-4 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-[#D9362B]/60 hover:shadow-md"
            >
              <div
                className={`flex size-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${stat.accent} text-white shadow-sm transition-transform group-hover:scale-105`}
              >
                <Icon className="size-6" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-muted-foreground">
                  {stat.label}
                </p>
                <p className="text-2xl font-black tracking-tight text-[#29211D]">
                  {stat.value}
                </p>
                <p className="truncate text-[11px] font-medium text-[#7A3520]">
                  {stat.desc}
                </p>
              </div>
            </Link>
          )
        })}
      </section>

      {/* 3. Account Management 5-Tab Hub */}
      <section id="account-hub-section" className="space-y-4">
        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
          <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1.5 rounded-2xl border border-[#E6D3BF] bg-[#FFF8F0] p-1.5">
            <TabsTrigger
              value="profile"
              className="gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold data-[state=active]:bg-[#D9362B] data-[state=active]:text-white sm:text-sm"
            >
              <UserIcon className="size-4" />
              Thông tin cá nhân
            </TabsTrigger>
            <TabsTrigger
              value="addresses"
              className="gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold data-[state=active]:bg-[#D9362B] data-[state=active]:text-white sm:text-sm"
            >
              <MapPin className="size-4" />
              Sổ địa chỉ
            </TabsTrigger>
            <TabsTrigger
              value="security"
              className="gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold data-[state=active]:bg-[#D9362B] data-[state=active]:text-white sm:text-sm"
            >
              <Shield className="size-4" />
              Bảo mật
            </TabsTrigger>
            <TabsTrigger
              value="notifications"
              className="gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold data-[state=active]:bg-[#D9362B] data-[state=active]:text-white sm:text-sm"
            >
              <Bell className="size-4" />
              Thông báo
            </TabsTrigger>
            <TabsTrigger
              value="payments"
              className="gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold data-[state=active]:bg-[#D9362B] data-[state=active]:text-white sm:text-sm"
            >
              <CreditCard className="size-4" />
              Thanh toán
            </TabsTrigger>
          </TabsList>

          {/* A. Personal Information */}
          <TabsContent value="profile" className="mt-4">
            <UserInformation externalEditSignal={editProfileSignal} />
          </TabsContent>

          {/* B. Address Book */}
          <TabsContent value="addresses" className="mt-4">
            <AccountAddressBook />
          </TabsContent>

          {/* C. Security (Change Password + Delete Account) */}
          <TabsContent value="security" className="mt-4 space-y-5">
            <ChangePassword />
            {!currentUser.is_superuser && <DeleteAccount />}
          </TabsContent>

          {/* D. Notifications */}
          <TabsContent value="notifications" className="mt-4">
            <Card className="border-[#E6D3BF] bg-white shadow-sm">
              <CardHeader className="border-b border-[#F3E5D5] pb-4">
                <div className="flex items-center gap-2.5">
                  <div className="flex size-10 items-center justify-center rounded-xl bg-[#FFF4E5] text-[#D9362B]">
                    <Bell className="size-5" />
                  </div>
                  <div>
                    <CardTitle className="text-base font-bold text-[#29211D]">
                      Cài đặt &amp; Lịch sử thông báo
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Tùy chỉnh hiển thị thông báo trên trình duyệt và xem các
                      thông báo mới nhất từ UnoPizza
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="grid gap-6 pt-5 lg:grid-cols-2">
                <div className="space-y-3">
                  <p className="text-xs font-bold tracking-wide text-[#7A3520] uppercase">
                    Tùy chọn nhận thông báo (lưu trên thiết bị này)
                  </p>
                  {[
                    {
                      key: "orderUpdates" as const,
                      title: "Thông báo trạng thái đơn hàng",
                      desc: "Cập nhật khi bếp xác nhận, nướng bánh và tài xế đang giao",
                    },
                    {
                      key: "promotions" as const,
                      title: "Thông báo khuyến mãi & Flash Sale",
                      desc: "Ưu đãi giờ vàng, Combo tiết kiệm và Pizza mới ra mắt",
                    },
                    {
                      key: "voucherAlerts" as const,
                      title: "Thông báo Voucher cá nhân & sắp hết hạn",
                      desc: "Nhắc sử dụng Voucher Freeship, mã tri ân và mã xin lỗi CSKH",
                    },
                  ].map((item) => (
                    <label
                      key={item.key}
                      className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[#F0E2D2] bg-[#FFFBF7] p-3.5 transition hover:border-[#D9362B]/40"
                    >
                      <div>
                        <p className="text-sm font-bold text-[#29211D]">
                          {item.title}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {item.desc}
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={notifPrefs[item.key]}
                        onChange={() => togglePref(item.key, item.title)}
                        className="size-4.5 shrink-0 cursor-pointer accent-[#D9362B]"
                      />
                    </label>
                  ))}
                </div>

                <div className="space-y-3">
                  <p className="text-xs font-bold tracking-wide text-[#7A3520] uppercase">
                    Thông báo gần đây từ hệ thống ({notifications.length})
                  </p>
                  {notifications.length === 0 ? (
                    <p className="rounded-xl border border-dashed p-6 text-center text-xs text-muted-foreground">
                      Bạn chưa có thông báo nào từ hệ thống.
                    </p>
                  ) : (
                    <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                      {notifications.slice(0, 8).map((n) => (
                        <Link
                          key={n.id}
                          to={(n.link_url as "/") || "/orders"}
                          className={`block rounded-xl border p-3 text-xs transition hover:border-[#D9362B]/50 ${
                            n.is_read
                              ? "border-[#EFE1D1] bg-white"
                              : "border-amber-300 bg-[#FFF8EC]"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-[#29211D]">
                              {n.title}
                            </span>
                            {!n.is_read && (
                              <Badge className="bg-[#D9362B] text-[9.5px] text-white">
                                Mới
                              </Badge>
                            )}
                          </div>
                          <p className="mt-1 text-muted-foreground">
                            {n.message}
                          </p>
                          <p className="mt-1 text-[10.5px] text-muted-foreground/80">
                            {formatDateTime(n.created_at)}
                          </p>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* E. Payment Methods (Only реально supported methods) */}
          <TabsContent value="payments" className="mt-4">
            <Card className="border-[#E6D3BF] bg-white shadow-sm">
              <CardHeader className="border-b border-[#F3E5D5] pb-4">
                <div className="flex items-center gap-2.5">
                  <div className="flex size-10 items-center justify-center rounded-xl bg-[#FFF4E5] text-[#D9362B]">
                    <Wallet className="size-5" />
                  </div>
                  <div>
                    <CardTitle className="text-base font-bold text-[#29211D]">
                      Phương thức thanh toán được hỗ trợ
                    </CardTitle>
                    <CardDescription className="text-xs">
                      UnoPizza không lưu trữ số thẻ ngân hàng của bạn; giao dịch
                      được xử lý trực tiếp tại bước thanh toán
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="grid gap-4 pt-5 sm:grid-cols-2 lg:grid-cols-3">
                <div className="rounded-2xl border border-[#E6D3BF] bg-[#FFFBF7] p-4">
                  <div className="flex items-center justify-between">
                    <Badge className="bg-blue-600 text-white hover:bg-blue-600">
                      VNPay Sandbox
                    </Badge>
                    <ShieldCheck className="size-4 text-emerald-600" />
                  </div>
                  <p className="mt-2.5 text-sm font-bold text-[#29211D]">
                    Cổng thanh toán VNPay (ATM / QR / Nội địa)
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Xác nhận thanh toán tức thì, bảo mật chuẩn HMAC-SHA512.
                  </p>
                </div>

                <div className="rounded-2xl border border-[#E6D3BF] bg-[#FFFBF7] p-4">
                  <div className="flex items-center justify-between">
                    <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">
                      COD
                    </Badge>
                    <CheckCircle2 className="size-4 text-emerald-600" />
                  </div>
                  <p className="mt-2.5 text-sm font-bold text-[#29211D]">
                    Thanh toán tiền mặt khi nhận hàng
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Thanh toán trực tiếp cho tài xế khi nhận Pizza nóng giòn.
                  </p>
                </div>

                {enableMockPayment && (
                  <div className="rounded-2xl border border-amber-300 bg-amber-50/60 p-4">
                    <div className="flex items-center justify-between">
                      <Badge className="bg-amber-500 text-[#1F1714] hover:bg-amber-500">
                        Sandbox Demo
                      </Badge>
                      <Sparkles className="size-4 text-amber-600" />
                    </div>
                    <p className="mt-2.5 text-sm font-bold text-[#29211D]">
                      Thanh toán Mô phỏng Sandbox (MOCK)
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Đang bật cho môi trường thử nghiệm thanh toán tức thì.
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </section>

      {/* 4. Loyalty Program & Recent Orders Showcase */}
      <AccountLoyaltyAndOrders
        loyalty={loyalty}
        orders={orders}
        usableVouchers={usableWalletItems.map((i) => i.voucher)}
      />
    </div>
  )
}
