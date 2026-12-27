import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"

import {
  type Body_login_login_access_token as AccessToken,
  LoginService,
  type UserPublic,
  type UserRegister,
  UsersService,
} from "@/client"
import { handleError } from "@/utils"
import useCustomToast from "./useCustomToast"

const isLoggedIn = () => {
  return localStorage.getItem("access_token") !== null
}

const sanitizeRedirect = (target?: string): string => {
  if (target?.startsWith("/") && !target.startsWith("//")) {
    return target
  }
  return "/"
}

const OPS_ROLES = new Set([
  "ADMIN",
  "STAFF",
  "MARKETING",
  "STORE_MANAGER",
  "KITCHEN_STAFF",
  "DELIVERY_STAFF",
])

const getDefaultHomeForUser = (me: UserPublic | null): string => {
  if (!me) return "/"
  if (me.is_superuser || (me.role && OPS_ROLES.has(me.role))) {
    return "/admin"
  }
  if (me.role === "MERCHANT") {
    return "/merchant"
  }
  return "/"
}

const useAuth = (redirectTo?: string) => {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { showErrorToast } = useCustomToast()

  const { data: user } = useQuery<UserPublic | null, Error>({
    queryKey: ["currentUser"],
    queryFn: async () => (await UsersService.readUserMe()).data,
    enabled: isLoggedIn(),
  })

  const signUpMutation = useMutation({
    mutationFn: (data: UserRegister) =>
      UsersService.registerUser({ body: data }),
    onSuccess: () => {
      navigate({ to: "/login" })
    },
    onError: handleError.bind(showErrorToast),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["users"] })
    },
  })

  const login = async (data: AccessToken): Promise<UserPublic | null> => {
    const response = await LoginService.loginAccessToken({
      body: data,
    })
    localStorage.setItem("access_token", response.data.access_token)
    try {
      const meRes = await UsersService.readUserMe()
      return meRes.data ?? null
    } catch {
      return null
    }
  }

  const loginMutation = useMutation({
    mutationFn: login,
    onSuccess: (me) => {
      queryClient.clear()
      if (me) {
        queryClient.setQueryData(["currentUser"], me)
      }
      const dest = redirectTo
        ? sanitizeRedirect(redirectTo)
        : getDefaultHomeForUser(me)
      navigate({ href: dest })
    },
    onError: handleError.bind(showErrorToast),
  })

  const logout = async (allSessions = false) => {
    const token = localStorage.getItem("access_token")
    if (token) {
      try {
        await fetch("/api/v1/login/logout", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ all_sessions: allSessions }),
        })
      } catch {
        // Proceed with client-side cleanup even if network fails
      }
    }
    localStorage.removeItem("access_token")
    queryClient.clear()
    navigate({ to: "/login" })
  }

  return {
    signUpMutation,
    loginMutation,
    logout,
    user,
  }
}

export { isLoggedIn }
export default useAuth
