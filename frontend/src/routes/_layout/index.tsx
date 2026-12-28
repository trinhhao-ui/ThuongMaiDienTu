import { useQuery } from "@tanstack/react-query"
import { createFileRoute, Link } from "@tanstack/react-router"
import {
  ArrowRight,
  Clock,
  Flame,
  MapPin,
  Phone,
  Pizza,
  Search,
  Sparkles,
  Star,
  Store as StoreIcon,
  TicketPercent,
  Truck,
} from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import { AiSearchService, type FulfillmentType, StoresService } from "@/client"
import {
  CardGridSkeleton,
  QueryEmptyState,
  QueryErrorState,
} from "@/components/Common/QueryState"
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
import useAuth from "@/hooks/useAuth"
import { useDebounce } from "@/hooks/useDebounce"
import { formatVnd } from "@/lib/format"

export const Route = createFileRoute("/_layout/")({
  component: HomeMarketplace,
  head: () => ({
    meta: [{ title: "UnoPizza — Tự Tạo Pizza Thủ Công & Giao Nóng 450°C" }],
  }),
})

const FEATURED_REVIEWS = [
  {
    name: "Nguyễn Minh Anh",
    role: "Khách hàng Quận 1",
    rating: 5,
    comment:
      "Tính năng tự tạo pizza cực thích! Mình chọn đế viền phô mai + sốt Pesto + pepperoni, nấm và ô liu đen — bánh giao tới nóng hổi y hệt lúc chọn trên web.",
  },
  {
    name: "Trần Quốc Bảo",
    role: "Khách hàng Quận 3",
    rating: 5,
    comment:
      "Giao hàng chỉ 25 phút, vỏ bánh kiểu Napoli phồng giòn xém cạnh rất chuẩn. Áp thêm mã UNOPIZZA30 giảm 30% siêu hời!",
  },
  {
    name: "Lê Hoàng Yến",
    role: "Khách hàng Thủ Đức",
    rating: 5,
    comment:
      "Đặt cả pizza tươi lẫn bộ DIY Kit tự nướng cuối tuần cho bé ở nhà. Phô mai Mozzarella kéo sợi thơm béo không ngấy.",
  },
]

