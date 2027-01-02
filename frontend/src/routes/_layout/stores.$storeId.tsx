import { createFileRoute, redirect } from "@tanstack/react-router"

export const Route = createFileRoute("/_layout/stores/$storeId")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { productId?: string } => ({
    productId:
      typeof search.productId === "string" && search.productId.trim()
        ? search.productId
        : undefined,
  }),
  beforeLoad: ({ params, search }) => {
    try {
      localStorage.setItem("unopizza_selected_branch_id", params.storeId)
    } catch {
      // ignore storage errors
    }
    if (search.productId) {
      throw redirect({
        to: "/products/$productId",
        params: { productId: search.productId },
      })
    }
    throw redirect({ to: "/menu" })
  },
  component: () => null,
})
