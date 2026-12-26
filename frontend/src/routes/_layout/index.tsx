import { useQuery } from "@tanstack/react-query"
import { createFileRoute, Link } from "@tanstack/react-router"
import {
  Clock,
  MapPin,
  Search,
  Sparkles,
  Store as StoreIcon,
  Truck,
} from "lucide-react"
import { useState } from "react"

import { AiSearchService, type FulfillmentType, StoresService } from "@/client"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { formatVnd } from "@/lib/format"

export const Route = createFileRoute("/_layout/")({
  component: HomeMarketplace,
  head: () => ({
    meta: [{ title: "Khám phá & AI Search - Unopizza" }],
  }),
})

function HomeMarketplace() {
  // AI Semantic Search state
  const [semanticQuery, setSemanticQuery] = useState("")
  const [submittedQuery, setSubmittedQuery] = useState("")
  const [maxPrice, setMaxPrice] = useState("")
  const [searchType, setSearchType] = useState<"" | FulfillmentType>("")

  // Store filter state
  const [district, setDistrict] = useState("")
  const [onlyOpen, setOnlyOpen] = useState(false)

  const storesQuery = useQuery({
    queryKey: ["stores", district, onlyOpen],
    queryFn: async () =>
      (
        await StoresService.listPublicStores({
          query: {
            district: district.trim() || undefined,
            is_open_now: onlyOpen ? true : undefined,
          },
        })
      ).data,
  })

  const semanticSearchQuery = useQuery({
    queryKey: [
      "semantic-search",
      submittedQuery,
      maxPrice,
      searchType,
      district,
      onlyOpen,
    ],
    queryFn: async () =>
      (
        await AiSearchService.searchSemanticSearch({
          query: {
            q: submittedQuery,
            max_price: maxPrice ? Number(maxPrice) : undefined,
            fulfillment_type: searchType || undefined,
            district: district.trim() || undefined,
            is_open_now: onlyOpen || undefined,
            limit: 9,
          },
        })
      ).data,
    enabled: submittedQuery.trim().length > 0,
  })

  const handleSemanticSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setSubmittedQuery(semanticQuery.trim())
  }

  return (
    <div className="flex flex-col gap-8">
      {/* Hero + AI Semantic Search */}
      <Card className="border-orange-200 bg-gradient-to-br from-orange-50/80 via-background to-amber-50/40 dark:border-orange-900/40 dark:from-orange-950/30 dark:via-background">
        <CardHeader>
          <div className="flex items-center gap-2 text-orange-600">
            <Sparkles className="size-5" />
            <span className="text-xs font-semibold uppercase tracking-wider">
              AI Semantic Search · pgvector + Gemini Embedding
            </span>
          </div>
          <CardTitle className="text-2xl md:text-3xl">
            Tìm Pizza tươi nóng hoặc Nguyên liệu DIY theo ngữ nghĩa
          </CardTitle>
          <CardDescription>
            Thử gõ: &ldquo;pizza không cay cho trẻ con&rdquo;, &ldquo;xốt cà
            chua Ý làm pizza tại nhà&rdquo; hoặc lọc theo mức giá tối đa.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={handleSemanticSubmit}
            className="grid gap-3 md:grid-cols-[1fr_160px_160px_auto]"
          >
            <Input
              placeholder="Mô tả món bạn muốn ăn (vd: pizza phô mai không cay cho bé)..."
              value={semanticQuery}
              onChange={(e) => setSemanticQuery(e.target.value)}
            />
            <Input
              type="number"
              min={0}
              step={10000}
              placeholder="Giá tối đa (VND)"
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
            />
            <select
              className="rounded-md border bg-background px-3 py-2 text-sm"
              value={searchType}
              onChange={(e) =>
                setSearchType(e.target.value as "" | FulfillmentType)
              }
            >
              <option value="">Tất cả loại</option>
              <option value="INSTANT">Pizza Giao Ngay</option>
              <option value="STANDARD">Nguyên Liệu & DIY</option>
            </select>
            <Button
              type="submit"
              className="gap-1.5 bg-orange-600 hover:bg-orange-700"
            >
              <Search className="size-4" />
              Tìm AI
            </Button>
          </form>

          {submittedQuery && (
            <div className="mt-5">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-semibold">
                  Kết quả ngữ nghĩa cho &ldquo;{submittedQuery}&rdquo; (
                  {semanticSearchQuery.data?.count ?? 0})
                </h3>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setSubmittedQuery("")
                    setSemanticQuery("")
                  }}
                >
                  Xóa kết quả
                </Button>
              </div>
              {semanticSearchQuery.isLoading ? (
                <p className="text-sm text-muted-foreground">
                  Đang tìm kiếm vector...
                </p>
              ) : (semanticSearchQuery.data?.data ?? []).length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Không tìm thấy món phù hợp với bộ lọc hiện tại.
                </p>
              ) : (
                <div className="grid gap-3 md:grid-cols-3">
                  {(semanticSearchQuery.data?.data ?? []).map((hit) => (
                    <Card
                      key={hit.id}
                      className="flex flex-col justify-between overflow-hidden pt-0"
                    >
                      <div className="relative h-36 w-full overflow-hidden bg-muted/40">
                        <img
                          src={
                            hit.image_url ||
                            (hit.fulfillment_type === "INSTANT"
                              ? "/images/pizza-margherita.svg"
                              : "/images/diy-kit.svg")
                          }
                          alt={hit.name}
                          className="h-full w-full object-cover transition-transform duration-300 hover:scale-105"
                        />
                        <Badge
                          className="absolute top-2 left-2 shadow-sm"
                          variant={
                            hit.fulfillment_type === "INSTANT"
                              ? "default"
                              : "secondary"
                          }
                        >
                          {hit.fulfillment_type === "INSTANT"
                            ? "AhaMove · Giao Ngay"
                            : "GHN · DIY / Nguyên Liệu"}
                        </Badge>
                        <Badge
                          variant="secondary"
                          className="absolute top-2 right-2 bg-background/90 text-xs backdrop-blur"
                        >
                          Match {Math.round(hit.similarity_score * 100)}%
                        </Badge>
                      </div>
                      <CardHeader className="pb-2">
                        <CardTitle className="text-base">{hit.name}</CardTitle>
                        <CardDescription className="line-clamp-2 text-xs">
                          {hit.description}
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="flex items-center justify-between pt-0">
                        <div>
                          <p className="font-bold text-orange-600">
                            {formatVnd(hit.base_price)}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {hit.store_name} · {hit.store_district}
                          </p>
                        </div>
                        <Button size="sm" variant="outline" asChild>
                          <Link
                            to="/stores/$storeId"
                            params={{ storeId: hit.store_id }}
                          >
                            Xem quán
                          </Link>
                        </Button>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Store Directory */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold tracking-tight">
              Cửa hàng Pizza & Đối tác DIY
            </h2>
            <p className="text-sm text-muted-foreground">
              Chọn quán để tùy biến Pizza Half-and-Half hoặc mua nguyên liệu tự
              làm tại nhà
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Input
              className="w-48"
              placeholder="Lọc theo Quận (vd: Quận 1)"
              value={district}
              onChange={(e) => setDistrict(e.target.value)}
            />
            <Label className="flex cursor-pointer items-center gap-2 text-sm">
              <Checkbox
                checked={onlyOpen}
                onCheckedChange={(v) => setOnlyOpen(Boolean(v))}
              />
              Chỉ quán đang mở cửa
            </Label>
          </div>
        </div>

        {storesQuery.isLoading ? (
          <p className="text-sm text-muted-foreground">
            Đang tải danh sách gian hàng...
          </p>
        ) : (storesQuery.data?.data ?? []).length === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-muted-foreground">
              Chưa có cửa hàng nào khớp bộ lọc.
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {(storesQuery.data?.data ?? []).map((store) => (
              <Card
                key={store.id}
                className="flex flex-col justify-between overflow-hidden pt-0 transition hover:border-orange-400 hover:shadow-md"
              >
                <div className="relative h-36 w-full overflow-hidden bg-muted/40">
                  <img
                    src={store.cover_image_url || "/images/store-napoli.svg"}
                    alt={store.name}
                    className="h-full w-full object-cover"
                  />
                  <Badge
                    variant={store.is_open_now ? "default" : "secondary"}
                    className={
                      store.is_open_now
                        ? "absolute top-2.5 right-2.5 bg-emerald-600 text-white shadow-sm"
                        : "absolute top-2.5 right-2.5 shadow-sm"
                    }
                  >
                    {store.is_open_now ? "Đang mở" : "Đóng cửa"}
                  </Badge>
                </div>
                <CardHeader className="pb-3">
                  <div className="flex items-start gap-2.5">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-orange-100 text-orange-700 dark:bg-orange-950 dark:text-orange-300">
                      <StoreIcon className="size-5" />
                    </span>
                    <div className="min-w-0">
                      <CardTitle className="truncate text-lg">
                        {store.name}
                      </CardTitle>
                      <p className="flex items-center gap-1 text-xs text-muted-foreground">
                        <MapPin className="size-3 shrink-0" />
                        <span className="truncate">
                          {store.address}, {store.district}
                        </span>
                      </p>
                    </div>
                  </div>
                  <CardDescription className="mt-2 line-clamp-2">
                    {store.description ||
                      "Pizza tươi nướng lò & Nguyên liệu chính hãng"}
                  </CardDescription>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <Badge
                      variant="outline"
                      className="gap-1 border-orange-300 text-[11px] text-orange-700 dark:text-orange-300"
                    >
                      <Truck className="size-3" />
                      AhaMove 20–35p
                    </Badge>
                    <Badge
                      variant="outline"
                      className="gap-1 border-blue-300 text-[11px] text-blue-700 dark:text-blue-300"
                    >
                      <Truck className="size-3" />
                      GHN DIY
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="flex items-center justify-between border-t pt-4">
                  <span className="flex items-center gap-1 text-xs text-muted-foreground">
                    <Clock className="size-3.5" />
                    {store.open_time?.slice(0, 5)} –{" "}
                    {store.close_time?.slice(0, 5)}
                  </span>
                  <Button size="sm" asChild>
                    <Link to="/stores/$storeId" params={{ storeId: store.id }}>
                      Vào thực đơn
                    </Link>
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