function HomeMarketplace() {
  const [semanticQuery, setSemanticQuery] = useState("")
  const [submittedQuery, setSubmittedQuery] = useState("")
  const [maxPrice, setMaxPrice] = useState("")
  const [searchType, setSearchType] = useState<"" | FulfillmentType>("")

  const { user } = useAuth()
  const isAdmin = Boolean(user?.is_superuser || user?.role === "ADMIN")
  const isInternalRole = Boolean(isAdmin || user?.role === "MERCHANT")
  const [district, setDistrict] = useState("")
  const debouncedDistrict = useDebounce(district, 350)
  const [onlyOpen, setOnlyOpen] = useState(false)

  const storesQuery = useQuery({
    queryKey: ["stores", debouncedDistrict, onlyOpen],
    queryFn: async () =>
      (
        await StoresService.listPublicStores({
          query: {
            district: debouncedDistrict.trim() || undefined,
            is_open_now: onlyOpen ? true : undefined,
          },
        })
      ).data,
  })

  const bestsellerQuery = useQuery({
    queryKey: ["home-bestsellers"],
    queryFn: async () =>
      (
        await AiSearchService.searchSemanticSearch({
          query: { q: "pizza", limit: 6 },
        })
      ).data,
  })

  const semanticSearchQuery = useQuery({
    queryKey: [
      "semantic-search",
      submittedQuery,
      maxPrice,
      searchType,
      debouncedDistrict,
      onlyOpen,
    ],
    queryFn: async () =>
      (
        await AiSearchService.searchSemanticSearch({
          query: {
            q: submittedQuery,
            max_price: maxPrice ? Number(maxPrice) : undefined,
            fulfillment_type: searchType || undefined,
            district: debouncedDistrict.trim() || undefined,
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
    <div className="flex flex-col gap-10">
      {/* ================= HERO BANNER (INSPIRED BY REFERENCE VIDEO 0s) ================= */}
      <section className="relative overflow-hidden rounded-3xl border border-[#E6D8C5] bg-gradient-to-br from-[#FFFDF9] via-[#FAF2E6] to-[#F3E3CD] p-6 shadow-sm sm:p-10 lg:p-12">
        <div className="grid items-center gap-8 lg:grid-cols-[1.1fr_0.9fr]">
          <div className="space-y-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#E6C7A8] bg-white/85 px-3.5 py-1.5 text-xs font-bold uppercase tracking-[0.16em] text-[#C83E2B]">
              <Flame className="size-3.5" />
              Đặt trực tuyến · Giao nóng 20–35 phút
            </div>

            <h1 className="font-serif text-4xl font-extrabold leading-[1.12] tracking-tight text-[#2F1E16] sm:text-5xl lg:text-6xl">
              Your pizza,{" "}
              <span className="italic text-[#C83E2B]">made by hand.</span>
            </h1>

            <p className="max-w-xl text-base leading-relaxed text-[#6B4F3E]">
              Tự tay chọn từng lớp đế bánh ủ lạnh 48 giờ, sốt cà chua San
              Marzano, phô mai Mozzarella tươi và hơn 16 loại topping — xem trực
              tiếp chiếc pizza thay đổi theo từng lựa chọn và nướng ngay ở
              450°C.
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <Button
                size="lg"
                asChild
                className="gap-2 rounded-xl bg-[#C83E2B] px-6 py-6 text-sm font-bold text-white shadow-lg transition hover:-translate-y-0.5 hover:bg-[#A93120]"
              >
                <Link to="/builder" search={{ editItemId: undefined }}>
                  <Pizza className="size-4" />
                  Tự tạo Pizza ngay
                  <ArrowRight className="size-4" />
                </Link>
              </Button>
              <Button
                size="lg"
                variant="outline"
                asChild
                className="rounded-xl border-[#D9C2A7] bg-white/90 px-6 py-6 text-sm font-semibold text-[#3B261D] hover:bg-[#FAF1E4]"
              >
                <Link to="/menu">Khám phá Thực đơn</Link>
              </Button>
              <span className="ml-1 text-sm font-semibold text-[#7A5C48]">
                Chỉ từ{" "}
                <strong className="font-serif text-xl text-[#2F1E16]">
                  89.000đ
                </strong>
              </span>
            </div>

            <div className="grid grid-cols-3 gap-4 border-t border-[#E6D8C5] pt-5 text-xs text-[#6B4F3E]">
              <div>
                <p className="font-bold text-[#2F1E16]">20–35 phút</p>
                <p>Giao hỏa tốc AhaMove</p>
              </div>
              <div>
                <p className="flex items-center gap-1 font-bold text-[#2F1E16]">
                  <Phone className="size-3.5 text-[#C83E2B]" />
                  0936 019 096
                </p>
                <p>Hotline đặt hàng nhanh</p>
              </div>
              <div>
                <p className="font-bold text-[#C83E2B]">Giảm 30%</p>
                <p>Nhập mã UNOPIZZA30</p>
              </div>
            </div>
          </div>

          <div className="relative mx-auto flex max-w-md items-center justify-center">
            <div className="relative aspect-square w-full overflow-hidden rounded-full border-8 border-white/80 shadow-[0_28px_70px_rgba(47,30,22,0.22)]">
              <img
                src="/images/hero-pizza.jpg"
                alt="UnoPizza nướng củi thủ công 450 độ C"
                className="h-full w-full object-cover transition-transform duration-700 hover:scale-105"
              />
            </div>
            <div className="absolute -bottom-2 left-2 flex flex-col items-center justify-center rounded-full border-4 border-[#FAF6F0] bg-[#2F1E16] px-4 py-3 text-center text-white shadow-xl">
              <span className="font-serif text-lg font-bold text-[#E8922D]">
                450°C
              </span>
              <span className="text-[10px] uppercase tracking-wider text-[#E6D8C5]">
                Lò củi Ý
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* ================= CATEGORIES STRIP ================= */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            title: "Tự Tạo Pizza",
            desc: "Ghép đế, sốt, phô mai & 16+ topping trực tiếp",
            badge: "Nổi bật nhất",
            to: "/builder" as const,
            accent: "bg-[#FCECE8] text-[#C83E2B]",
          },
          {
            title: "Pizza Nướng Củi",
            desc: "Margherita, Pepperoni, Hải sản & Phô mai tươi",
            badge: "Giao ngay 25p",
            to: "/menu" as const,
            accent: "bg-amber-100 text-amber-800",
          },
          {
            title: "Nguyên Liệu & DIY Kit",
            desc: "Đế ủ lạnh, xốt San Marzano, phô mai tự làm tại nhà",
            badge: "Giao toàn TP",
            to: "/menu" as const,
            accent: "bg-emerald-100 text-emerald-800",
          },
          {
            title: "Ưu Đãi & Voucher",
            desc: "Giảm ngay 30% đơn đầu với mã UNOPIZZA30",
            badge: "Hot Deal",
            to: "/promotions" as const,
            accent: "bg-orange-100 text-orange-800",
          },
        ].map((cat) => (
          <Link
            key={cat.title}
            to={cat.to}
            search={cat.to === "/builder" ? { editItemId: undefined } : undefined}
            className="group rounded-2xl border border-[#E6D8C5] bg-[#FFFDF9] p-5 transition hover:-translate-y-0.5 hover:border-[#C83E2B]/50 hover:shadow-md"
          >
            <span
              className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold ${cat.accent}`}
            >
              {cat.badge}
            </span>
            <h3 className="mt-3 font-serif text-lg font-bold text-[#2F1E16] group-hover:text-[#C83E2B]">
              {cat.title}
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[#7A5C48]">
              {cat.desc}
            </p>
          </Link>
        ))}
      </section>

      {/* ================= FEATURED / BESTSELLER PIZZAS ================= */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#C83E2B]">
              Best Sellers
            </p>
            <h2 className="font-serif text-2xl font-bold text-[#2F1E16] md:text-3xl">
              Pizza Nổi Bật &amp; Bán Chạy Nhất
            </h2>
          </div>
          <Button variant="outline" size="sm" asChild className="border-[#DFCBB2]">
            <Link to="/menu">Xem toàn bộ thực đơn →</Link>
          </Button>
        </div>

        {bestsellerQuery.isLoading ? (
          <CardGridSkeleton count={3} />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {(bestsellerQuery.data?.data ?? []).slice(0, 6).map((item) => (
              <Card
                key={item.id}
                className="flex flex-col justify-between overflow-hidden border-[#E6D8C5] bg-[#FFFDF9] pt-0 transition hover:-translate-y-0.5 hover:shadow-md"
              >
                <div className="relative h-44 w-full overflow-hidden bg-[#F3E9DC]">
                  <img
                    src={item.image_url || "/images/hero-pizza.jpg"}
                    alt={item.name}
                    className="h-full w-full object-cover transition-transform duration-500 hover:scale-105"
                  />
                  <Badge className="absolute top-3 left-3 bg-[#2F1E16]/85 text-white backdrop-blur">
                    {item.fulfillment_type === "INSTANT"
                      ? "Giao nóng 25p"
                      : "DIY / Nguyên liệu"}
                  </Badge>
                </div>
                <CardHeader className="pb-2">
                  <CardTitle className="font-serif text-lg text-[#2F1E16]">
                    {item.name}
                  </CardTitle>
                  <CardDescription className="line-clamp-2 text-xs text-[#7A5C48]">
                    {item.description}
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex items-center justify-between pt-0">
                  <div>
                    <p className="text-base font-extrabold text-[#C83E2B]">
                      {formatVnd(item.base_price)}
                    </p>
                    <p className="text-[11px] text-[#7A5C48]">
                      {item.store_name} · {item.store_district}
                    </p>
                  </div>
                  {isInternalRole ? (
                    <Button
                      size="sm"
                      asChild
                      className="bg-[#3B261D] text-white hover:bg-[#2F1E16]"
                    >
                      <Link to={isAdmin ? "/admin" : "/merchant"}>
                        Sửa / Đổi giá
                      </Link>
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      asChild
                      className="bg-[#3B261D] text-white hover:bg-[#C83E2B]"
                    >
                      <Link
                        to="/stores/$storeId"
                        params={{ storeId: item.store_id }}
                        search={{ productId: item.id }}
                      >
                        Đặt ngay
                      </Link>
                    </Button>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>

      {/* ================= PROMO BANNER ================= */}
      <section className="flex flex-wrap items-center justify-between gap-6 rounded-3xl bg-gradient-to-r from-[#2F1E16] via-[#4A2518] to-[#C83E2B] p-6 text-white shadow-md sm:p-8">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/20 px-3 py-1 text-xs font-bold text-amber-300">
            <TicketPercent className="size-3.5" />
            HOT DEAL – PIZZA TIME!
          </div>
          <h3 className="font-serif text-2xl font-bold sm:text-3xl">
            Giảm ngay 30% cho chiếc Pizza Tự Tạo đầu tiên!
          </h3>
          <p className="text-sm text-amber-100/90">
            Nhập mã <strong className="font-mono text-amber-300">UNOPIZZA30</strong>{" "}
            tại bước thanh toán (đơn từ 100.000đ, giảm tối đa 100.000đ).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="secondary"
            className="bg-amber-400 font-bold text-[#2F1E16] hover:bg-amber-300"
            onClick={() => {
              navigator.clipboard?.writeText("UNOPIZZA30")
              toast.success("Đã sao chép mã UNOPIZZA30!")
            }}
          >
            Sao chép mã UNOPIZZA30
          </Button>
          <Button
            variant="outline"
            asChild
            className="border-white/40 bg-transparent text-white hover:bg-white/15"
          >
            <Link to="/builder" search={{ editItemId: undefined }}>
              Tạo Pizza ngay →
            </Link>
          </Button>
        </div>
      </section>

      {/* ================= AI SEMANTIC SEARCH ================= */}
      <Card className="border-[#E6D8C5] bg-[#FFFDF9]">
        <CardHeader>
          <div className="flex items-center gap-2 text-[#C83E2B]">
            <Sparkles className="size-5" />
            <span className="text-xs font-semibold uppercase tracking-wider">
              Tìm kiếm thông minh bằng AI
            </span>
          </div>
          <CardTitle className="font-serif text-2xl text-[#2F1E16]">
            Tìm Pizza tươi nóng hoặc Nguyên liệu DIY theo sở thích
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
              className="rounded-md border border-[#E6D8C5] bg-background px-3 py-2 text-sm"
              value={searchType}
              onChange={(e) =>
                setSearchType(e.target.value as "" | FulfillmentType)
              }
            >
              <option value="">Tất cả loại</option>
              <option value="INSTANT">Pizza Giao Ngay</option>
              <option value="STANDARD">Nguyên Liệu &amp; DIY</option>
            </select>
            <Button
              type="submit"
              className="gap-1.5 bg-[#C83E2B] text-white hover:bg-[#A93120]"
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
                <CardGridSkeleton count={3} />
              ) : semanticSearchQuery.isError ? (
                <QueryErrorState
                  title="Tìm kiếm AI gặp sự cố"
                  onRetry={() => semanticSearchQuery.refetch()}
                />
              ) : (semanticSearchQuery.data?.data ?? []).length === 0 ? (
                <QueryEmptyState
                  title="Không tìm thấy món phù hợp"
                  description="Thử mở rộng mức giá tối đa hoặc đổi từ khóa mô tả món ăn."
                />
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
                              ? "/images/hero-pizza.jpg"
                              : "/images/diy-kit.svg")
                          }
                          alt={hit.name}
                          className="h-full w-full object-cover"
                        />
                      </div>
                      <CardHeader className="pb-2">
                        <CardTitle className="text-base">{hit.name}</CardTitle>
                        <CardDescription className="line-clamp-2 text-xs">
                          {hit.description}
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="flex items-center justify-between pt-0">
                        <div>
                          <p className="font-bold text-[#C83E2B]">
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
                            search={{ productId: hit.id }}
                          >
                            Xem món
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

      {/* ================= CUSTOMER REVIEWS ================= */}
      <section className="space-y-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#C83E2B]">
            Đánh giá khách hàng
          </p>
          <h2 className="font-serif text-2xl font-bold text-[#2F1E16] md:text-3xl">
            Khách hàng nói gì về UnoPizza?
          </h2>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {FEATURED_REVIEWS.map((rev) => (
            <Card
              key={rev.name}
              className="border-[#E6D8C5] bg-[#FFFDF9] p-5 shadow-xs"
            >
              <div className="flex items-center gap-0.5 text-amber-400">
                {Array.from({ length: rev.rating }).map((_, idx) => (
                  <Star key={idx} className="size-4 fill-amber-400" />
                ))}
              </div>
              <p className="mt-3 text-sm leading-relaxed text-[#4A3226]">
                &ldquo;{rev.comment}&rdquo;
              </p>
              <div className="mt-4 border-t border-[#EFE3D3] pt-3">
                <p className="text-sm font-bold text-[#2F1E16]">{rev.name}</p>
                <p className="text-xs text-[#8C7362]">{rev.role}</p>
              </div>
            </Card>
          ))}
        </div>
      </section>

      {/* ================= STORE DIRECTORY ================= */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-serif text-2xl font-bold tracking-tight text-[#2F1E16]">
              Hệ thống Bếp &amp; Đối tác UnoPizza
            </h2>
            <p className="text-sm text-muted-foreground">
              Chọn quán để tùy biến Pizza Half-and-Half hoặc mua nguyên liệu tự
              làm tại nhà
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Input
              className="w-48 bg-white"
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
          <CardGridSkeleton count={3} />
        ) : storesQuery.isError ? (
          <QueryErrorState
            title="Không tải được danh sách gian hàng"
            onRetry={() => storesQuery.refetch()}
          />
        ) : (storesQuery.data?.data ?? []).length === 0 ? (
          <QueryEmptyState
            icon={<StoreIcon className="size-10 text-muted-foreground/50" />}
            title="Chưa có cửa hàng nào khớp bộ lọc"
            description="Thử xóa bộ lọc quận hoặc bỏ chọn 'Chỉ quán đang mở cửa'."
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {(storesQuery.data?.data ?? []).map((store) => (
              <Card
                key={store.id}
                className="flex flex-col justify-between overflow-hidden border-[#E6D8C5] bg-[#FFFDF9] pt-0 transition hover:border-[#C83E2B]/60 hover:shadow-md"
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
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#FCECE8] text-[#C83E2B]">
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
                      className="gap-1 border-orange-300 text-[11px] text-orange-700"
                    >
                      <Truck className="size-3" />
                      AhaMove 20–35p
                    </Badge>
                    <Badge
                      variant="outline"
                      className="gap-1 border-blue-300 text-[11px] text-blue-700"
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
                  <Button
                    size="sm"
                    asChild
                    className="bg-[#3B261D] text-white hover:bg-[#C83E2B]"
                  >
                    <Link
                      to="/stores/$storeId"
                      params={{ storeId: store.id }}
                      search={{ productId: undefined }}
                    >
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
