import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import {
  Bell,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  LogOut,
  type LucideIcon,
  Menu,
  Search,
  ShieldCheck,
  X,
} from "lucide-react"
import { type ReactNode, useMemo, useState } from "react"

import { EngagementService, type UserPublic } from "@/client"
import { Logo } from "@/components/Common/Logo"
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
import { Input } from "@/components/ui/input"

export interface AdminNavItem {
  id: string
  label: string
  icon: LucideIcon
  badge?: number
  description?: string
}

export interface AdminNavGroup {
  id: string
  label: string
  items: AdminNavItem[]
}

interface AdminLayoutShellProps {
  groups: AdminNavGroup[]
  activeId: string
  onSelect: (id: string) => void
  currentUser: UserPublic | null | undefined
  onLogout: () => void
  headerActions?: ReactNode
  children: ReactNode
}

const ROLE_LABELS: Record<string, { label: string; tone: string }> = {
  ADMIN: {
    label: "Quản trị viên",
    tone: "bg-[#8D2525] text-[#F6EBDD] border-[#C99A56]/40",
  },
  STORE_MANAGER: {
    label: "Quản lý chi nhánh",
    tone: "bg-[#C99A56]/20 text-[#6F4E1E] border-[#C99A56]/50",
  },
  STAFF: {
    label: "Nhân viên vận hành",
    tone: "bg-[#241B18]/10 text-[#241B18] border-[#241B18]/25",
  },
}

