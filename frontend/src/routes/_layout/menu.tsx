import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
import { AxiosError } from "axios"
import {
  Coffee,
  Flame,
  Package,
  Pizza,
  Plus,
  Search,
  ShoppingCart,
  Sparkles,
  UtensilsCrossed,
} from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"

import { AiSearchService, CartsService } from "@/client"

type ProductSearchHit = {
  id: string
  name: string
  description?: string | null
  base_price: number
  image_url?: string | null
  fulfillment_type: string
  store_id: string
  store_name?: string | null
  store_district?: string | null
  is_half_eligible?: boolean
}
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
import { Input } from "@/components/ui/input"
import useAuth, { isLoggedIn } from "@/hooks/useAuth"
import { useDebounce } from "@/hooks/useDebounce"
import { formatVnd } from "@/lib/format"

export const Route = createFileRoute("/_layout/menu")({
  component: MenuPage,
  head: () => ({
    meta: [{ title: "Thực đơn UnoPizza — Pizza, Gà Nướng, Mì Ý & DIY" }],
  }),
})

type MenuCategoryKey =
  | "ALL"
  | "SEAFOOD"
  | "MEAT"
  | "CHEESE_VEGGIE"
  | "SIDES"
  | "DRINKS_DESSERT"
  | "DIY"

const MENU_CATEGORIES: {
  key: MenuCategoryKey
  label: string
  subtitle: string
}[] = [
  { key: "ALL", label: "Tất cả món", subtitle: "Toàn bộ thực đơn UnoPizza" },
  {
    key: "SEAFOOD",
    label: "Pizza Hải Sản",
    subtitle: "Tôm sú, mực tươi kết hợp xốt Pesto, Mayonnaise & Dứa nhiệt đới",
  },
  {
    key: "MEAT",
    label: "Pizza Thịt & Thập Cẩm",
    subtitle:
      "Pepperoni, Thập cẩm Extravaganza, Bò BBQ, Gà Teriyaki & Ba chỉ xông khói",
  },
  {
    key: "CHEESE_VEGGIE",
    label: "Pizza Phô Mai & Chay",
    subtitle:
      "4 Loại Phô Mai, Margherita tươi, Nấm Truffle Đen & Rau củ Địa Trung Hải",
  },
  {
    key: "SIDES",
    label: "Gà Nướng & Món Phụ",
    subtitle: "Cánh gà BBQ, Mì Ý bò bằm, Bánh mì bơ tỏi & Khoai tây phô mai",
  },
  {
    key: "DRINKS_DESSERT",
    label: "Tráng Miệng & Nước",
    subtitle: "Choco Lava nóng chảy, Coca-Cola ướp lạnh & Trà đào cam sả",
  },
  {
    key: "DIY",
    label: "Nguyên Liệu & DIY Kit",
    subtitle:
      "Bộ tự làm pizza tại nhà, phô mai Mozzarella, bột mì Tipo 00 & xốt Ý",
  },
]

function classifyProduct(item: ProductSearchHit): MenuCategoryKey {
  if (item.fulfillment_type === "STANDARD") return "DIY"
  const n = item.name.toLowerCase()
  if (n.includes("hải sản") || n.includes("tôm") || n.includes("ocean")) {
    return "SEAFOOD"
  }
  if (
    n.includes("cánh gà") ||
    n.includes("bánh mì") ||
    n.includes("mì ý") ||
    n.includes("khoai tây")
  ) {
    return "SIDES"
  }
  if (
    n.includes("choco") ||
    n.includes("coca") ||
    n.includes("trà đào") ||
    n.includes("nước")
  ) {
    return "DRINKS_DESSERT"
  }
  if (
    n.includes("margherita") ||
    n.includes("4 loại phô mai") ||
    n.includes("truffle") ||
    n.includes("rau củ") ||
    n.includes("chay")
  ) {
    return "CHEESE_VEGGIE"
  }
  return "MEAT"
}

