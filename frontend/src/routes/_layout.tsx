import { createFileRoute, Link, Outlet } from "@tanstack/react-router"
import { LogIn, UserPlus } from "lucide-react"

import { Footer } from "@/components/Common/Footer"
import { DualCartDrawer } from "@/components/DualCartDrawer"
import AppSidebar from "@/components/Sidebar/AppSidebar"
import { Button } from "@/components/ui/button"
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar"
import { isLoggedIn } from "@/hooks/useAuth"

export const Route = createFileRoute("/_layout")({
  component: Layout,
})

function Layout() {
  const loggedIn = isLoggedIn()

  return (
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset className="min-w-0">
        <header className="sticky top-0 z-10 flex h-16 shrink-0 items-center justify-between gap-2 border-b bg-background px-4">
          <div className="flex min-w-0 items-center gap-2">
            <SidebarTrigger className="-ml-1 text-muted-foreground" />
            <span className="truncate text-sm font-medium text-muted-foreground">
              Unopizza — Pizza Tươi O2O &amp; Nguyên Liệu DIY
            </span>
          </div>
          {loggedIn ? (
            <DualCartDrawer />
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
                className="gap-1.5 bg-orange-600 hover:bg-orange-700"
              >
                <Link to="/signup">
                  <UserPlus className="size-4" />
                  Đăng ký
                </Link>
              </Button>
            </div>
          )}
        </header>
        <main className="min-w-0 flex-1 p-4 sm:p-6 md:p-8">
          <div className="mx-auto w-full min-w-0 max-w-7xl">
            <Outlet />
          </div>
        </main>
        <Footer />
      </SidebarInset>
    </SidebarProvider>
  )
}
