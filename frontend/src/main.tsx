import {
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query"
import { createRouter, RouterProvider } from "@tanstack/react-router"
import { AxiosError } from "axios"
import { StrictMode } from "react"
import ReactDOM from "react-dom/client"
import { client } from "./client/client.gen"
import { ThemeProvider } from "./components/theme-provider"
import { Toaster } from "./components/ui/sonner"
import { BranchProvider } from "./contexts/BranchContext"
import "./index.css"
import { routeTree } from "./routeTree.gen"

const configuredApiUrl = import.meta.env.VITE_API_URL ?? ""
const apiBaseUrl =
  import.meta.env.PROD &&
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(configuredApiUrl) &&
  typeof window !== "undefined" &&
  window.location.origin !== configuredApiUrl
    ? ""
    : configuredApiUrl

client.setConfig({
  baseURL: apiBaseUrl,
  auth: () => localStorage.getItem("access_token") || "",
})

const handleApiError = (error: Error) => {
  if (error instanceof AxiosError) {
    const status = error.response?.status ?? 0
    const detail = (error.response?.data as { detail?: string } | undefined)
      ?.detail
    if (
      status === 401 ||
      (status === 403 &&
        (detail === "Could not validate credentials" ||
          detail === "Session expired. Please sign in again."))
    ) {
      localStorage.removeItem("access_token")
      window.location.href = "/login"
    }
  }
}
const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: handleApiError,
  }),
  mutationCache: new MutationCache({
    onError: handleApiError,
  }),
})

const router = createRouter({ routeTree })
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider defaultTheme="light" storageKey="vite-ui-theme">
      <QueryClientProvider client={queryClient}>
        <BranchProvider>
          <RouterProvider router={router} />
          <Toaster richColors closeButton />
        </BranchProvider>
      </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>,
)