function MenuPage() {
  const [keyword, setKeyword] = useState("")
  const debouncedKeyword = useDebounce(keyword, 280)
  const [activeCat, setActiveCat] = useState<MenuCategoryKey>("ALL")
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const loggedIn = isLoggedIn()
  const { user } = useAuth()
  const isAdmin = Boolean(user?.is_superuser || user?.role === "ADMIN")
  const isStaff = Boolean(user?.role === "MERCHANT")

  const catalogQuery = useQuery({
    queryKey: ["menu-catalog-all", debouncedKeyword],
    queryFn: async () =>
      (
        await AiSearchService.searchSemanticSearch({
          query: {
            q: debouncedKeyword.trim() || "pizza",
            limit: 50,
          },
        })
      ).data,
  })

  const quickAddMutation = useMutation({
    mutationFn: async (item: ProductSearchHit) => {
      return CartsService.addCartItem({
        body: {
          product_id: item.id,
          quantity: 1,
          selected_modifier_ids: [],
          replace_cart: true,
        },
      })
    },
    onSuccess: (_res, item) => {
      queryClient.invalidateQueries({ queryKey: ["cart"] })
      toast.success(`Đã thêm "${item.name}" vào giỏ hàng!`)
    },
    onError: (err, item) => {
      const detail =
        err instanceof AxiosError
          ? (err.response?.data as { detail?: string })?.detail
          : undefined
      if (detail?.toLowerCase().includes("modifier") || detail?.toLowerCase().includes("select")) {
        navigate({
          to: "/stores/$storeId",
          params: { storeId: item.store_id },
          search: { productId: item.id },
        })
        return
      }
      toast.error(
        detail || "Vui lòng chọn Size & Đế bánh trong trang Chi tiết món.",
      )
    },
  })

  const allItems = useMemo(() => {
    const raw = catalogQuery.data?.data ?? []
    return raw.filter((it) => it.name !== "Pizza Tự Tạo UnoPizza")
  }, [catalogQuery.data])

  const grouped = useMemo(() => {
    const map: Record<Exclude<MenuCategoryKey, "ALL">, ProductSearchHit[]> = {
      SEAFOOD: [],
      MEAT: [],
      CHEESE_VEGGIE: [],
      SIDES: [],
      DRINKS_DESSERT: [],
      DIY: [],
    }
    for (const it of allItems) {
      const key = classifyProduct(it) as Exclude<MenuCategoryKey, "ALL">
      map[key].push(it)
    }
    return map
  }, [allItems])

  const sectionsToShow = useMemo(() => {
    const orderedKeys: Exclude<MenuCategoryKey, "ALL">[] = [
      "SEAFOOD",
      "MEAT",
      "CHEESE_VEGGIE",
      "SIDES",
      "DRINKS_DESSERT",
      "DIY",
    ]
    const keys =
      activeCat === "ALL"
        ? orderedKeys
        : [activeCat as Exclude<MenuCategoryKey, "ALL">]
    return keys
      .map((k) => ({
        meta: MENU_CATEGORIES.find((c) => c.key === k)!,
        items: grouped[k],
      }))
      .filter((s) => s.items.length > 0)
  }, [activeCat, grouped])

  const handleQuickAdd = (item: ProductSearchHit) => {
    if (!loggedIn) {
      toast.info("Vui lòng đăng nhập để thêm món vào giỏ hàng")
      navigate({ to: "/login" })
      return
    }
    quickAddMutation.mutate(item)
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Top Domino-style Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#E6D8C5] bg-gradient-to-r from-[#FFFDF9] via-[#FAF2E6] to-[#F7E6D0] p-6 shadow-xs">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#C83E2B]">
            THỰC ĐƠN UNOPIZZA
          </p>
          <h1 className="mt-0.5 font-serif text-3xl font-bold text-[#2F1E16]">
            Pizza Nướng Củi, Gà BBQ, Mì Ý &amp; DIY Kit
          </h1>
          <p className="mt-1 text-sm text-[#7A5C48]">
            Hơn 30 món ăn tươi ngon giao nóng hỏa tốc 20–35 phút · Áp mã{" "}
            <strong className="text-[#C83E2B]">UNOPIZZA30</strong> giảm ngay
            30%.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {(isAdmin || isStaff) && (
            <Button
              size="lg"
              variant="outline"
              asChild
              className="gap-2 rounded-xl border-[#C83E2B]/40 bg-white text-[#C83E2B] hover:bg-[#FCECE8]"
            >
              <Link to={isAdmin ? "/admin" : "/merchant"}>
                <Plus className="size-4" />
                {isAdmin
                  ? "Quản lý Thực đơn (Admin)"
                  : "Thêm món / Đổi giá (Nhân viên)"}
              </Link>
            </Button>
          )}
          <Button
            size="lg"
            asChild
            className="gap-2 rounded-xl bg-[#C83E2B] text-white shadow-md hover:bg-[#A93120]"
          >
            <Link to="/builder" search={{ editItemId: undefined }}>
              <Pizza className="size-4" />
              Tự tạo Pizza theo ý thích →
            </Link>
          </Button>
        </div>
      </div>

      {/* Sticky Domino-style Category Tabs + Search */}
      <div className="sticky top-16 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E6D8C5] bg-[#FFFDF9]/95 p-3 shadow-xs backdrop-blur">
        <div className="flex flex-wrap gap-1.5">
          {MENU_CATEGORIES.map((cat) => {
            const active = activeCat === cat.key
            const count =
              cat.key === "ALL"
                ? allItems.length
                : grouped[cat.key as Exclude<MenuCategoryKey, "ALL">].length
            return (
              <button
                key={cat.key}
                type="button"
                onClick={() => setActiveCat(cat.key)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                  active
                    ? "bg-[#C83E2B] text-white shadow-xs"
                    : "bg-[#F3EAD9] text-[#4A3226] hover:bg-[#E9DCC6]"
                }`}
              >
                {cat.key === "SEAFOOD" || cat.key === "MEAT" ? (
                  <Flame className="size-3.5" />
                ) : cat.key === "SIDES" ? (
                  <UtensilsCrossed className="size-3.5" />
                ) : cat.key === "DRINKS_DESSERT" ? (
                  <Coffee className="size-3.5" />
                ) : cat.key === "DIY" ? (
                  <Package className="size-3.5" />
                ) : cat.key === "CHEESE_VEGGIE" ? (
                  <Sparkles className="size-3.5" />
                ) : null}
                <span>{cat.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                    active
                      ? "bg-white/20 text-white"
                      : "bg-white text-[#7A5C48]"
                  }`}
                >
                  {count}
                </span>
              </button>
            )
          })}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#8C7362]" />
          <Input
            placeholder="Tìm pizza, gà nướng, mì Ý..."
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            className="h-9 border-[#DFCBB2] bg-white pl-9 text-xs"
          />
        </div>
      </div>

      {/* Grouped Product Listing (Domino's Style) */}
      {catalogQuery.isLoading ? (
        <CardGridSkeleton count={8} />
      ) : catalogQuery.isError ? (
        <QueryErrorState
          title="Không tải được thực đơn"
          onRetry={() => catalogQuery.refetch()}
        />
      ) : sectionsToShow.length === 0 ? (
        <QueryEmptyState
          title="Không tìm thấy món phù hợp"
          description="Thử từ khóa khác hoặc tạo chiếc pizza của riêng bạn tại Pizza Builder."
        />
      ) : (
        <div className="space-y-10">
          {sectionsToShow.map(({ meta, items }) => (
            <section key={meta.key} className="space-y-4">
              <div className="flex items-end justify-between border-b-2 border-[#E6D8C5] pb-2.5">
                <div>
                  <h2 className="font-serif text-2xl font-bold text-[#2F1E16]">
                    {meta.label}{" "}
                    <span className="text-base font-normal text-[#8C6D56]">
                      ({items.length})
                    </span>
                  </h2>
                  <p className="text-xs text-[#7A5C48]">{meta.subtitle}</p>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {items.map((item) => (
                  <Card
                    key={item.id}
                    className="group flex flex-col justify-between overflow-hidden border-[#E6D8C5] bg-[#FFFDF9] pt-0 transition duration-200 hover:-translate-y-0.5 hover:border-[#C83E2B]/50 hover:shadow-lg"
                  >
                    <div>
                      <div className="relative aspect-16/10 w-full overflow-hidden bg-[#3B261D]">
                        <img
                          src={
                            item.image_url
                              ? `${item.image_url}?v=real2026v2`
                              : "/images/hero-pizza.jpg"
                          }
                          alt={item.name}
                          loading="lazy"
                          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                        />
                        <Badge
                          className={`absolute top-2.5 left-2.5 shadow-sm ${
                            item.fulfillment_type === "INSTANT"
                              ? "bg-[#C83E2B] text-white"
                              : "bg-emerald-700 text-white"
                          }`}
                        >
                          {item.fulfillment_type === "INSTANT"
                            ? "Giao nóng 25p"
                            : "DIY / Nguyên liệu"}
                        </Badge>
                      </div>

                      <CardHeader className="px-4 pt-3.5 pb-2">
                        <CardTitle className="line-clamp-2 font-serif text-base font-bold leading-snug text-[#2F1E16]">
                          {item.name}
                        </CardTitle>
                        <CardDescription className="mt-1 line-clamp-2 text-xs leading-relaxed text-[#7A5C48]">
                          {item.description}
                        </CardDescription>
                      </CardHeader>
                    </div>

                    <CardContent className="mt-auto space-y-2.5 px-4 pt-1 pb-4">
                      <div className="flex items-baseline justify-between">
                        <span className="text-lg font-extrabold text-[#C83E2B]">
                          {formatVnd(item.base_price)}
                        </span>
                        <span className="truncate text-[11px] text-[#8C7362]">
                          {item.store_district}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          asChild
                          className="border-[#DFCBB2] bg-white text-xs text-[#3B261D] hover:bg-[#FAF1E4]"
                        >
                          <Link
                            to="/stores/$storeId"
                            params={{ storeId: item.store_id }}
                            search={{ productId: item.id }}
                          >
                            Chi tiết
                          </Link>
                        </Button>
                        {isAdmin || isStaff ? (
                          <Button
                            size="sm"
                            asChild
                            className="gap-1 bg-[#3B261D] text-xs font-bold text-white hover:bg-[#2F1E16]"
                          >
                            <Link to={isAdmin ? "/admin" : "/merchant"}>
                              Sửa / Đổi giá
                            </Link>
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            disabled={quickAddMutation.isPending}
                            onClick={() => handleQuickAdd(item)}
                            className="gap-1 bg-[#C83E2B] text-xs font-bold text-white hover:bg-[#A93120]"
                          >
                            <ShoppingCart className="size-3.5" />
                            Thêm giỏ
                          </Button>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
