import {
  BookOpen,
  CreditCard,
  Home,
  Info,
  Phone,
  Pizza,
  ReceiptText,
  ShieldCheck,
  Store,
  TicketPercent,
} from "lucide-react"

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
    { icon: Home, title: "Trang chủ", path: "/" },
    { icon: BookOpen, title: "Thực đơn Pizza", path: "/menu" },
    { icon: Pizza, title: "Tự tạo Pizza", path: "/builder" },
    { icon: TicketPercent, title: "Khuyến mãi", path: "/promotions" },
    { icon: Info, title: "Giới thiệu", path: "/about" },
    { icon: Phone, title: "Liên hệ", path: "/contact" },
  ]

  const role = currentUser?.role
  const isAdmin = Boolean(role === "ADMIN" || currentUser?.is_superuser)
  const isStaff = Boolean(role === "MERCHANT" && !isAdmin)

  if (loggedIn && !isAdmin && !isStaff) {
    items.push(
      { icon: CreditCard, title: "Thanh toán", path: "/checkout" },
      { icon: ReceiptText, title: "Đơn hàng của tôi", path: "/orders" },
    )
  }

  if (isStaff) {
    items.push({ icon: Store, title: "Kênh Nhân viên", path: "/merchant" })
  }
  if (isAdmin) {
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
