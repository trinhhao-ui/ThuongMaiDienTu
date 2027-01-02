import { createFileRoute, redirect } from "@tanstack/react-router"

import { UsersService } from "@/client"
import { isLoggedIn } from "@/hooks/useAuth"

export const Route = createFileRoute("/_layout/merchant")({
  beforeLoad: async () => {
    if (!isLoggedIn()) {
      throw redirect({ to: "/login", search: { redirect: "/admin" } })
    }
    const { data: user } = await UsersService.readUserMe()
    if (
      user.is_superuser ||
      ["ADMIN", "STORE_MANAGER", "STAFF"].includes(user.role)
    ) {
      throw redirect({ to: "/admin" })
    }
    throw redirect({ to: "/" })
  },
  component: () => null,
})
