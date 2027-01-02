import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { createFileRoute, Link, Outlet, useRouterState } from "@tanstack/react-router"
import {
  Bell,
  Box,
  CalendarHeart,
  Gift,
  Headphones,
  Heart,
  Home,
  LogIn,
  MapPin,
  Pizza,
  ShieldCheck,
  Sparkles,
  User,
  UserPlus,
} from "lucide-react"

import { CatalogService, EngagementService } from "@/client"
import { BranchSelectorModal } from "@/components/Branch/BranchSelectorModal"
import { Footer } from "@/components/Common/Footer"
import { Logo } from "@/components/Common/Logo"
import { DualCartDrawer } from "@/components/DualCartDrawer"
import { PromoWelcomeModal } from "@/components/Marketing/PromoWelcomeModal"
import AppSidebar from "@/components/Sidebar/AppSidebar"
import { SupportChatWidget } from "@/components/Support/SupportChatWidget"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar"
import { useBranch } from "@/contexts/BranchContext"
import useAuth, { isLoggedIn } from "@/hooks/useAuth"

export const Route = createFileRoute("/_layout")({
  component: Layout,
})

function NotificationBell() {
  const queryClient = useQueryClient()
  const notifQuery = useQuery({
    queryKey: ["notifications"],
    queryFn: async () => (await EngagementService.listMyNotifications()).data,
    refetchInterval: 20_000,
  })
  const readAllMutation = useMutation({
    mutationFn: () => EngagementService.markAllNotificationsRead(),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["notifications"] }),
  })

  const unread = notifQuery.data?.unread_count ?? 0
  const items = notifQuery.data?.data ?? []

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Thông báo"
          className="relative rounded-full hover:bg-[#FFF4E5] hover:text-[#D9362B]"
        >
          <Bell className="size-4.5" />
          {unread > 0 && (
            <Badge className="absolute -top-0.5 -right-0.5 flex size-4.5 items-center justify-center bg-[#D9362B] p-0 text-[10px] font-bold text-white">
              {unread > 9 ? "9+" : unread}
            </Badge>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuLabel className="flex items-center justify-between">
          <span>Thông báo ({unread} mới)</span>
          {unread > 0 && (
            <button
              type="button"
              onClick={() => readAllMutation.mutate()}
              className="text-xs font-semibold text-[#D9362B] hover:underline"
            >
              Đánh dấu đã đọc
            </button>
          )}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {items.length === 0 ? (
          <div className="p-4 text-center text-xs text-muted-foreground">
            Chưa có thông báo nào.
          </div>
        ) : (
          <div className="max-h-72 overflow-y-auto">
            {items.slice(0, 8).map((n) => (
              <DropdownMenuItem key={n.id} asChild>
                <Link
                  to={(n.link_url as "/") || "/orders"}
                  className={`flex flex-col items-start gap-0.5 py-2 ${!n.is_read ? "bg-[#FFF4E5]/70 dark:bg-red-950/20" : ""}`}
                >
                  <span className="text-xs font-bold">{n.title}</span>
                  <span className="line-clamp-2 text-[11px] text-muted-foreground">
                    {n.message}
                  </span>
                </Link>
              </DropdownMenuItem>
            ))}
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function Layout() {
  const loggedIn = isLoggedIn()
  const { user: currentUser } = useAuth()
  const { selectedBranch, openPicker } = useBranch()
  const routerState = useRouterState()
  const isOpsUser = Boolean(
    currentUser?.is_superuser ||
      (currentUser?.role &&
        ["ADMIN", "STORE_MANAGER", "STAFF"].includes(currentUser.role)),
  )
  const pathname = routerState.location.pathname
  const searchStr = routerState.location.searchStr || ""
  const isComboActive =
    pathname === "/menu" && searchStr.toUpperCase().includes("CATEGORY=COMBO")
  const isAdminOrMerchant = pathname.startsWith("/admin")

  // Lookup first pizza ID for direct "Pizza 3D" top-nav entry
  const featuredPizzaQuery = useQuery({
    queryKey: ["nav-first-pizza"],
    queryFn: async () =>
      (
        await CatalogService.listPublicProducts({
          query: { sort: "bestseller", fulfillment_type: "INSTANT", limit: 3 },
        })
      ).data,
    staleTime: 300_000,
  })
  const firstPizzaId = (featuredPizzaQuery.data?.data ?? []).find((p) =>
    p.category?.startsWith("PIZZA_"),
  )?.id

  const navItems: Array<{
    label: string
    to: string
    params?: Record<string, string>
    search?: Record<string, string>
    icon: typeof Home
    active: boolean
    highlight?: boolean
  }> = [
    { label: "Trang chủ", to: "/", icon: Home, active: pathname === "/" },
    {
      label: "Thực đơn",
      to: "/menu",
      icon: Pizza,
      active: pathname === "/menu" && !isComboActive,
    },
    {
      label: "Pizza 3D",
      to: firstPizzaId ? "/products/$productId" : "/menu",
      params: firstPizzaId ? { productId: firstPizzaId } : undefined,
      icon: Box,
      active: pathname.startsWith("/products/"),
      highlight: true,
    },
    {
      label: "Combo",
      to: "/menu",
      search: { category: "COMBO" },
      icon: Gift,
      active: isComboActive,
    },
    {
      label: "Khuyến mãi",
      to: "/promotions",
      icon: Sparkles,
      active: pathname.startsWith("/promotions"),
    },
    {
      label: "Đặt bàn & Tiệc",
      to: "/booking",
      icon: CalendarHeart,
      active: pathname.startsWith("/booking"),
    },
    {
      label: "Cửa hàng",
      to: "/about",
      icon: MapPin,
      active: pathname.startsWith("/about"),
    },
    {
      label: "Hỗ trợ",
      to: "/support",
      icon: Headphones,
      active: pathname.startsWith("/support"),
    },
  ]

  // Complete separation: /admin uses its own dedicated UnoPizza Admin Shell
  // (no customer sidebar, no storefront header/cart, no customer promo modal or footer)
  if (pathname.startsWith("/admin")) {
    return <Outlet />
  }

  return (
    <SidebarProvider defaultOpen={isAdminOrMerchant}>
      <AppSidebar />
      <SidebarInset className="min-w-0 overflow-x-clip bg-background">
        {/* Top Artisan Announcement Strip */}
        {!isAdminOrMerchant && (
          <div className="bg-gradient-to-r from-[#8E241C] via-[#C62E24] to-[#8E241C] px-4 py-1.5 text-center text-[12.5px] font-bold text-[#FFF4E5]">
            <span className="hidden sm:inline">
              UnoPizza Woodfire Pizzeria · Nướng lò củi 400°C mỗi ngày ·{" "}
            </span>
            <span>
              Nhập mã{" "}
              <strong className="rounded bg-[#1F1714]/45 px-1.5 py-0.5 font-mono text-[#F4B860]">
                NEWUSER50K
              </strong>{" "}
              giảm ngay 50.000đ đơn đầu tiên
            </span>
          </div>
        )}

        {/* Flagship Sticky Woodfire Charcoal Header (High contrast, zero glare!) */}
        <header className="sticky top-0 z-30 border-b border-[#3A2B24] bg-[#1F1714]/96 text-[#FFF4E5] shadow-md backdrop-blur-md">
          <div className="mx-auto flex h-[72px] max-w-[1320px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
            <div className="flex shrink-0 items-center gap-2.5">
              <SidebarTrigger
                className="-ml-1 shrink-0 rounded-full text-[#FFF4E5]/85 hover:bg-white/10 hover:text-[#F4B860]"
                title="Mở menu điều hướng"
              />
              <Link
                to="/"
                className="flex shrink-0 items-center gap-2 transition hover:opacity-90"
              >
                <Logo variant="full" asLink={false} />
              </Link>
            </div>

            {/* Center Brand Navigation */}
            <nav
              aria-label="Điều hướng chính"
              className="hidden min-w-0 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden xl:flex"
            >
              {navItems.map((item) => {
                const Icon = item.icon
                return (
                  <Link
                    key={item.label}
                    to={item.to as "/"}
                    params={item.params as never}
                    search={item.search as never}
                    aria-current={item.active ? "page" : undefined}
                    className={`relative flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-2 text-[13.5px] font-bold transition-all ${
                      item.active
                        ? "bg-[#D9362B] text-white shadow-md shadow-[#D9362B]/35"
                        : item.highlight
                          ? "text-[#F4B860] hover:bg-white/10 hover:text-white"
                          : "text-[#FFF4E5]/85 hover:bg-white/10 hover:text-white"
                    }`}
                  >
                    <Icon
                      className={`size-4 shrink-0 ${item.active ? "text-white" : "opacity-80"}`}
                    />
                    <span>{item.label}</span>
                  </Link>
                )
              })}
            </nav>

            {/* Right Account, Favorites, Cart */}
            <div className="flex items-center gap-1.5">
              {!isAdminOrMerchant && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => openPicker()}
                  className={
                    selectedBranch
                      ? "h-9 max-w-[205px] gap-1.5 rounded-full border border-[#C99A56]/60 bg-[#2E221D] px-3 text-xs font-bold text-[#FFF4E5] hover:bg-[#3D2E27]"
                      : "h-9 gap-1.5 rounded-full border border-[#F4B860] bg-[#D9362B] px-3 text-xs font-extrabold text-white shadow-sm hover:bg-[#B4271D]"
                  }
                  title={
                    selectedBranch
                      ? `${selectedBranch.name} — ${selectedBranch.address}`
                      : "Chọn chi nhánh UnoPizza gần bạn"
                  }
                >
                  <MapPin className="size-3.5 shrink-0 text-[#F4B860]" />
                  <span className="truncate">
                    {selectedBranch
                      ? selectedBranch.name.replace(/^UnoPizza\s+/i, "")
                      : "Chọn chi nhánh"}
                  </span>
                </Button>
              )}
              {loggedIn ? (
                isOpsUser ? (
                  <>
                    <Button
                      size="sm"
                      asChild
                      className={`h-9 gap-1.5 rounded-full px-3 text-xs font-extrabold transition ${
                        pathname.startsWith("/admin")
                          ? "bg-[#D9362B] text-white"
                          : "bg-emerald-600 text-white hover:bg-emerald-700"
                      }`}
                    >
                      <Link to="/admin">
                        <ShieldCheck className="size-3.5" />
                        <span className="hidden md:inline">Quản trị</span>
                      </Link>
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      asChild
                      title="Cài đặt tài khoản"
                      className={`rounded-full text-[#FFF4E5] hover:bg-white/10 hover:text-[#F4B860] ${
                        pathname.startsWith("/settings")
                          ? "bg-[#D9362B] text-white"
                          : ""
                      }`}
                    >
                      <Link to="/settings">
                        <User className="size-4.5" />
                      </Link>
                    </Button>
                    <NotificationBell />
                  </>
                ) : (
                  <>
                    <Button
                      variant="ghost"
                      size="icon"
                      asChild
                      title="Đơn hàng của tôi"
                      className={`rounded-full text-[#FFF4E5] hover:bg-white/10 hover:text-[#F4B860] ${
                        pathname.startsWith("/settings") ||
                        pathname.startsWith("/orders")
                          ? "bg-[#D9362B] text-white"
                          : ""
                      }`}
                    >
                      <Link to="/orders">
                        <User className="size-4.5" />
                      </Link>
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      asChild
                      title="Món yêu thích"
                      className={`rounded-full text-[#FFF4E5] hover:bg-white/10 hover:text-[#F4B860] ${
                        pathname.startsWith("/favorites")
                          ? "bg-[#D9362B] text-white"
                          : ""
                      }`}
                    >
                      <Link to="/favorites">
                        <Heart
                          className={`size-4.5 ${pathname.startsWith("/favorites") ? "fill-white text-white" : ""}`}
                        />
                      </Link>
                    </Button>
                    <NotificationBell />
                    <DualCartDrawer />
                  </>
                )
              ) : (
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    asChild
                    className="h-10 gap-1.5 rounded-full px-4 text-[14px] font-bold text-[#FFF4E5] hover:bg-white/10 hover:text-[#F4B860]"
                  >
                    <Link to="/login">
                      <LogIn className="size-4" />
                      <span className="hidden sm:inline">Đăng nhập</span>
                    </Link>
                  </Button>
                  <Button
                    size="sm"
                    asChild
                    className="h-10 gap-1.5 rounded-full bg-[#D9362B] px-5 text-[14px] font-extrabold text-white shadow-md shadow-[#D9362B]/35 hover:bg-[#B82A20] active:scale-[0.98]"
                  >
                    <Link to="/signup">
                      <UserPlus className="size-4" />
                      <span>Đăng ký</span>
                    </Link>
                  </Button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          <div className="mx-auto w-full min-w-0 max-w-[1320px]">
            <Outlet />
          </div>
        </main>
        <Footer />
        {!isOpsUser && <PromoWelcomeModal />}
        {!isOpsUser && <SupportChatWidget />}
        <BranchSelectorModal />
      </SidebarInset>
    </SidebarProvider>
  )
}
