import {
  Award,
  CalendarHeart,
  CreditCard,
  HeadphonesIcon,
  Heart,
  Home,
  Info,
  Pizza,
  Radio,
  ReceiptText,
  Settings,
  ShieldCheck,
  Sparkles,
  TicketPercent,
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
  "STORE_MANAGER",
  "STAFF",
])

export function AppSidebar() {
  const { user: currentUser } = useAuth()
  const loggedIn = isLoggedIn()
  const role = currentUser?.role ?? ""
  const isOps = Boolean(OPS_ROLES.has(role) || currentUser?.is_superuser)

  const shopItems: Item[] = [
    { icon: Home, title: "Trang chủ", path: "/" },
    { icon: Pizza, title: "Thực đơn & 3D Pizza", path: "/menu" },
    { icon: Sparkles, title: "Tự tạo Pizza (Builder)", path: "/builder" },
    { icon: Zap, title: "Khuyến mãi & Flash Sale", path: "/promotions" },
    { icon: TicketPercent, title: "Kho Voucher", path: "/vouchers" },
    { icon: CalendarHeart, title: "Đặt bàn & Tiệc Sinh Nhật", path: "/booking" },
  ]

  const personalItems: Item[] = loggedIn && !isOps
    ? [
        { icon: CreditCard, title: "Thanh toán", path: "/checkout" },
        { icon: ReceiptText, title: "Đơn hàng của tôi", path: "/orders" },
        { icon: Radio, title: "Pizza Tracker", path: "/track" },
        { icon: Heart, title: "Món yêu thích", path: "/favorites" },
        { icon: Award, title: "Điểm thưởng & Hạng", path: "/loyalty" },
      ]
    : [{ icon: Radio, title: "Pizza Tracker", path: "/track" }]

  const infoItems: Item[] = [
    { icon: HeadphonesIcon, title: "Hỗ trợ & Liên hệ", path: "/support" },
    { icon: Info, title: "Giới thiệu & Chính sách", path: "/about" },
    { icon: Settings, title: "Cài đặt tài khoản", path: "/settings" },
  ]

  const opsItems: Item[] = isOps
    ? [
        {
          icon: ShieldCheck,
          title:
            role === "ADMIN" || currentUser?.is_superuser
              ? "Quản trị Hệ thống"
              : role === "STORE_MANAGER"
                ? "Quản lý Chi nhánh"
                : "Cổng Nhân viên",
          path: "/admin",
        },
      ]
    : []

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="px-4 py-6 group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:px-0">
        <Logo variant="responsive" />
      </SidebarHeader>
      <SidebarContent className="gap-1">
        {opsItems.length > 0 && <Main label="Quản trị" items={opsItems} />}
        <Main label="Khám phá & Đặt món" items={shopItems} />
        <Main label="Đơn hàng & Cá nhân" items={personalItems} />
        <Main label="Khách hàng & Hỗ trợ" items={infoItems} />
      </SidebarContent>
      <SidebarFooter>
        <SidebarAppearance />
        <User user={currentUser} />
      </SidebarFooter>
    </Sidebar>
  )
}

export default AppSidebar
