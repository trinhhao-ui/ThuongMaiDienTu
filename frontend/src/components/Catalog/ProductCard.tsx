import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Link, useNavigate } from "@tanstack/react-router"
import { Box, Flame, Heart, ShoppingBag, Sparkles, Store } from "lucide-react"
import { toast } from "sonner"

import { CatalogService, type ProductPublic } from "@/client"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { isLoggedIn } from "@/hooks/useAuth"
import { getCategoryLabel, isPizzaCategory } from "@/lib/categories"
import { formatVnd } from "@/lib/format"

interface ProductCardProps {
  product: ProductPublic
  isFavorited?: boolean
}

export function ProductCard({ product, isFavorited = false }: ProductCardProps) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const isPizza = isPizzaCategory(product.category)
  const branchAvailable =
    (product as { branch_available?: boolean }).branch_available !== false
  const branchReason = (
    product as { branch_unavailable_reason?: string | null }
  ).branch_unavailable_reason
  const isOutOfStock =
    !branchAvailable ||
    (product.fulfillment_type === "STANDARD" &&
      (product.stock_quantity === null ||
        product.stock_quantity === undefined ||
        product.stock_quantity <= 0))

  const discountPercent =
    product.compare_at_price && product.compare_at_price > product.base_price
      ? Math.round(
          ((product.compare_at_price - product.base_price) /
            product.compare_at_price) *
            100,
        )
      : 0

  const favMutation = useMutation({
    mutationFn: () =>
      CatalogService.toggleFavorite({ path: { product_id: product.id } }),
    onSuccess: (res) => {
      const data = res.data as Record<string, boolean> | undefined
      toast.success(
        data?.favorited ? "Đã thêm vào danh sách yêu thích" : "Đã bỏ yêu thích",
      )
      queryClient.invalidateQueries({ queryKey: ["favorites"] })
    },
    onError: () => toast.error("Không thể cập nhật yêu thích"),
  })

  const handleToggleFav = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (!isLoggedIn()) {
      toast.info("Vui lòng đăng nhập để lưu món yêu thích")
      navigate({ to: "/login" })
      return
    }
    favMutation.mutate()
  }

  return (
    <Card className="group flex h-full flex-col overflow-hidden rounded-2xl border-[#DFCBB4] bg-white pt-0 shadow-md shadow-[#29211D]/8 transition-all duration-300 hover:-translate-y-1.5 hover:border-[#D9362B] hover:shadow-2xl hover:shadow-[#922820]/15 dark:border-border dark:bg-card">
      <Link
        to="/products/$productId"
        params={{ productId: product.id }}
        className="relative block aspect-[4/3] w-full overflow-hidden bg-stone-100 dark:bg-stone-900"
      >
        <img
          src={product.image_url || "/images/pizza-margherita.svg"}
          alt={product.name}
          loading="lazy"
          onError={(e) => {
            ;(e.currentTarget as HTMLImageElement).src =
              product.fulfillment_type === "STANDARD"
                ? "/images/diy-kit.svg"
                : "/images/pizza-margherita.svg"
          }}
          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
        />

        {/* Top-left Badges */}
        <div className="absolute top-2.5 left-2.5 flex flex-wrap gap-1">
          {discountPercent > 0 && (
            <Badge className="bg-red-600 font-bold text-white shadow">
              -{discountPercent}%
            </Badge>
          )}
          {product.is_new && (
            <Badge className="bg-amber-500 font-semibold text-stone-950 shadow">
              <Sparkles className="mr-0.5 size-3" />
              Mới
            </Badge>
          )}
          {product.is_featured && !product.is_new && (
            <Badge className="bg-stone-900/85 text-amber-200 shadow backdrop-blur">
              <Flame className="mr-0.5 size-3 text-orange-400" />
              Nổi bật
            </Badge>
          )}
          {isPizza && (
            <Badge
              variant="secondary"
              className="bg-white/90 text-red-700 shadow backdrop-blur dark:bg-stone-900/90 dark:text-red-300"
            >
              <Box className="mr-0.5 size-3" />
              3D
            </Badge>
          )}
        </div>

        {/* Favorite Heart */}
        <button
          type="button"
          onClick={handleToggleFav}
          aria-label="Yêu thích"
          className="absolute top-2.5 right-2.5 flex size-8 items-center justify-center rounded-full bg-white/90 text-stone-600 shadow transition hover:scale-110 hover:text-red-600 dark:bg-stone-900/90 dark:text-stone-300"
        >
          <Heart
            className={`size-4 ${isFavorited ? "fill-red-600 text-red-600" : ""}`}
          />
        </button>

        {/* Out of stock overlay */}
        {isOutOfStock && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/60 p-3 text-center backdrop-blur-[1px]">
            <Badge variant="destructive" className="px-3 py-1 text-xs font-bold">
              {branchReason || "Tạm hết hàng tại chi nhánh này"}
            </Badge>
          </div>
        )}
      </Link>

      <CardContent className="flex flex-1 flex-col justify-between gap-3.5 p-5">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-[13px] text-muted-foreground">
            <span className="font-semibold text-red-700 dark:text-red-400">
              {getCategoryLabel(product.category)}
            </span>
            {(product.sold_count ?? 0) > 0 && (
              <span>Đã bán {product.sold_count}</span>
            )}
          </div>

          <Link
            to="/products/$productId"
            params={{ productId: product.id }}
            className="uno-product-title line-clamp-2 text-foreground transition hover:text-red-600"
          >
            {product.name}
          </Link>

          <p className="line-clamp-2 text-[15px] leading-relaxed text-muted-foreground">
            {product.description}
          </p>

          {product.store_name && (
            <p className="flex items-center gap-1.5 pt-0.5 text-[13px] text-muted-foreground">
              <Store className="size-3.5 shrink-0" />
              <span className="truncate">
                {product.store_name}
                {product.store_district ? ` · ${product.store_district}` : ""}
              </span>
            </p>
          )}
        </div>

        <div className="flex items-end justify-between gap-2 border-t pt-3">
          <div>
            {product.compare_at_price &&
              product.compare_at_price > product.base_price && (
                <p className="text-[13.5px] text-muted-foreground line-through">
                  {formatVnd(product.compare_at_price)}
                </p>
              )}
            <p className="uno-price text-[#D9362B] dark:text-red-400">
              {formatVnd(product.base_price)}
            </p>
          </div>

          <Button
            disabled={isOutOfStock}
            asChild
            className="h-10 gap-1.5 rounded-xl bg-[#D9362B] px-4 text-[14.5px] font-bold text-white shadow-sm hover:bg-[#922820] active:scale-[0.98]"
          >
            <Link to="/products/$productId" params={{ productId: product.id }}>
              <ShoppingBag className="size-4" />
              {isPizza ? "Tùy chỉnh" : "Đặt ngay"}
            </Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
