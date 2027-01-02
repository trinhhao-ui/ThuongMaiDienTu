import { useQuery } from "@tanstack/react-query"
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
import {
  ArrowRight,
  Box,
  ChefHat,
  Copy,
  Flame,
  Gift,
  Leaf,
  MapPin,
  Pizza,
  Search,
  Sparkles,
  Store as StoreIcon,
  TicketPercent,
  Truck,
  UtensilsCrossed,
} from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import {
  AiSearchService,
  CatalogService,
  type FulfillmentType,
  MarketingService,
  StoresService,
  VouchersService,
} from "@/client"
import { ProductCard } from "@/components/Catalog/ProductCard"
import { FreshlyBakedSeal } from "@/components/Common/BrandElements"
import {
  CardGridSkeleton,
  QueryEmptyState,
  QueryErrorState,
} from "@/components/Common/QueryState"
import { FlashSaleStrip } from "@/components/Marketing/FlashSaleStrip"
import { HeroBrandVideo } from "@/components/Marketing/HeroBrandVideo"
import { PizzaVideoStrip } from "@/components/Marketing/PizzaVideoStrip"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { type BranchInfo, useBranch } from "@/contexts/BranchContext"
import { isLoggedIn } from "@/hooks/useAuth"
import { formatVnd } from "@/lib/format"

export const Route = createFileRoute("/_layout/")({
  component: HomeMarketplace,
  head: () => ({
    meta: [{ title: "UnoPizza — Modern Italian Pizzeria & 3D Craft Studio" }],
  }),
})

const VISUAL_CATEGORIES = [
  {
    code: "PIZZA_SEAFOOD",
    label: "Pizza Hải Sản",
    sub: "Tôm, mực tươi & Pesto",
    img: "https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?auto=format&fit=crop&w=500&q=80",
  },
  {
    code: "PIZZA_SAUSAGE",
    label: "Pizza Thịt & Xúc Xích",
    sub: "Pepperoni & Xúc xích Đức",
    img: "https://images.unsplash.com/photo-1628840042765-356cda07504e?auto=format&fit=crop&w=500&q=80",
  },
  {
    code: "PIZZA_CHEESE",
    label: "Pizza Phô Mai",
    sub: "Mozzarella & 4 vị Ý",
    img: "https://images.unsplash.com/photo-1574071318508-1cdbab80d002?auto=format&fit=crop&w=500&q=80",
  },
  {
    code: "PIZZA_BEEF",
    label: "Pizza Bò Nướng",
    sub: "Bò BBQ khói & Bulgogi",
    img: "https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=500&q=80",
  },
  {
    code: "PIZZA_VEGGIE",
    label: "Pizza Rau Củ",
    sub: "Nấm tươi & Húng quế",
    img: "https://images.unsplash.com/photo-1571407970349-bc81e7e96d47?auto=format&fit=crop&w=500&q=80",
  },
  {
    code: "PASTA",
    label: "Mì Ý Thủ Công",
    sub: "Sốt kem & Bò bằm",
    img: "https://images.unsplash.com/photo-1621996346565-e3dbc646d9a9?auto=format&fit=crop&w=500&q=80",
  },
  {
    code: "CHICKEN_SIDES",
    label: "Gà & Món Ăn Kèm",
    sub: "Cánh gà BBQ & Khoai",
    img: "https://images.unsplash.com/photo-1527477396000-e27163b481c2?auto=format&fit=crop&w=500&q=80",
  },
  {
    code: "COMBO",
    label: "Combo Tiết Kiệm",
    sub: "Cặp đôi & Gia đình",
    img: "https://images.unsplash.com/photo-1604382354936-07c5d9983bd3?auto=format&fit=crop&w=500&q=80",
  },
]

