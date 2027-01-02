import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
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
  Truck,
} from "lucide-react"
import { useEffect, useState } from "react"
import { toast } from "sonner"

import {
  AiSearchService,
  CartsService,
  CatalogService,
  type ProductPublic,
  ReviewsService,
  StoresService,
} from "@/client"
import {
  CardGridSkeleton,
  QueryEmptyState,
  QueryErrorState,
} from "@/components/Common/QueryState"
import { PizzaConfiguratorModal } from "@/components/PizzaConfiguratorModal"
import {
  InstantProductCard,
  StandardProductCard,
} from "@/components/Store/StoreProductCard"
import { Alert, AlertDescription } from "@/components/ui/alert"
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
import useAuth, { isLoggedIn } from "@/hooks/useAuth"
import { formatVnd } from "@/lib/format"

export const Route = createFileRoute("/_layout/stores/$storeId")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { productId?: string } => ({
    productId:
      typeof search.productId === "string" && search.productId.trim()
        ? search.productId
        : undefined,
  }),
  component: StoreMenuPage,
  head: () => ({
    meta: [{ title: "Thực đơn quán - Unopizza" }],
  }),
})

function StoreMenuPage() {
  const { storeId } = Route.useParams()
  const { productId } = Route.useSearch()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [configuringProduct, setConfiguringProduct] =
    useState<ProductPublic | null>(null)
  const [activeTab, setActiveTab] = useState("INSTANT")
  const [autoOpenedId, setAutoOpenedId] = useState<string | null>(null)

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

  const allProducts = productsQuery.data?.data ?? []
  const instantProducts = allProducts.filter(
    (p) => p.fulfillment_type === "INSTANT",
  )
  const standardProducts = allProducts.filter(
    (p) => p.fulfillment_type === "STANDARD",
  )

  const { user } = useAuth()
  const isAdmin = Boolean(user?.is_superuser || user?.role === "ADMIN")
  const isInternalRole = Boolean(
    isAdmin ||
      (user?.role && ["STORE_MANAGER", "STAFF"].includes(user.role)),
  )
  const managePath: "/admin" | "/merchant" = "/admin"

  useEffect(() => {
    if (!productId || autoOpenedId === productId || allProducts.length === 0) {
      return
    }
    const found = allProducts.find((p) => p.id === productId)
    if (!found) return
    setAutoOpenedId(productId)
    if (found.fulfillment_type === "INSTANT") {
      setActiveTab("INSTANT")
      if (!isInternalRole) {
        setConfiguringProduct(found)
      }
    } else {
      setActiveTab("STANDARD")
    }
  }, [productId, autoOpenedId, allProducts, isInternalRole])

  const addStandardMutation = useMutation({
    mutationFn: (id: string) =>
      CartsService.addCartItem({
        body: {
          product_id: id,
          quantity: 1,
          selected_modifier_ids: [],
          store_id: storeId,
        } as never,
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

  const handleAddStandard = (id: string) => {
    if (isInternalRole) {
      toast.info(
        "Tài khoản Admin / Nhân viên không dùng để đặt hàng. Hãy đăng nhập tài khoản Khách hàng để đặt món.",
      )
      return
    }
    if (!isLoggedIn()) {
      toast.info("Vui lòng đăng nhập để thêm sản phẩm vào giỏ hàng")
      const next = `${window.location.pathname}${window.location.search}`
      navigate({ to: "/login", search: { redirect: next } })
      return
    }
    addStandardMutation.mutate(id)
  }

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
  const storeOpen = store?.is_open_now ?? true

  if (storeQuery.isLoading) {
    return <CardGridSkeleton count={3} />
  }

  if (storeQuery.isError || !store) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" size="sm" asChild>
          <Link to="/">
            <ArrowLeft className="mr-1 size-4" />
            Quay lại danh sách quán
          </Link>
        </Button>
        <QueryErrorState
          title="Không tìm thấy cửa hàng"
          message="Cửa hàng không tồn tại hoặc hiện đang tạm ngưng hoạt động."
          onRetry={() => storeQuery.refetch()}
        />
      </div>
    )
  }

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

      <Card className="overflow-hidden pt-0">
        <div className="relative h-44 w-full overflow-hidden bg-muted/40 sm:h-52">
          <img
            src={store.cover_image_url || "/images/store-napoli.svg"}
            alt={store.name}
            className="h-full w-full object-cover"
          />
        </div>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl leading-none font-bold tracking-tight">
                  {store.name}
                </h1>
                <Badge
                  className={storeOpen ? "bg-emerald-600 text-white" : ""}
                  variant={storeOpen ? "default" : "secondary"}
                >
                  {storeOpen ? "Đang nhận đơn" : "Tạm ngưng / Đóng cửa"}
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
                <span className="flex items-center gap-1 text-orange-600">
                  <Truck className="size-3.5" />
                  Pizza tươi: AhaMove (20–35p) · DIY: GHN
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

      {!storeOpen && (
        <Alert className="border-amber-400 bg-amber-50 text-amber-950 dark:bg-amber-950/30 dark:text-amber-100">
          <AlertDescription className="text-sm">
            Bếp hiện đang tạm ngưng nhận đơn Pizza Tươi Giao Ngay. Bạn vẫn có
            thể đặt Nguyên Liệu &amp; DIY Kit (giao qua GHN).
          </AlertDescription>
        </Alert>
      )}

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="flex h-auto w-full flex-wrap justify-start">
          <TabsTrigger value="INSTANT" className="gap-1.5">
            <Flame className="size-4 text-orange-500" />
            Pizza Tươi Giao Ngay ({instantProducts.length})
          </TabsTrigger>
          <TabsTrigger value="STANDARD" className="gap-1.5">
            <Package className="size-4 text-blue-500" />
            Nguyên Liệu &amp; DIY Kit ({standardProducts.length})
          </TabsTrigger>
          <TabsTrigger value="REVIEWS" className="gap-1.5">
            <Star className="size-4 text-amber-500" />
            Đánh giá ({reviewsQuery.data?.count ?? 0})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="INSTANT" className="mt-4">
          {productsQuery.isLoading ? (
            <CardGridSkeleton count={3} />
          ) : productsQuery.isError ? (
            <QueryErrorState
              title="Không tải được thực đơn"
              onRetry={() => productsQuery.refetch()}
            />
          ) : instantProducts.length === 0 ? (
            <QueryEmptyState
              icon={<Pizza className="size-10 text-muted-foreground/50" />}
              title="Quán chưa mở bán Pizza Tươi Giao Ngay"
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {instantProducts.map((p) => (
                <InstantProductCard
                  key={p.id}
                  product={p}
                  storeOpen={storeOpen}
                  isInternalRole={isInternalRole}
                  managePath={managePath}
                  onConfigure={(prod) => {
                    if (isInternalRole) {
                      toast.info(
                        "Tài khoản Admin / Nhân viên không dùng để đặt hàng.",
                      )
                      return
                    }
                    setConfiguringProduct(prod)
                  }}
                />
              ))}
            </div>
          )}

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
                      className="flex flex-col justify-between gap-3 overflow-hidden rounded-lg border bg-background p-3"
                    >
                      <div className="flex gap-3">
                        <img
                          src={item.image_url || "/images/diy-kit.svg"}
                          alt={item.name}
                          className="size-16 shrink-0 rounded-md object-cover"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold">{item.name}</p>
                          <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                            {item.description}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-blue-600">
                          {formatVnd(item.base_price)}
                        </span>
                        {isInternalRole ? (
                          <Button
                            size="sm"
                            asChild
                            className="bg-[#3B261D] text-xs text-white hover:bg-[#2F1E16]"
                          >
                            <Link to={managePath}>Sửa / Đổi giá</Link>
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="secondary"
                            className="gap-1 text-xs"
                            disabled={addStandardMutation.isPending}
                            onClick={() => handleAddStandard(item.id)}
                          >
                            <PackagePlus className="size-3.5" />
                            Thêm vào Giỏ Nguyên Liệu
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}
        </TabsContent>

        <TabsContent value="STANDARD" className="mt-4">
          {productsQuery.isLoading ? (
            <CardGridSkeleton count={3} />
          ) : standardProducts.length === 0 ? (
            <QueryEmptyState
              icon={<Package className="size-10 text-muted-foreground/50" />}
              title="Quán chưa mở bán Nguyên Liệu / DIY Kit"
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {standardProducts.map((p) => (
                <StandardProductCard
                  key={p.id}
                  product={p}
                  isAdding={addStandardMutation.isPending}
                  isInternalRole={isInternalRole}
                  managePath={managePath}
                  onAdd={handleAddStandard}
                />
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="REVIEWS" className="mt-4">
          <div className="space-y-3">
            {reviewsQuery.isError ? (
              <QueryErrorState
                title="Không tải được đánh giá"
                onRetry={() => reviewsQuery.refetch()}
              />
            ) : (reviewsQuery.data?.data ?? []).length === 0 ? (
              <QueryEmptyState
                icon={<Star className="size-10 text-muted-foreground/50" />}
                title="Chưa có đánh giá nào cho cửa hàng này"
              />
            ) : (
              (reviewsQuery.data?.data ?? []).map((rev) => (
                <Card key={rev.id}>
                  <CardContent className="pt-4">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold">
                        {rev.customer_name || "Khách hàng ẩn danh"}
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
