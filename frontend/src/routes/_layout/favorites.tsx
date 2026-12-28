import { useQuery } from "@tanstack/react-query"
import { createFileRoute, Link, redirect } from "@tanstack/react-router"
import { Heart } from "lucide-react"

import { CatalogService } from "@/client"
import { ProductCard } from "@/components/Catalog/ProductCard"
import {
  CardGridSkeleton,
  QueryEmptyState,
  QueryErrorState,
} from "@/components/Common/QueryState"
import { Button } from "@/components/ui/button"
import { isLoggedIn } from "@/hooks/useAuth"

export const Route = createFileRoute("/_layout/favorites")({
  beforeLoad: async () => {
    if (!isLoggedIn()) {
      throw redirect({ to: "/login" })
    }
  },
  component: FavoritesPage,
  head: () => ({
    meta: [{ title: "Món yêu thích - Unopizza" }],
  }),
})

function FavoritesPage() {
  const favQuery = useQuery({
    queryKey: ["favorites"],
    queryFn: async () => (await CatalogService.listMyFavorites()).data,
  })

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight">
          <Heart className="size-6 fill-red-600 text-red-600" />
          Danh sách món yêu thích ({favQuery.data?.count ?? 0})
        </h1>
        <p className="text-sm text-muted-foreground">
          Lưu lại các chiếc Pizza &amp; Combo bạn yêu thích để đặt lại nhanh
          chóng
        </p>
      </div>

      {favQuery.isLoading ? (
        <CardGridSkeleton count={4} />
      ) : favQuery.isError ? (
        <QueryErrorState
          title="Không tải được danh sách yêu thích"
          onRetry={() => favQuery.refetch()}
        />
      ) : (favQuery.data?.data ?? []).length === 0 ? (
        <QueryEmptyState
          icon={<Heart className="size-10 text-muted-foreground/50" />}
          title="Chưa có món yêu thích nào"
          description="Nhấn biểu tượng trái tim trên bất kỳ món ăn nào để lưu vào đây."
          action={
            <Button asChild className="bg-red-600 text-white hover:bg-red-700">
              <Link to="/menu">Khám phá thực đơn</Link>
            </Button>
          }
        />
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {(favQuery.data?.data ?? []).map((p) => (
            <ProductCard key={p.id} product={p} isFavorited />
          ))}
        </div>
      )}
    </div>
  )
}