function HomeMarketplace() {
  const [deliveryBarMode, setDeliveryBarMode] = useState<"DELIVERY" | "PICKUP">(
    "DELIVERY",
  )
  const [selectedStoreId, setSelectedStoreId] = useState<string>(() => {
    try {
      return localStorage.getItem("unopizza_selected_branch_id") || ""
    } catch {
      return ""
    }
  })
  const [deliveryAddressInput, setDeliveryAddressInput] = useState(
    "Quận 1, TP. Hồ Chí Minh",
  )

  const [semanticQuery, setSemanticQuery] = useState("")
  const [submittedQuery, setSubmittedQuery] = useState("")
  const [maxPrice, setMaxPrice] = useState("")
  const [searchType, setSearchType] = useState<"" | FulfillmentType>("")

  const bestsellersQuery = useQuery({
    queryKey: ["home-bestsellers", selectedStoreId || "all"],
    queryFn: async () =>
      (
        await CatalogService.listPublicProducts({
          query: {
            sort: "bestseller",
            fulfillment_type: "INSTANT",
            limit: 9,
            ...(selectedStoreId ? { store_id: selectedStoreId } : {}),
          },
        })
      ).data,
  })

  const campaignsQuery = useQuery({
    queryKey: ["home-campaigns-bento"],
    queryFn: async () => (await MarketingService.listActiveCampaigns()).data,
  })

  const combosQuery = useQuery({
    queryKey: ["home-combos", selectedStoreId || "all"],
    queryFn: async () =>
      (
        await CatalogService.listPublicProducts({
          query: {
            is_combo: true,
            limit: 6,
            ...(selectedStoreId ? { store_id: selectedStoreId } : {}),
          },
        })
      ).data,
  })

  const vouchersQuery = useQuery({
    queryKey: ["home-vouchers"],
    queryFn: async () => (await VouchersService.listActiveVouchers()).data,
  })

  const storesQuery = useQuery({
    queryKey: ["home-stores"],
    queryFn: async () => (await StoresService.listPublicStores()).data,
  })

  const favoritesQuery = useQuery({
    queryKey: ["favorites"],
    queryFn: async () => (await CatalogService.listMyFavorites()).data,
    enabled: isLoggedIn(),
  })
  const favoriteIds = new Set(
    (favoritesQuery.data?.data ?? []).map((p) => p.id),
  )

  const semanticSearchQuery = useQuery({
    queryKey: ["semantic-search", submittedQuery, maxPrice, searchType],
    queryFn: async () =>
      (
        await AiSearchService.searchSemanticSearch({
          query: {
            q: submittedQuery,
            max_price: maxPrice ? Number(maxPrice) : undefined,
            fulfillment_type: searchType || undefined,
            limit: 6,
          },
        })
      ).data,
    enabled: submittedQuery.trim().length > 0,
  })

  const handleSemanticSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setSubmittedQuery(semanticQuery.trim())
  }

  const navigate = useNavigate()
  const { requestSelectBranch } = useBranch()
  const stores = storesQuery.data?.data ?? []
  const activeStore =
    stores.find((s) => s.id === selectedStoreId) ?? stores[0] ?? null

  const handleSelectStore = (storeId: string) => {
    setSelectedStoreId(storeId)
    const found = stores.find((s) => s.id === storeId)
    if (found) {
      setDeliveryAddressInput(`${found.address}, ${found.district}`)
      void requestSelectBranch(found as BranchInfo)
    }
  }

  const bestsellers = bestsellersQuery.data?.data ?? []
  const spotlightPizza = bestsellers[0]
  const restBestsellers = bestsellers.slice(1, 9)
  const campaigns = campaignsQuery.data?.data ?? []
  const mainCampaign = campaigns[0]
  const sideCampaigns = campaigns.slice(1, 3)

  return (
    <div className="flex flex-col gap-12 sm:gap-16">
      {/* 1. Asymmetric Modern Italian Pizzeria Hero (65% Video Carousel + 35% Cream Editorial Panel) */}
      <HeroBrandVideo />

      {/* 2. Honest Artisan Trust Strip (Zero exaggerated guarantees) */}
      <section className="grid grid-cols-2 gap-3 rounded-2xl border border-[#ECDCC9] bg-white p-4 shadow-xs sm:grid-cols-4 sm:gap-4 sm:p-5 dark:border-border dark:bg-card">
        {[
          {
            icon: Flame,
            title: "Pizza nướng mới mỗi ngày",
            sub: "Nướng nóng ngay khi khách đặt",
            color: "text-[#D9362B] bg-[#FFF4E5]",
          },
          {
            icon: Leaf,
            title: "Nguyên liệu được lựa chọn",
            sub: "Phô mai Mozzarella & sốt cà chua Ý",
            color: "text-[#486846] bg-[#EDF5EC]",
          },
          {
            icon: Truck,
            title: "Giao hàng tận nơi",
            sub: "Đóng hộp giữ nhiệt hoặc nhận tại quán",
            color: "text-[#922820] bg-[#FFF4E5]",
          },
          {
            icon: Gift,
            title: "Nhiều combo tiết kiệm",
            sub: "Ưu đãi cặp đôi, gia đình & nhóm bạn",
            color: "text-[#BB8050] bg-[#FFF4E5]",
          },
        ].map((item) => {
          const Icon = item.icon
          return (
            <div key={item.title} className="flex items-center gap-3">
              <div
                className={`flex size-11 shrink-0 items-center justify-center rounded-xl ${item.color}`}
              >
                <Icon className="size-5" />
              </div>
              <div className="min-w-0">
                <p className="text-[14.5px] font-extrabold leading-tight text-[#29211D] dark:text-foreground">
                  {item.title}
                </p>
                <p className="mt-0.5 text-[13px] text-muted-foreground">
                  {item.sub}
                </p>
              </div>
            </div>
          )
        })}
      </section>

      {/* 3. Delivery / Pickup Bar + AI Dish Finder (Rich Woodfire Charcoal Focal Band) */}
      <section
        id="unopizza-order-bar"
        className="uno-woodfire-band grid gap-5 rounded-3xl border border-[#3B2C25] p-5 shadow-xl lg:grid-cols-12 sm:p-6"
      >
        <div className="space-y-3 lg:col-span-6">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-full bg-white/10 p-1 backdrop-blur">
              <button
                type="button"
                onClick={() => setDeliveryBarMode("DELIVERY")}
                className={`flex items-center gap-1.5 rounded-full px-4 py-1.5 text-[14px] font-bold transition ${
                  deliveryBarMode === "DELIVERY"
                    ? "bg-[#D9362B] text-white shadow-md"
                    : "text-[#FFF4E5]/80 hover:text-white"
                }`}
              >
                <Truck className="size-4" />
                Giao tận nơi
              </button>
              <button
                type="button"
                onClick={() => setDeliveryBarMode("PICKUP")}
                className={`flex items-center gap-1.5 rounded-full px-4 py-1.5 text-[14px] font-bold transition ${
                  deliveryBarMode === "PICKUP"
                    ? "bg-[#D9362B] text-white shadow-md"
                    : "text-[#FFF4E5]/80 hover:text-white"
                }`}
              >
                <StoreIcon className="size-4" />
                Đến lấy tại quán
              </button>
            </div>
          </div>
          <div className="space-y-2">
            {/* Multi-branch selector available in BOTH Delivery and Pickup modes */}
            <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
              <div className="relative flex-1">
                <StoreIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#F4B860]" />
                <select
                  aria-label="Chọn chi nhánh UnoPizza"
                  value={activeStore?.id ?? ""}
                  onChange={(e) => handleSelectStore(e.target.value)}
                  className="h-11 w-full rounded-xl border border-white/15 bg-[#2C211C] pr-3 pl-9 text-[14px] font-semibold text-white focus:border-[#F4B860]"
                >
                  {stores.map((st) => (
                    <option key={st.id} value={st.id} className="bg-[#1F1714] text-white">
                      {st.name} — {st.district} ({st.address})
                    </option>
                  ))}
                </select>
              </div>
              <Button
                type="button"
                className="h-11 shrink-0 rounded-xl bg-[#D9362B] px-5 text-[15px] font-extrabold text-white shadow-md hover:bg-[#B82A20]"
                onClick={async () => {
                  if (activeStore) {
                    await requestSelectBranch(activeStore as BranchInfo)
                  }
                  navigate({ to: "/menu" })
                }}
              >
                {deliveryBarMode === "PICKUP" ? "Đặt tại quán" : "Đặt ngay"}
              </Button>
            </div>

            {deliveryBarMode === "DELIVERY" ? (
              <div className="relative">
                <MapPin className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#F4B860]" />
                <Input
                  className="h-10 rounded-xl border-white/15 bg-white/10 pl-9 text-[14px] text-white placeholder:text-stone-300"
                  value={deliveryAddressInput}
                  onChange={(e) => setDeliveryAddressInput(e.target.value)}
                  placeholder="Nhập địa chỉ nhận bánh chi tiết của bạn..."
                />
              </div>
            ) : (
              activeStore && (
                <p className="flex items-center gap-1.5 text-[13px] text-[#E7D8C9]">
                  <MapPin className="size-3.5 text-[#F4B860]" />
                  <span>
                    Nhận tại: <strong className="text-white">{activeStore.address}, {activeStore.district}</strong> · Có {stores.length} chi nhánh đang mở cửa
                  </span>
                </p>
              )
            )}
          </div>
        </div>

        {/* AI Semantic Search */}
        <div className="space-y-3 border-t border-white/12 pt-4 lg:col-span-6 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6">
          <div className="flex items-center gap-1.5 text-[13px] font-extrabold tracking-wide text-[#F4B860] uppercase">
            <Sparkles className="size-4 text-[#F4B860]" />
            <span>Tìm món thông minh bằng AI (pgvector)</span>
          </div>
          <form
            onSubmit={handleSemanticSubmit}
            className="flex flex-wrap items-center gap-2 sm:flex-nowrap"
          >
            <Input
              className="h-11 flex-1 rounded-xl border-white/15 bg-white/10 text-[15px] text-white placeholder:text-stone-300"
              placeholder='Thử: "pizza phô mai không cay", "hải sản pesto"...'
              value={semanticQuery}
              onChange={(e) => setSemanticQuery(e.target.value)}
            />
            <Input
              type="number"
              min={0}
              step={10000}
              placeholder="Giá tối đa"
              className="h-11 w-28 rounded-xl border-white/15 bg-white/10 text-[14px] text-white placeholder:text-stone-300"
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
            />
            <select
              className="h-11 rounded-xl border border-white/15 bg-[#2C211C] px-2.5 text-[13.5px] text-white"
              value={searchType}
              onChange={(e) =>
                setSearchType(e.target.value as "" | FulfillmentType)
              }
            >
              <option value="">Tất cả</option>
              <option value="INSTANT">Giao nóng</option>
              <option value="STANDARD">DIY</option>
            </select>
            <Button
              type="submit"
              className="h-11 shrink-0 gap-1.5 rounded-xl bg-[#F4B860] px-4 text-[14.5px] font-extrabold text-[#1F1714] hover:bg-[#E89B3C]"
            >
              <Search className="size-4" />
              Tìm
            </Button>
          </form>
        </div>

        {/* AI Search Results Panel */}
        {submittedQuery && (
          <div className="border-t border-[#ECDCC9] pt-4 lg:col-span-12">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-[15px] font-bold">
                Gợi ý AI cho &ldquo;{submittedQuery}&rdquo; (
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
                Đóng kết quả
              </Button>
            </div>
            {semanticSearchQuery.isLoading ? (
              <CardGridSkeleton count={3} />
            ) : (semanticSearchQuery.data?.data ?? []).length === 0 ? (
              <QueryEmptyState
                title="Không tìm thấy món phù hợp"
                description="Thử từ khóa khác hoặc mở rộng mức giá."
              />
            ) : (
              <div className="grid gap-4 md:grid-cols-3">
                {(semanticSearchQuery.data?.data ?? []).map((hit) => (
                  <Card key={hit.id} className="overflow-hidden pt-0">
                    <div className="h-36 w-full overflow-hidden bg-muted">
                      <img
                        src={hit.image_url || "/images/pizza-margherita.svg"}
                        alt={hit.name}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <CardContent className="flex items-center justify-between gap-2 p-3.5">
                      <div className="min-w-0">
                        <p className="truncate font-bold">{hit.name}</p>
                        <p className="text-sm font-extrabold text-[#D9362B]">
                          {formatVnd(hit.base_price)}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        asChild
                        className="rounded-xl bg-[#D9362B] text-white hover:bg-[#922820]"
                      >
                        <Link
                          to="/products/$productId"
                          params={{ productId: hit.id }}
                        >
                          Xem 3D
                        </Link>
                      </Button>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 4. Asymmetric Promotional Campaigns Bento Grid */}
      {mainCampaign && (
        <section className="space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="uno-kicker">Chiến dịch nổi bật</p>
              <h2 className="uno-section-title mt-1">
                Ưu Đãi Độc Quyền Tại UnoPizza
              </h2>
            </div>
            <Button
              variant="link"
              asChild
              className="gap-1 p-0 text-[15px] font-bold text-[#D9362B]"
            >
              <Link to="/promotions">
                Xem tất cả khuyến mãi <ArrowRight className="size-4" />
              </Link>
            </Button>
          </div>

          <div className="grid gap-5 lg:grid-cols-12">
            {/* Large Left Campaign Banner */}
            <Link
              to={(mainCampaign.link_url as "/") || "/promotions"}
              className="group relative flex min-h-[340px] flex-col justify-end overflow-hidden rounded-3xl bg-[#29211D] p-7 text-white shadow-lg lg:col-span-7"
            >
              <img
                src={mainCampaign.banner_image_url}
                alt={mainCampaign.title}
                className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#29211D]/95 via-[#29211D]/35 to-transparent" />
              <div className="relative z-10 max-w-lg space-y-2.5">
                <Badge className="bg-[#D9362B] px-3 py-1 text-[12px] font-extrabold text-white">
                  {mainCampaign.badge_text || "HOT DEAL"}
                </Badge>
                <h3 className="text-2xl font-black leading-tight sm:text-3xl">
                  {mainCampaign.title}
                </h3>
                {mainCampaign.subtitle && (
                  <p className="text-[15px] text-[#FFF4E5]/90">
                    {mainCampaign.subtitle}
                  </p>
                )}
                <span className="inline-flex items-center gap-1.5 pt-1 text-[15px] font-extrabold text-[#F4C27F] group-hover:translate-x-1 transition">
                  Săn ưu đãi ngay <ArrowRight className="size-4" />
                </span>
              </div>
            </Link>

            {/* Stacked Right Secondary Campaigns */}
            <div className="grid gap-5 lg:col-span-5">
              {sideCampaigns.map((c) => (
                <Link
                  key={c.id}
                  to={(c.link_url as "/") || "/promotions"}
                  className="group relative flex min-h-[160px] flex-col justify-end overflow-hidden rounded-3xl bg-[#29211D] p-5 text-white shadow-md"
                >
                  <img
                    src={c.banner_image_url}
                    alt={c.title}
                    className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-r from-[#29211D]/92 via-[#29211D]/60 to-transparent" />
                  <div className="relative z-10 max-w-sm space-y-1.5">
                    <Badge className="bg-[#FFF4E5] text-[11px] font-extrabold text-[#922820]">
                      {c.badge_text || "ƯU ĐÃI"}
                    </Badge>
                    <h3 className="text-[19px] font-black leading-snug">
                      {c.title}
                    </h3>
                    <span className="inline-flex items-center gap-1 text-[13.5px] font-bold text-[#F4C27F]">
                      Khám phá <ArrowRight className="size-3.5" />
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* 5. Live Flash Sale Strip */}
      <FlashSaleStrip />

      {/* 6. Visual Food Category Showcase */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="uno-kicker">Khám phá hương vị</p>
            <h2 className="uno-section-title mt-1">Danh Mục Thực Đơn</h2>
          </div>
          <Button
            variant="link"
            asChild
            className="gap-1 p-0 text-[15px] font-bold text-[#D9362B]"
          >
            <Link to="/menu">
              Mở toàn bộ thực đơn <ArrowRight className="size-4" />
            </Link>
          </Button>
        </div>

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-8">
          {VISUAL_CATEGORIES.map((cat) => (
            <Link
              key={cat.code}
              to="/menu"
              search={{ category: cat.code } as never}
              className="group flex flex-col items-center gap-2.5 rounded-2xl border border-transparent bg-white p-3.5 text-center shadow-xs transition-all hover:-translate-y-1 hover:border-[#BB8050]/60 hover:bg-[#FFF4E5]/70 hover:shadow-md dark:bg-card"
            >
              <div className="relative size-20 overflow-hidden rounded-full border-2 border-[#FFF4E5] shadow-md ring-2 ring-[#BB8050]/25 transition group-hover:ring-[#D9362B]">
                <img
                  src={cat.img}
                  alt={cat.label}
                  loading="lazy"
                  className="h-full w-full object-cover transition duration-500 group-hover:scale-110"
                />
              </div>
              <div>
                <p className="text-[14px] font-extrabold leading-tight text-[#29211D] group-hover:text-[#D9362B] dark:text-foreground">
                  {cat.label}
                </p>
                <p className="mt-0.5 line-clamp-1 text-[12px] text-muted-foreground">
                  {cat.sub}
                </p>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* 7. Editorial Best Sellers Spotlight (1 Featured Signature Pizza + Grid) */}
      <section className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="uno-kicker">Được yêu thích nhất</p>
            <h2 className="uno-section-title mt-1">Pizza Bán Chạy Tại UnoPizza</h2>
          </div>
          <Button
            variant="outline"
            asChild
            className="rounded-full border-[#BB8050]/50 font-bold text-[#922820] hover:border-[#D9362B] hover:bg-[#FFF4E5]"
          >
            <Link to="/menu">
              Xem thêm món <ArrowRight className="ml-1.5 size-4" />
            </Link>
          </Button>
        </div>

        {bestsellersQuery.isLoading ? (
          <CardGridSkeleton count={4} />
        ) : bestsellersQuery.isError ? (
          <QueryErrorState
            title="Không tải được danh sách Pizza bán chạy"
            onRetry={() => bestsellersQuery.refetch()}
          />
        ) : (
          <div className="space-y-6">
            {/* Hero Spotlight Signature Card */}
            {spotlightPizza && (
              <div className="grid overflow-hidden rounded-3xl border border-[#ECDCC9] bg-white shadow-md lg:grid-cols-12 dark:border-border dark:bg-card">
                <Link
                  to="/products/$productId"
                  params={{ productId: spotlightPizza.id }}
                  className="group relative min-h-[280px] overflow-hidden bg-[#FFF4E5] lg:col-span-6"
                >
                  <img
                    src={spotlightPizza.image_url || "/images/pizza-margherita.svg"}
                    alt={spotlightPizza.name}
                    className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                  />
                  <div className="absolute top-4 left-4 flex gap-2">
                    <Badge className="rounded-full bg-[#D9362B] px-3.5 py-1 text-[12.5px] font-extrabold text-white shadow">
                      <Flame className="mr-1 size-3.5" />
                      Chef&apos;s Signature · Best Seller
                    </Badge>
                    <Badge className="rounded-full bg-[#486846] px-3 py-1 text-[12px] font-bold text-white shadow">
                      <Box className="mr-1 size-3.5" />
                      3D Interactive
                    </Badge>
                  </div>
                </Link>

                <div className="flex flex-col justify-between p-6 sm:p-8 lg:col-span-6">
                  <div className="space-y-3">
                    <p className="uno-kicker">Món bán chạy số 1</p>
                    <Link
                      to="/products/$productId"
                      params={{ productId: spotlightPizza.id }}
                      className="block font-display text-2xl font-black text-[#29211D] transition hover:text-[#D9362B] sm:text-3xl dark:text-foreground"
                    >
                      {spotlightPizza.name}
                    </Link>
                    <p className="uno-body text-muted-foreground">
                      {spotlightPizza.description}
                    </p>
                    <div className="flex flex-wrap items-center gap-3 pt-1 text-[13.5px] text-muted-foreground">
                      <span className="rounded-full bg-[#FFF4E5] px-3 py-1 font-bold text-[#922820]">
                        Đã bán {spotlightPizza.sold_count} chiếc
                      </span>
                      <span>Tùy chọn Size S/M/L · Đế mỏng / Viền xúc xích</span>
                    </div>
                  </div>

                  <div className="mt-6 flex flex-wrap items-end justify-between gap-4 border-t border-[#ECDCC9] pt-5">
                    <div>
                      {spotlightPizza.compare_at_price &&
                        spotlightPizza.compare_at_price > spotlightPizza.base_price && (
                          <p className="text-sm text-muted-foreground line-through">
                            {formatVnd(spotlightPizza.compare_at_price)}
                          </p>
                        )}
                      <p className="uno-price text-[#D9362B]">
                        {formatVnd(spotlightPizza.base_price)}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2.5">
                      <Button
                        variant="outline"
                        asChild
                        className="h-11 rounded-xl border-[#BB8050] font-bold text-[#922820] hover:bg-[#FFF4E5]"
                      >
                        <Link
                          to="/products/$productId"
                          params={{ productId: spotlightPizza.id }}
                        >
                          <Box className="mr-1.5 size-4" />
                          Tùy chỉnh 3D
                        </Link>
                      </Button>
                      <Button
                        asChild
                        className="h-11 rounded-xl bg-[#D9362B] px-6 text-[15px] font-extrabold text-white shadow-md hover:bg-[#922820]"
                      >
                        <Link
                          to="/products/$productId"
                          params={{ productId: spotlightPizza.id }}
                        >
                          Đặt hàng ngay
                        </Link>
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Remaining Best Sellers Grid */}
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {restBestsellers.map((p) => (
                <ProductCard
                  key={p.id}
                  product={p}
                  isFavorited={favoriteIds.has(p.id)}
                />
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 8. UnoPizza Brand Story Band (Dramatic Woodfire Charcoal Editorial Contrast) */}
      <section className="uno-woodfire-band overflow-hidden rounded-[28px] border border-[#3B2C25] p-7 shadow-2xl sm:p-10 lg:p-12">
        <div className="grid items-center gap-8 lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-6">
            <div className="flex items-center gap-3">
              <FreshlyBakedSeal className="size-16" variant="dark" />
              <div>
                <p className="font-display text-[13px] font-extrabold tracking-widest text-[#F4B860] uppercase">
                  Câu chuyện thương hiệu
                </p>
                <h2 className="uno-section-title text-[#FFF4E5]">
                  Phong Cách Làm Bánh Thủ Công Của UnoPizza
                </h2>
              </div>
            </div>
            <p className="uno-body text-[#E7D8C9]">
              Tại UnoPizza, mỗi chiếc bánh bắt đầu từ khối bột tươi nhào tay,
              cân chỉnh tỷ lệ sốt cà chua và phô mai Mozzarella hài hòa trước
              khi đưa vào lò nướng nhiệt độ cao. Chúng tôi kết hợp tinh thần bếp
              Ý hiện đại với trải nghiệm tùy chỉnh <strong className="text-[#F4B860]">Pizza 3D trực quan</strong>{" "}
              để khách hàng nhìn rõ kích thước, loại đế và từng topping mình chọn.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-white/10 bg-white/8 p-4 backdrop-blur-sm">
                <ChefHat className="mb-2 size-5 text-[#F4B860]" />
                <p className="font-bold text-white">Chế biến khi có đơn</p>
                <p className="mt-0.5 text-[13.5px] text-[#D8C7B7]">
                  Không nướng sẵn để nguội — bánh được làm mới và theo dõi qua
                  Pizza Tracker 8 bước.
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/8 p-4 backdrop-blur-sm">
                <UtensilsCrossed className="mb-2 size-5 text-[#74A671]" />
                <p className="font-bold text-white">Minh bạch nguyên liệu</p>
                <p className="mt-0.5 text-[13.5px] text-[#D8C7B7]">
                  Hiển thị rõ thành phần, mức độ cay, thông tin dị ứng và giá
                  từng tùy chọn topping.
                </p>
              </div>
            </div>
            <Button
              asChild
              className="h-11 rounded-full bg-[#D9362B] px-6 font-extrabold text-white shadow-lg shadow-[#D9362B]/30 hover:bg-[#B82A20]"
            >
              <Link to="/about">
                Tìm hiểu thêm về UnoPizza <ArrowRight className="ml-2 size-4" />
              </Link>
            </Button>
          </div>

          <div className="grid grid-cols-2 gap-4 lg:col-span-6">
            <div className="overflow-hidden rounded-3xl shadow-md">
              <img
                src="https://images.unsplash.com/photo-1574071318508-1cdbab80d002?auto=format&fit=crop&w=800&q=80"
                alt="Pizza nướng lò củi UnoPizza"
                className="h-64 w-full object-cover sm:h-72"
              />
            </div>
            <div className="mt-6 overflow-hidden rounded-3xl shadow-md">
              <img
                src="https://images.unsplash.com/photo-1628840042765-356cda07504e?auto=format&fit=crop&w=800&q=80"
                alt="Pizza Pepperoni phô mai UnoPizza"
                className="h-64 w-full object-cover sm:h-72"
              />
            </div>
          </div>
        </div>
      </section>

      {/* 9. Value Combos Section */}
      {(combosQuery.data?.data ?? []).length > 0 && (
        <section className="space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="uno-kicker">Ăn ngon tiết kiệm hơn</p>
              <h2 className="uno-section-title mt-1">
                Combo Cá Nhân, Cặp Đôi &amp; Gia Đình
              </h2>
            </div>
            <Button
              variant="link"
              asChild
              className="gap-1 p-0 text-[15px] font-bold text-[#D9362B]"
            >
              <Link to="/menu" search={{ category: "COMBO" } as never}>
                Xem tất cả Combo <ArrowRight className="size-4" />
              </Link>
            </Button>
          </div>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {(combosQuery.data?.data ?? []).map((c) => (
              <ProductCard
                key={c.id}
                product={c}
                isFavorited={favoriteIds.has(c.id)}
              />
            ))}
          </div>
        </section>
      )}

      {/* 10. UnoPizza Live Video Shorts */}
      <PizzaVideoStrip />

      {/* 11. Active Vouchers Strip */}
      {(vouchersQuery.data?.data ?? []).length > 0 && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="uno-kicker">Mã giảm giá áp dụng ngay</p>
              <h2 className="uno-section-title mt-1 flex items-center gap-2">
                <TicketPercent className="size-7 text-[#D9362B]" />
                Kho Voucher Đang Hoạt Động
              </h2>
            </div>
            <Button
              variant="link"
              asChild
              className="gap-1 p-0 text-[15px] font-bold text-[#D9362B]"
            >
              <Link to="/promotions">
                Tất cả ưu đãi <ArrowRight className="size-4" />
              </Link>
            </Button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {(vouchersQuery.data?.data ?? []).slice(0, 6).map((v) => (
              <div
                key={v.id}
                className="flex items-center justify-between gap-3 rounded-2xl border-2 border-dashed border-[#BB8050]/55 bg-white p-4 shadow-xs transition hover:border-[#D9362B] dark:bg-card"
              >
                <div className="space-y-1">
                  <Badge className="bg-[#D9362B] text-[11.5px] font-bold text-white">
                    {v.discount_type === "FREESHIP"
                      ? "FREESHIP"
                      : v.discount_type === "PERCENT"
                        ? `GIẢM ${v.discount_value}%`
                        : `GIẢM ${formatVnd(v.discount_value)}`}
                  </Badge>
                  <p className="font-mono text-lg font-black text-[#922820] dark:text-amber-300">
                    {v.code}
                  </p>
                  <p className="text-[13px] text-muted-foreground">
                    Đơn từ {formatVnd(v.min_order_amount)}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="shrink-0 gap-1.5 rounded-xl border-[#D9362B]/40 font-bold text-[#D9362B] hover:bg-[#D9362B] hover:text-white"
                  onClick={() => {
                    navigator.clipboard?.writeText(v.code)
                    toast.success(`Đã sao chép mã ${v.code}`)
                  }}
                >
                  <Copy className="size-3.5" />
                  Lưu mã
                </Button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 12. Store Branches */}
      {(storesQuery.data?.data ?? []).length > 0 && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="uno-kicker">Hệ thống cửa hàng</p>
              <h2 className="uno-section-title mt-1">
                Các Bếp UnoPizza Đang Phục Vụ
              </h2>
            </div>
            <Button
              variant="link"
              asChild
              className="gap-1 p-0 text-[15px] font-bold text-[#D9362B]"
            >
              <Link to="/about">
                Xem thông tin cửa hàng <ArrowRight className="size-4" />
              </Link>
            </Button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {(storesQuery.data?.data ?? []).slice(0, 6).map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={async () => {
                  await requestSelectBranch(st as BranchInfo)
                  navigate({ to: "/menu" })
                }}
                className="group flex items-start gap-3.5 rounded-2xl border border-[#ECDCC9] bg-white p-4 text-left shadow-xs transition hover:-translate-y-0.5 hover:border-[#D9362B] hover:shadow-md dark:border-border dark:bg-card"
              >
                <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[#FFF4E5] text-[#D9362B]">
                  <Pizza className="size-5" />
                </div>
                <div className="min-w-0 space-y-1">
                  <p className="truncate text-[16px] font-extrabold text-[#29211D] group-hover:text-[#D9362B] dark:text-foreground">
                    {st.name}
                  </p>
                  <p className="line-clamp-1 text-[13.5px] text-muted-foreground">
                    {st.address}
                  </p>
                  <p className="text-[12.5px] font-semibold text-[#486846] dark:text-emerald-400">
                    ● {st.district} · Đang nhận đơn
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
