import { CreditCard, Home, ReceiptText, ShieldCheck, Store } from "lucide-react"

import { SidebarAppearance } from "@/components/Common/Appearance"
import { Logo } from "@/components/Common/Logo"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
} from "@/components/ui/sidebar"
import useAuth, { isLoggedIn } from "@/hooks/useAuth"
import { type Item, Main } from "./Main"
import { User } from "./User"

export function AppSidebar() {
  const { user: currentUser } = useAuth()
  const loggedIn = isLoggedIn()

  const items: Item[] = [
    { icon: Home, title: "Khám phá & Tìm kiếm AI", path: "/" },
  ]

  if (loggedIn) {
    items.push(
      { icon: CreditCard, title: "Thanh toán", path: "/checkout" },
      { icon: ReceiptText, title: "Đơn hàng của tôi", path: "/orders" },
    )
  }

  const role = currentUser?.role
  if (role === "MERCHANT" || role === "ADMIN" || currentUser?.is_superuser) {
    items.push({ icon: Store, title: "Kênh Người Bán", path: "/merchant" })
  }
  if (role === "ADMIN" || currentUser?.is_superuser) {
    items.push({ icon: ShieldCheck, title: "Quản trị Sàn", path: "/admin" })
  }

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="px-4 py-6 group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:px-0">
        <Logo variant="responsive" />
      </SidebarHeader>
      <SidebarContent>
        <Main items={items} />
      </SidebarContent>
      <SidebarFooter>
        <SidebarAppearance />
        <User user={currentUser} />
      </SidebarFooter>
    </Sidebar>
  )
}

export default AppSidebar
