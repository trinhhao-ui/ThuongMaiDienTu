import { useQuery } from "@tanstack/react-query"
import { createFileRoute } from "@tanstack/react-router"
import { Filter, Search, SlidersHorizontal, X } from "lucide-react"
import { useState } from "react"

import {
  CatalogService,
  type FulfillmentType,
  type ProductsPublic,
} from "@/client"
import { ProductCard } from "@/components/Catalog/ProductCard"
import {
  CardGridSkeleton,
  QueryEmptyState,
  QueryErrorState,
} from "@/components/Common/QueryState"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useBranch } from "@/contexts/BranchContext"
import { isLoggedIn } from "@/hooks/useAuth"
import { useDebounce } from "@/hooks/useDebounce"
import { PRODUCT_CATEGORIES } from "@/lib/categories"

type SortOption = "featured" | "bestseller" | "price_asc" | "price_desc" | "newest"

export const Route = createFileRoute("/_layout/menu")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { category?: string; q?: string; sort?: SortOption } => ({
    category: typeof search.category === "string" ? search.category : undefined,
    q: typeof search.q === "string" ? search.q : undefined,
    sort:
      typeof search.sort === "string" ? (search.sort as SortOption) : undefined,
  }),
  component: MenuCatalogPage,
  head: () => ({
    meta: [{ title: "Thực đơn Pizza & Combo - Unopizza" }],
  }),
})