function AdminNotificationBell() {
  const queryClient = useQueryClient()
  const notifQuery = useQuery({
    queryKey: ["notifications"],
    queryFn: async () => (await EngagementService.listMyNotifications()).data,
    refetchInterval: 30_000,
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
          aria-label="Thông báo quản trị"
          className="relative rounded-full text-[#241B18] hover:bg-[#F6EBDD] hover:text-[#8D2525]"
        >
          <Bell className="size-4.5" />
          {unread > 0 && (
            <span className="absolute top-1 right-1 flex size-4 items-center justify-center rounded-full bg-[#D93624] text-[10px] font-bold text-white">
              {unread > 9 ? "9+" : unread}
            </span>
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
              className="text-xs font-semibold text-[#8D2525] hover:underline"
            >
              Đánh dấu đã đọc
            </button>
          )}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {items.length === 0 ? (
          <div className="p-4 text-center text-xs text-muted-foreground">
            Chưa có thông báo mới.
          </div>
        ) : (
          <div className="max-h-72 overflow-y-auto">
            {items.slice(0, 8).map((n) => (
              <DropdownMenuItem
                key={n.id}
                onClick={() => {
                  if (!n.is_read && n.id) {
                    EngagementService.markNotificationRead({
                      path: { notif_id: n.id },
                    }).then(() =>
                      queryClient.invalidateQueries({
                        queryKey: ["notifications"],
                      }),
                    )
                  }
                }}
                className={`flex cursor-pointer flex-col items-start gap-0.5 py-2 ${!n.is_read ? "bg-[#F6EBDD]/70" : ""}`}
              >
                <span className="text-xs font-bold text-[#241B18]">
                  {n.title}
                </span>
                <span className="line-clamp-2 text-[11px] text-muted-foreground">
                  {n.message}
                </span>
              </DropdownMenuItem>
            ))}
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function AdminLayoutShell({
  groups,
  activeId,
  onSelect,
  currentUser,
  onLogout,
  headerActions,
  children,
}: AdminLayoutShellProps) {
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [navSearch, setNavSearch] = useState("")

  const roleKey = currentUser?.is_superuser
    ? "ADMIN"
    : (currentUser?.role ?? "STAFF")
  const roleMeta = ROLE_LABELS[roleKey] ?? {
    label: roleKey,
    tone: "bg-stone-200 text-stone-900",
  }

  const activeInfo = useMemo(() => {
    for (const grp of groups) {
      const found = grp.items.find((it) => it.id === activeId)
      if (found) return { group: grp, item: found }
    }
    const firstGrp = groups[0]
    return {
      group: firstGrp,
      item: firstGrp?.items[0],
    }
  }, [groups, activeId])

  const filteredGroups = useMemo(() => {
    const q = navSearch.trim().toLowerCase()
    if (!q) return groups
    return groups
      .map((g) => ({
        ...g,
        items: g.items.filter(
          (i) =>
            i.label.toLowerCase().includes(q) ||
            g.label.toLowerCase().includes(q),
        ),
      }))
      .filter((g) => g.items.length > 0)
  }, [groups, navSearch])

  const displayName =
    currentUser?.full_name || currentUser?.email?.split("@")[0] || "Admin"
  const initials = displayName
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase()

  const handleSelectItem = (id: string) => {
    onSelect(id)
    setMobileOpen(false)
  }

  const renderSidebarContent = (isCompact: boolean) => (
    <div className="flex h-full flex-col bg-[#241B18] text-[#F6EBDD]">
      {/* Brand Header */}
      <div
        className={`flex h-[68px] shrink-0 items-center border-b border-white/10 px-4 ${
          isCompact ? "justify-center" : "justify-between"
        }`}
      >
        <div className="flex items-center gap-2.5 overflow-hidden">
          <Logo variant={isCompact ? "icon" : "full"} />
          {!isCompact && (
            <span className="rounded border border-[#C99A56]/40 bg-[#C99A56]/15 px-1.5 py-0.5 text-[10px] font-extrabold tracking-widest text-[#C99A56] uppercase">
              Admin
            </span>
          )}
        </div>
        {!isCompact && (
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            title="Thu gọn thanh bên"
            className="hidden rounded-lg p-1.5 text-[#F6EBDD]/60 transition hover:bg-white/10 hover:text-white lg:inline-flex"
          >
            <ChevronLeft className="size-4" />
          </button>
        )}
      </div>

      {/* Expand button when collapsed */}
      {isCompact && (
        <div className="flex justify-center border-b border-white/10 py-2">
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            title="Mở rộng thanh bên"
            className="rounded-lg p-1.5 text-[#C99A56] transition hover:bg-white/10"
          >
            <ChevronRight className="size-4" />
          </button>
        </div>
      )}

      {/* Role Context Strip */}
      {!isCompact && (
        <div className="border-b border-white/10 px-4 py-3">
          <div className="flex items-center gap-2 text-xs font-bold text-[#C99A56]">
            <ShieldCheck className="size-3.5 shrink-0" />
            <span className="truncate">UnoPizza Operations Suite</span>
          </div>
          <p className="mt-0.5 truncate text-[11px] text-[#F6EBDD]/60">
            {roleMeta.label} · {currentUser?.email}
          </p>
        </div>
      )}

      {/* Navigation Groups */}
      <nav
        aria-label="Menu quản trị UnoPizza"
        className="flex-1 space-y-5 overflow-y-auto px-3 py-4"
      >
        {filteredGroups.map((group) => (
          <div key={group.id} className="space-y-1">
            {!isCompact && (
              <div className="px-2.5 pb-1 text-[10.5px] font-extrabold tracking-[0.12em] text-[#C99A56]/80 uppercase">
                {group.label}
              </div>
            )}
            {group.items.map((item) => {
              const Icon = item.icon
              const isActive = item.id === activeId
              return (
                <button
                  key={item.id}
                  type="button"
                  title={isCompact ? item.label : undefined}
                  onClick={() => handleSelectItem(item.id)}
                  className={`group relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[13.5px] font-semibold transition-all ${
                    isCompact ? "justify-center px-0" : ""
                  } ${
                    isActive
                      ? "bg-[#8D2525] text-white shadow-sm ring-1 ring-[#C99A56]/35"
                      : "text-[#F6EBDD]/80 hover:bg-white/8 hover:text-white"
                  }`}
                >
                  {isActive && !isCompact && (
                    <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-[#C99A56]" />
                  )}
                  <Icon
                    className={`size-4.5 shrink-0 ${
                      isActive
                        ? "text-[#F6EBDD]"
                        : "text-[#F6EBDD]/65 group-hover:text-[#C99A56]"
                    }`}
                  />
                  {!isCompact && (
                    <>
                      <span className="flex-1 truncate">{item.label}</span>
                      {typeof item.badge === "number" && item.badge > 0 && (
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10.5px] font-extrabold ${
                            isActive
                              ? "bg-[#D93624] text-white"
                              : "bg-white/12 text-[#C99A56]"
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                    </>
                  )}
                </button>
              )
            })}
          </div>
        ))}
      </nav>

      {/* Bottom Footer Actions */}
      <div className="shrink-0 space-y-1.5 border-t border-white/10 p-3">
        <Link
          to="/"
          title="Xem cửa hàng khách"
          className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-[#F6EBDD]/75 transition hover:bg-white/10 hover:text-white ${
            isCompact ? "justify-center px-0" : ""
          }`}
        >
          <ExternalLink className="size-4 shrink-0 text-[#C99A56]" />
          {!isCompact && <span>Xem trang khách hàng</span>}
        </Link>
        <button
          type="button"
          onClick={onLogout}
          title="Đăng xuất"
          className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-red-300 transition hover:bg-[#D93624]/20 hover:text-red-200 ${
            isCompact ? "justify-center px-0" : ""
          }`}
        >
          <LogOut className="size-4 shrink-0" />
          {!isCompact && <span>Đăng xuất</span>}
        </button>
      </div>
    </div>
  )

  return (
    <div className="flex min-h-screen w-full overflow-x-clip bg-[#F6EBDD] text-[#241B18]">
      {/* Desktop Fixed Admin Sidebar */}
      <aside
        className={`hidden shrink-0 border-r border-[#3B2C27] transition-all duration-200 lg:block ${
          collapsed ? "w-[76px]" : "w-[268px]"
        }`}
      >
        <div className="sticky top-0 h-screen">
          {renderSidebarContent(collapsed)}
        </div>
      </aside>

      {/* Mobile / Tablet Slide-over Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            aria-label="Đóng menu điều hướng"
            className="fixed inset-0 bg-black/55 backdrop-blur-[2px]"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 h-full w-[276px] max-w-[85vw] shadow-2xl">
            <button
              type="button"
              aria-label="Đóng menu"
              onClick={() => setMobileOpen(false)}
              className="absolute top-4 right-3 z-20 rounded-lg bg-white/10 p-1.5 text-white hover:bg-white/20"
            >
              <X className="size-4" />
            </button>
            {renderSidebarContent(false)}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Sticky Admin Top Bar */}
        <header className="sticky top-0 z-30 flex h-[68px] shrink-0 items-center justify-between gap-3 border-b border-[#E4D3BE] bg-white/95 px-4 shadow-xs backdrop-blur-md sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Mở menu quản trị"
              className="shrink-0 text-[#241B18] hover:bg-[#F6EBDD] lg:hidden"
              onClick={() => setMobileOpen(true)}
            >
              <Menu className="size-5" />
            </Button>

            {/* Breadcrumb */}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-[#7A6355]">
                <span className="hidden sm:inline">UnoPizza Admin</span>
                <span className="hidden sm:inline">/</span>
                <span className="truncate uppercase tracking-wider text-[#8D2525]">
                  {activeInfo.group?.label}
                </span>
              </div>
              <h1 className="truncate font-display text-lg font-extrabold tracking-tight text-[#241B18] sm:text-xl">
                {activeInfo.item?.label}
              </h1>
            </div>
          </div>

          {/* Search + Notifications + Account */}
          <div className="flex items-center gap-2 sm:gap-3">
            <div className="relative hidden md:block">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-[#7A6355]" />
              <Input
                value={navSearch}
                onChange={(e) => setNavSearch(e.target.value)}
                placeholder="Tìm nhanh mục quản trị..."
                className="h-9 w-52 rounded-full border-[#DFCBB2] bg-[#FAF4EC] pl-8 text-xs text-[#241B18] placeholder:text-[#8E7666] focus-visible:ring-[#8D2525] xl:w-64"
              />
            </div>

            <AdminNotificationBell />

            <div className="hidden items-center gap-2.5 border-l border-[#E4D3BE] pl-3 sm:flex">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#241B18] text-xs font-extrabold text-[#C99A56]">
                {initials}
              </div>
              <div className="max-w-[140px] leading-tight">
                <div className="truncate text-xs font-bold text-[#241B18]">
                  {displayName}
                </div>
                <Badge
                  variant="outline"
                  className={`mt-0.5 h-4.5 px-1.5 text-[10px] font-bold ${roleMeta.tone}`}
                >
                  {roleMeta.label}
                </Badge>
              </div>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onLogout}
              className="hidden h-9 gap-1.5 rounded-full border-[#DFCBB2] px-3 text-xs font-bold text-[#8D2525] hover:bg-[#8D2525] hover:text-white xl:inline-flex"
            >
              <LogOut className="size-3.5" />
              Đăng xuất
            </Button>
          </div>
        </header>

        {/* Main Workspace Canvas */}
        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-6">
            {headerActions && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E4D3BE] bg-white px-5 py-3.5 shadow-xs">
                {headerActions}
              </div>
            )}
            {children}
          </div>
        </main>
      </div>
    </div>
  )
}
