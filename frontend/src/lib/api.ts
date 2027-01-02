import axios, { AxiosError } from "axios"

const configuredApiUrl = import.meta.env.VITE_API_URL ?? ""
export const API_ORIGIN =
  import.meta.env.PROD &&
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(configuredApiUrl) &&
  typeof window !== "undefined" &&
  window.location.origin !== configuredApiUrl
    ? ""
    : configuredApiUrl.replace(/\/$/, "")

export const api = axios.create({
  baseURL: `${API_ORIGIN}/api/v1`,
})

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("access_token")
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

export function getAuthHeaders(): Record<string, string> {
  const token = localStorage.getItem("access_token")
  return token ? { Authorization: `Bearer ${token}` } : {}
}

export function getApiErrorDetail(
  err: unknown,
  fallback?: string,
): string | undefined {
  if (err instanceof AxiosError) {
    const detail = (err.response?.data as { detail?: unknown })?.detail
    if (typeof detail === "string" && detail.trim()) return detail
    if (Array.isArray(detail)) {
      const msgs = detail
        .map((item) =>
          item && typeof item === "object" && "msg" in item
            ? String((item as { msg?: unknown }).msg ?? "")
            : "",
        )
        .filter(Boolean)
      if (msgs.length > 0) return msgs.join("; ")
    }
  }
  if (err instanceof Error && err.message.trim()) return err.message
  return fallback
}

export function makeIdempotencyKey(prefix = ""): string {
  const raw =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`
  return prefix ? `${prefix}-${raw}` : raw
}