function MenuCatalogPage() {
  const initialSearch = Route.useSearch()
  const { selectedBranch, openPicker } = useBranch()
  const [searchText, setSearchText] = useState(initialSearch.q ?? "")
  const debouncedQ = useDebounce(searchText, 300)
  const [category, setCategory] = useState(initialSearch.category ?? "")
  const [sort, setSort] = useState<SortOption>(initialSearch.sort ?? "featured")
  const [minPrice, setMinPrice] = useState("")
  const [maxPrice, setMaxPrice] = useState("")
  const [fulfillment, setFulfillment] = useState<"" | FulfillmentType>("")

  const productsQuery = useQuery({
    queryKey: [
      "public-products",
      selectedBranch?.id ?? "all",
      debouncedQ,
      category,
      sort,
      minPrice,
      maxPrice,
      fulfillment,
    ],
    queryFn: async (): Promise<ProductsPublic> => {
      const params = new URLSearchParams()
      if (debouncedQ.trim()) params.set("q", debouncedQ.trim())
      if (category) params.set("category", category)
      params.set("sort", sort)
      if (minPrice) params.set("min_price", minPrice)
      if (maxPrice) params.set("max_price", maxPrice)
      if (fulfillment) params.set("fulfillment_type", fulfillment)
      if (selectedBranch?.id) params.set("store_id", selectedBranch.id)
      params.set("limit", "100")
      const r = await fetch(`/api/v1/products?${params.toString()}`)
      if (!r.ok) throw new Error("Không tải được thực đơn")
      return r.json()
    },
  })

  const favoritesQuery = useQuery({
    queryKey: ["favorites"],
    queryFn: async () => (await CatalogService.listMyFavorites()).data,
    enabled: isLoggedIn(),
  })
  const favoriteIds = new Set(
    (favoritesQuery.data?.data ?? []).map((p) => p.id),
  )

  const hasFilters = Boolean(
    searchText || category || minPrice || maxPrice || fulfillment,
  )

  const resetFilters = () => {
    setSearchText("")
    setCategory("")
    setMinPrice("")
    setMaxPrice("")
    setFulfillment("")
    setSort("featured")
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Editorial Pizzeria Menu Hero Banner (Rich Woodfire Charcoal for instant focus) */}
      <div className="uno-woodfire-band relative overflow-hidden rounded-[26px] border border-[#3B2C25] p-6 shadow-xl sm:p-9">
        <div className="flex flex-wrap items-center justify-between gap-6">
          <div className="max-w-2xl space-y-2">
            <p className="font-display text-[13px] font-extrabold tracking-widest text-[#F4B860] uppercase">
              Thực đơn toàn hệ thống UnoPizza
            </p>
            <h1 className="uno-section-title text-[#FFF4E5]">
              Menu Pizza Thủ Công, Combo &amp; Món Ăn Kèm
            </h1>
            <p className="uno-body text-[#E7D8C9]">
              Tất cả chi nhánh UnoPizza phục vụ chung một thực đơn chuẩn Ý.{" "}
              {selectedBranch ? (
                <button
                  type="button"
                  onClick={() => openPicker()}
                  className="font-bold text-[#F4B860] underline underline-offset-4 hover:text-white"
                >
                  Đang xem tồn kho tại: {selectedBranch.name} (Đổi chi nhánh)
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => openPicker()}
                  className="font-bold text-[#F4B860] underline underline-offset-4 hover:text-white"
                >
                  Chọn chi nhánh gần bạn để kiểm tra tồn kho &amp; đặt hàng →
                </button>
              )}
            </p>
          </div>
          <div className="rounded-2xl border border-[#F4B860]/35 bg-white/10 px-6 py-4 text-center backdrop-blur">
            <p className="font-display text-4xl font-black text-[#F4B860]">
              {productsQuery.data?.count ?? 0}
            </p>
            <p className="text-[13px] font-bold text-[#FFF4E5]">
              Món đang phục vụ
            </p>
          </div>
        </div>
      </div>

      {/* Sticky Category Pill Strip */}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant={category === "" ? "default" : "outline"}
          className={
            category === ""
              ? "h-10 rounded-full bg-[#D9362B] px-5 text-[14px] font-bold text-white shadow-sm hover:bg-[#922820]"
              : "h-10 rounded-full border-[#ECDCC9] bg-white px-4 text-[14px] font-semibold text-[#29211D] hover:border-[#D9362B] hover:bg-[#FFF4E5] hover:text-[#D9362B] dark:bg-card dark:text-foreground"
          }
          onClick={() => setCategory("")}
        >
          Tất cả món
        </Button>
        {PRODUCT_CATEGORIES.map((cat) => (
          <Button
            key={cat.key}
            size="sm"
            variant={category === cat.key ? "default" : "outline"}
            className={
              category === cat.key
                ? "bg-red-600 text-white hover:bg-red-700"
                : "hover:border-red-300"
            }
            onClick={() => setCategory(cat.key)}
          >
            {cat.shortLabel}
          </Button>
        ))}
      </div>

      {/* Search, Price Range & Sort Toolbar */}
      <div className="grid gap-3 rounded-xl border bg-card p-4 shadow-sm md:grid-cols-[1.5fr_130px_130px_170px_170px_auto]">
        <div className="relative">
          <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
          <Input
            className="pl-9"
            placeholder="Tìm theo tên món (vd: Hải sản, Pepperoni, Combo...)"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />
        </div>
        <Input
          type="number"
          min={0}
          step={10000}
          placeholder="Giá từ (đ)"
          value={minPrice}
          onChange={(e) => setMinPrice(e.target.value)}
        />
        <Input
          type="number"
          min={0}
          step={10000}
          placeholder="Giá đến (đ)"
          value={maxPrice}
          onChange={(e) => setMaxPrice(e.target.value)}
        />
        <select
          className="rounded-md border bg-background px-3 py-2 text-sm"
          value={fulfillment}
          onChange={(e) => setFulfillment(e.target.value as "" | FulfillmentType)}
        >
          <option value="">Tất cả loại giao</option>
          <option value="INSTANT">Giao nóng (INSTANT)</option>
          <option value="STANDARD">Nguyên liệu DIY</option>
        </select>
        <div className="flex items-center gap-1.5">
          <SlidersHorizontal className="size-4 shrink-0 text-muted-foreground" />
          <select
            className="w-full rounded-md border bg-background px-2.5 py-2 text-sm"
            value={sort}
            onChange={(e) => setSort(e.target.value as SortOption)}
          >
            <option value="featured">Nổi bật nhất</option>
            <option value="bestseller">Bán chạy nhất</option>
            <option value="newest">Món mới nhất</option>
            <option value="price_asc">Giá tăng dần</option>
            <option value="price_desc">Giá giảm dần</option>
          </select>
        </div>
        {hasFilters && (
          <Button variant="ghost" size="sm" onClick={resetFilters} className="gap-1">
            <X className="size-4" />
            Xóa lọc
          </Button>
        )}
      </div>

      {/* Product Grid */}
      {productsQuery.isLoading ? (
        <CardGridSkeleton count={8} />
      ) : productsQuery.isError ? (
        <QueryErrorState
          title="Không tải được thực đơn"
          onRetry={() => productsQuery.refetch()}
        />
      ) : (productsQuery.data?.data ?? []).length === 0 ? (
        <QueryEmptyState
          icon={<Filter className="size-10 text-muted-foreground/50" />}
          title="Không có món nào khớp bộ lọc"
          description="Thử xóa bộ lọc giá hoặc chọn danh mục khác."
          action={
            <Button variant="outline" onClick={resetFilters}>
              Xem toàn bộ thực đơn
            </Button>
          }
        />
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {(productsQuery.data?.data ?? []).map((product) => (
            <ProductCard
              key={product.id}
              product={product}
              isFavorited={favoriteIds.has(product.id)}
            />
          ))}
        </div>
      )}
    </div>
  )
}
