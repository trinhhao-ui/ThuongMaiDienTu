import axios from "axios"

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
