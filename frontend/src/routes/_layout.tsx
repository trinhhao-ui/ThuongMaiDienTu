import { createFileRoute, Link, Outlet } from "@tanstack/react-router"
import { LogIn, Pizza, Search, ShieldCheck, Store, UserPlus } from "lucide-react"

import { Footer } from "@/components/Common/Footer"
import { DualCartDrawer } from "@/components/DualCartDrawer"
import { PromoPopup } from "@/components/PromoPopup"
import AppSidebar from "@/components/Sidebar/AppSidebar"
import { Button } from "@/components/ui/button"
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar"
import useAuth, { isLoggedIn } from "@/hooks/useAuth"

export const Route = createFileRoute("/_layout")({
  component: Layout,
})

function Layout() {
  const loggedIn = isLoggedIn()
  const { user } = useAuth()
  const isAdmin = Boolean(user?.is_superuser || user?.role === "ADMIN")
  const isStaff = Boolean(user?.role === "MERCHANT")

  return (
    <SidebarProvider defaultOpen={false}>
      <AppSidebar />
      <SidebarInset className="min-w-0 bg-[#FAF6F0]">
        <header className="sticky top-0 z-20 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-[#E6D8C5] bg-[#FFFDF9]/95 px-4 backdrop-blur">
          <div className="flex min-w-0 items-center gap-3">
            <SidebarTrigger className="-ml-1 text-[#7A5C48]" />
            <Link
              to="/"
              className="flex items-center gap-2 font-serif text-xl font-extrabold tracking-tight text-[#3B261D]"
            >
              <span className="flex size-8 items-center justify-center rounded-full bg-[#C83E2B] text-white shadow-xs">
                <Pizza className="size-4" />
              </span>
              <span>
                Uno<span className="text-[#C83E2B]">Pizza</span>
              </span>
            </Link>

            <nav className="ml-4 hidden items-center gap-1 lg:flex">
              <Link
                to="/"
                activeProps={{
                  className: "bg-[#FCECE8] text-[#C83E2B] font-semibold",
                }}
                activeOptions={{ exact: true }}
                className="rounded-lg px-3 py-1.5 text-sm font-medium text-[#5C3D2E] transition hover:bg-[#F4EAE0]"
              >
                Trang chủ
              </Link>
              <Link
                to="/menu"
                activeProps={{
                  className: "bg-[#FCECE8] text-[#C83E2B] font-semibold",
                }}
                className="rounded-lg px-3 py-1.5 text-sm font-medium text-[#5C3D2E] transition hover:bg-[#F4EAE0]"
              >
                Thực đơn
              </Link>
              <Link
                to="/builder"
                search={{ editItemId: undefined }}
                activeProps={{
                  className: "bg-[#C83E2B] text-white font-semibold shadow-xs",
                }}
                className="rounded-lg px-3 py-1.5 text-sm font-semibold text-[#C83E2B] transition hover:bg-[#FCECE8]"
              >
                Tự tạo Pizza
              </Link>
              <Link
                to="/promotions"
                activeProps={{
                  className: "bg-[#FCECE8] text-[#C83E2B] font-semibold",
                }}
                className="rounded-lg px-3 py-1.5 text-sm font-medium text-[#5C3D2E] transition hover:bg-[#F4EAE0]"
              >
                Khuyến mãi
              </Link>
              <Link
                to="/about"
                activeProps={{
                  className: "bg-[#FCECE8] text-[#C83E2B] font-semibold",
                }}
                className="rounded-lg px-3 py-1.5 text-sm font-medium text-[#5C3D2E] transition hover:bg-[#F4EAE0]"
              >
                Giới thiệu
              </Link>
              <Link
                to="/contact"
                activeProps={{
                  className: "bg-[#FCECE8] text-[#C83E2B] font-semibold",
                }}
                className="rounded-lg px-3 py-1.5 text-sm font-medium text-[#5C3D2E] transition hover:bg-[#F4EAE0]"
              >
                Liên hệ
              </Link>
            </nav>
          </div>

          <div className="flex items-center gap-2">
            {isAdmin && (
              <Button
                size="sm"
                variant="outline"
                asChild
                className="gap-1.5 border-[#C83E2B]/40 bg-[#FCECE8] text-[#C83E2B] hover:bg-[#F9DDD6]"
              >
                <Link to="/admin">
                  <ShieldCheck className="size-4" />
                  <span className="hidden sm:inline">Quản trị Sàn</span>
                </Link>
              </Button>
            )}
            {isStaff && !isAdmin && (
              <Button
                size="sm"
                variant="outline"
                asChild
                className="gap-1.5 border-amber-500/40 bg-amber-50 text-amber-800 hover:bg-amber-100"
              >
                <Link to="/merchant">
                  <Store className="size-4" />
                  <span className="hidden sm:inline">Kênh Nhân viên</span>
                </Link>
              </Button>
            )}
            <Button
              size="icon"
              variant="ghost"
              asChild
              aria-label="Tìm kiếm món ăn"
              className="hidden text-[#5C3D2E] hover:bg-[#F4EAE0] sm:inline-flex"
            >
              <Link to="/menu">
                <Search className="size-4" />
              </Link>
            </Button>
            {loggedIn ? (
              !isAdmin && !isStaff ? <DualCartDrawer /> : null
            ) : (
              <div className="flex items-center gap-2">
                <Button size="sm" variant="ghost" asChild className="gap-1.5">
                  <Link to="/login">
                    <LogIn className="size-4" />
                    Đăng nhập
                  </Link>
                </Button>
                <Button
                  size="sm"
                  asChild
                  className="gap-1.5 bg-[#C83E2B] text-white hover:bg-[#A93120]"
                >
                  <Link to="/signup">
                    <UserPlus className="size-4" />
                    Đăng ký
                  </Link>
                </Button>
              </div>
            )}
          </div>
        </header>

        <main className="min-w-0 flex-1 p-4 sm:p-6 md:p-8">
          <div className="mx-auto w-full min-w-0 max-w-7xl">
            <Outlet />
          </div>
        </main>
        <Footer />
        <PromoPopup />
      </SidebarInset>
    </SidebarProvider>
  )
}
