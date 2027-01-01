import { Link as RouterLink, useRouterState } from "@tanstack/react-router"
import type { LucideIcon } from "lucide-react"

import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar"

export type Item = {
  icon: LucideIcon
  title: string
  path: string
}

interface MainProps {
  items: Item[]
  label?: string
}

export function Main({ items, label }: MainProps) {
  const { isMobile, setOpenMobile } = useSidebar()
  const router = useRouterState()
  const currentPath = router.location.pathname

  const handleMenuClick = () => {
    if (isMobile) {
      setOpenMobile(false)
    }
  }

  return (
    <SidebarGroup className="py-1.5">
      {label && (
        <SidebarGroupLabel className="px-2 text-[10.5px] font-bold tracking-wider text-amber-200/55 uppercase">
          {label}
        </SidebarGroupLabel>
      )}
      <SidebarGroupContent>
        <SidebarMenu>
          {items.map((item) => {
            const isActive =
              item.path === "/"
                ? currentPath === "/"
                : currentPath === item.path ||
                  currentPath.startsWith(`${item.path}/`)

            const isSettingsActive = isActive && item.path === "/settings"

            return (
              <SidebarMenuItem key={item.title}>
                <SidebarMenuButton
                  tooltip={item.title}
                  isActive={isActive}
                  asChild
                  className={
                    isSettingsActive
                      ? "!bg-[#4A201C] !font-bold !text-[#F4B860] hover:!bg-[#5C2722] hover:!text-[#F4B860]"
                      : isActive
                        ? "bg-red-50 font-bold text-red-700 hover:bg-red-100 hover:text-red-700 dark:bg-red-950/50 dark:text-red-300"
                        : "text-[14.5px] font-medium hover:text-red-600"
                  }
                >
                  <RouterLink to={item.path} onClick={handleMenuClick}>
                    <item.icon
                      className={
                        isSettingsActive
                          ? "!text-[#F4B860]"
                          : isActive
                            ? "text-red-600 dark:text-red-400"
                            : ""
                      }
                    />
                    <span>{item.title}</span>
                  </RouterLink>
                </SidebarMenuButton>
              </SidebarMenuItem>
            )
          })}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  )
}
