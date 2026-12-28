import {
  Award,
  CalendarHeart,
  CreditCard,
  HeadphonesIcon,
  Heart,
  Home,
  Info,
  Phone,
  Pizza,
  Radio,
  ReceiptText,
  ShieldCheck,
  Sparkles,
  Store,
  Zap,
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

const OPS_ROLES = new Set([
  "ADMIN",
  "STAFF",
  "MARKETING",
  "STORE_MANAGER",
  "KITCHEN_STAFF",
  "DELIVERY_STAFF",
])

export function AppSidebar() {
  const { user: currentUser } = useAuth()
  const loggedIn = isLoggedIn()

  const items: Item[] = [
    { icon: Home, title: "Trang chủ", path: "/" },
    { icon: Pizza, title: "Thực đơn & 3D Pizza", path: "/menu" },
    { icon: Sparkles, title: "Tự tạo Pizza (Builder)", path: "/builder" },
    { icon: Zap, title: "Khuyến mãi & Flash Sale", path: "/promotions" },
    { icon: CalendarHeart, title: "Đặt bàn & Tiệc Sinh Nhật", path: "/booking" },
    { icon: Radio, title: "Pizza Tracker", path: "/track" },
    { icon: HeadphonesIcon, title: "Hỗ trợ & Khiếu nại", path: "/support" },
    { icon: Info, title: "Giới thiệu & Chính sách", path: "/about" },
    { icon: Phone, title: "Liên hệ", path: "/contact" },
  ]

  const role = currentUser?.role ?? ""
  const isAdmin = Boolean(role === "ADMIN" || currentUser?.is_superuser)
  const isStaff = Boolean(role === "MERCHANT" && !isAdmin)

  if (loggedIn && !isAdmin && !isStaff) {
    items.push(
      { icon: Award, title: "Điểm thưởng & Hạng", path: "/loyalty" },
      { icon: Heart, title: "Món yêu thích", path: "/favorites" },
      { icon: CreditCard, title: "Thanh toán", path: "/checkout" },
      { icon: ReceiptText, title: "Đơn hàng của tôi", path: "/orders" },
    )
  }

  if (role === "MERCHANT" || role === "ADMIN" || currentUser?.is_superuser) {
    items.push({ icon: Store, title: "Kênh Người Bán", path: "/merchant" })
  }
  if (OPS_ROLES.has(role) || currentUser?.is_superuser) {
    items.push({
      icon: ShieldCheck,
      title:
        role === "ADMIN" || currentUser?.is_superuser
          ? "Quản trị Sàn"
          : `Cổng Vận hành (${role})`,
      path: "/admin",
    })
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
