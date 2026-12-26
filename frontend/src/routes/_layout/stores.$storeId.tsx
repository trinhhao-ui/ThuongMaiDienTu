import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { createFileRoute, Link } from "@tanstack/react-router"
import { AxiosError } from "axios"
import {
  ArrowLeft,
  Clock,
  Flame,
  MapPin,
  Package,
  PackagePlus,
  Pizza,
  Sparkles,
  Star,
} from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import {
  AiSearchService,
  CartsService,
  CatalogService,
  type ProductPublic,
  ReviewsService,
  StoresService,
} from "@/client"
import { PizzaConfiguratorModal } from "@/components/PizzaConfiguratorModal"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { formatVnd } from "@/lib/format"

export const Route = createFileRoute("/_layout/stores/$storeId")({
  component: StoreMenuPage,
  head: () => ({
    meta: [{ title: "Thực đơn quán - Unopizza" }],
  }),
})

function StoreMenuPage() {
  const { storeId } = Route.useParams()
  const queryClient = useQueryClient()
  const [configuringProduct, setConfiguringProduct] =
    useState<ProductPublic | null>(null)

  const storeQuery = useQuery({
    queryKey: ["store", storeId],
    queryFn: async () =>
      (await StoresService.getPublicStore({ path: { store_id: storeId } }))
        .data,
  })

  const productsQuery = useQuery({
    queryKey: ["store-products", storeId],
    queryFn: async () =>
      (
        await CatalogService.listStoreProducts({
          path: { store_id: storeId },
        })
      ).data,
  })

  const reviewsQuery = useQuery({
    queryKey: ["store-reviews", storeId],
    queryFn: async () =>
      (
        await ReviewsService.listStoreReviews({
          path: { store_id: storeId },
        })
      ).data,
  })

  const addStandardMutation = useMutation({
    mutationFn: (productId: string) =>
      CartsService.addCartItem({
        body: {
          product_id: productId,
          quantity: 1,
          selected_modifier_ids: [],
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cart"] })
      toast.success("Đã thêm vào Giỏ Nguyên Liệu & DIY (STANDARD)!")
    },
    onError: (err) => {
      const detail =
        err instanceof AxiosError
          ? (err.response?.data as { detail?: string })?.detail
          : undefined
      toast.error(detail || "Sản phẩm đã hết hàng hoặc không hợp lệ")
    },
  })

  const allProducts = productsQuery.data?.data ?? []
  const instantProducts = allProducts.filter(
    (p) => p.fulfillment_type === "INSTANT",
  )
  const standardProducts = allProducts.filter(
    (p) => p.fulfillment_type === "STANDARD",
  )

  const featuredInstantId = instantProducts[0]?.id
  const storeCrossSellQuery = useQuery({
    queryKey: ["store-cross-sell", featuredInstantId],
    queryFn: async () =>
      (
        await AiSearchService.searchProductCrossSell({
          path: { product_id: featuredInstantId! },
          query: { limit: 3 },
        })
      ).data,
    enabled: Boolean(featuredInstantId),
  })

  const store = storeQuery.data

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="sm" asChild>
          <Link to="/">
            <ArrowLeft className="mr-1 size-4" />
            Quay lại danh sách quán
          </Link>
        </Button>
      </div>

      {store && (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <CardTitle className="text-2xl">{store.name}</CardTitle>
                  <Badge
                    className={
                      store.is_open_now ? "bg-emerald-600 text-white" : ""
                    }
                    variant={store.is_open_now ? "default" : "secondary"}
                  >
                    {store.is_open_now
                      ? "Đang nhận đơn"
                      : "Tạm ngưng / Đóng cửa"}
                  </Badge>
                </div>
                <CardDescription className="mt-1">
                  {store.description}
                </CardDescription>
                <div className="mt-3 flex flex-wrap gap-4 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1">
                    <MapPin className="size-3.5" />
                    {store.address}, {store.district}
                  </span>
                  <span className="flex items-center gap-1">
                    <Clock className="size-3.5" />
                    {store.open_time?.slice(0, 5)} –{" "}
                    {store.close_time?.slice(0, 5)}
                  </span>
                  {reviewsQuery.data && reviewsQuery.data.count > 0 && (
                    <span className="flex items-center gap-1 font-medium text-amber-600">
                      <Star className="size-3.5 fill-amber-500" />
                      {reviewsQuery.data.average_rating} (
                      {reviewsQuery.data.count} đánh giá)
                    </span>
                  )}
                </div>
              </div>
            </div>
          </CardHeader>
        </Card>
      )}

      <Tabs defaultValue="INSTANT">
        <TabsList>
          <TabsTrigger value="INSTANT" className="gap-1.5">
            <Flame className="size-4 text-orange-500" />
            Pizza Tươi Giao Ngay ({instantProducts.length})
          </TabsTrigger>
          <TabsTrigger value="STANDARD" className="gap-1.5">
            <Package className="size-4 text-blue-500" />
            Nguyên Liệu & DIY Kit ({standardProducts.length})
          </TabsTrigger>
          <TabsTrigger value="REVIEWS" className="gap-1.5">
            <Star className="size-4 text-amber-500" />
            Đánh giá ({reviewsQuery.data?.count ?? 0})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="INSTANT" className="mt-4">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {instantProducts.map((p) => (
              <Card key={p.id} className="flex flex-col justify-between">
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <Badge
                      variant="outline"
                      className="border-orange-400 text-orange-600"
                    >
                      INSTANT
                    </Badge>
                    {p.is_half_eligible && (
                      <Badge variant="secondary">Hỗ trợ Half-and-Half</Badge>
                    )}
                  </div>
                  <CardTitle className="mt-2 text-lg">{p.name}</CardTitle>
                  <CardDescription className="line-clamp-3">
                    {p.description}
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex items-center justify-between border-t pt-4">
                  <span className="text-lg font-bold text-orange-600">
                    {formatVnd(p.base_price)}
                  </span>
                  <Button
                    size="sm"
                    className="gap-1.5 bg-orange-600 hover:bg-orange-700"
                    onClick={() => setConfiguringProduct(p)}
                  >
                    <Pizza className="size-4" />
                    Tùy biến & Đặt
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>

          {storeCrossSellQuery.data &&
            storeCrossSellQuery.data.data.length > 0 && (
              <Card className="mt-6 border-blue-200 bg-blue-50/30 dark:border-blue-900/50 dark:bg-blue-950/20">
                <CardHeader className="pb-3">
                  <CardTitle className="flex items-center gap-2 text-base text-blue-700 dark:text-blue-300">
                    <Sparkles className="size-4" />
                    Gợi ý Cross-sell từ quán này (tự đẩy vào Giỏ Nguyên Liệu)
                  </CardTitle>
                  <CardDescription>
                    Thêm xốt hoặc DIY Kit mà không làm gián đoạn Giỏ Pizza Giao
                    Ngay của bạn
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid gap-3 md:grid-cols-3">
                  {storeCrossSellQuery.data.data.map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-col justify-between gap-3 rounded-lg border bg-background p-3"
                    >
                      <div>
                        <p className="font-semibold text-sm">{item.name}</p>
                        <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                          {item.description}
                        </p>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-sm text-blue-600">
                          {formatVnd(item.base_price)}
                        </span>
                        <Button
                          size="sm"
                          variant="secondary"
                          className="gap-1 text-xs"
                          disabled={addStandardMutation.isPending}
                          onClick={() => addStandardMutation.mutate(item.id)}
                        >
                          <PackagePlus className="size-3.5" />
                          Thêm vào Giỏ Nguyên Liệu
                        </Button>
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}
        </TabsContent>

        <TabsContent value="STANDARD" className="mt-4">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {standardProducts.map((p) => {
              const outOfStock = (p.stock_quantity ?? 0) <= 0
              return (
                <Card key={p.id} className="flex flex-col justify-between">
                  <CardHeader>
                    <div className="flex items-center justify-between gap-2">
                      <Badge
                        variant="outline"
                        className="border-blue-400 text-blue-600"
                      >
                        STANDARD · DIY
                      </Badge>
                      <Badge variant={outOfStock ? "destructive" : "secondary"}>
                        {outOfStock ? "Hết hàng" : `Kho: ${p.stock_quantity}`}
                      </Badge>
                    </div>
                    <CardTitle className="mt-2 text-lg">{p.name}</CardTitle>
                    <CardDescription className="line-clamp-3">
                      {p.description}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex items-center justify-between border-t pt-4">
                    <span className="text-lg font-bold text-blue-600">
                      {formatVnd(p.base_price)}
                    </span>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="gap-1.5"
                      disabled={outOfStock || addStandardMutation.isPending}
                      onClick={() => addStandardMutation.mutate(p.id)}
                    >
                      <PackagePlus className="size-4" />
                      Thêm Giỏ Nguyên Liệu
                    </Button>
                  </CardContent>
                </Card>
              )
            })}
          </div>
        </TabsContent>

        <TabsContent value="REVIEWS" className="mt-4">
          <div className="space-y-3">
            {(reviewsQuery.data?.data ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Chưa có đánh giá nào cho cửa hàng này.
              </p>
            ) : (
              (reviewsQuery.data?.data ?? []).map((rev) => (
                <Card key={rev.id}>
                  <CardContent className="pt-4">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-sm">
                        {rev.customer_name || "Khách hàng"}
                      </span>
                      <span className="flex items-center gap-1 text-sm font-medium text-amber-500">
                        <Star className="size-4 fill-amber-500" />
                        {rev.rating}/5
                      </span>
                    </div>
                    {rev.comment && (
                      <p className="mt-2 text-sm text-muted-foreground">
                        {rev.comment}
                      </p>
                    )}
                  </CardContent>
                </Card>
              ))
            )}
          </div>
        </TabsContent>
      </Tabs>

      <PizzaConfiguratorModal
        product={configuringProduct}
        halfCandidates={instantProducts}
        onClose={() => setConfiguringProduct(null)}
      />
    </div>
  )
}
