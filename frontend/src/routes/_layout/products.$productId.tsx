import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
import { AxiosError } from "axios"
import {
  ArrowLeft,
  Box,
  Camera,
  Check,
  Heart,
  Info,
  Minus,
  Pizza,
  Plus,
  ShoppingBag,
  Star,
  Store,
} from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { toast } from "sonner"

import {
  CartsService,
  CatalogService,
  type ProductDetailPublic,
  ReviewsService,
} from "@/client"
import { ProductCard } from "@/components/Catalog/ProductCard"
import { QueryErrorState } from "@/components/Common/QueryState"
import {
  inferPizzaBaseFromProduct,
  Pizza3DCanvas,
  type PizzaSauce3D,
  parseModifiersTo3D,
} from "@/components/Pizza3D/Pizza3DCanvas"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { useBranch } from "@/contexts/BranchContext"
import useAuth, { isLoggedIn } from "@/hooks/useAuth"
import { api } from "@/lib/api"
import { getCategoryLabel, isPizzaCategory } from "@/lib/categories"
import { formatVnd } from "@/lib/format"
import {
  buildProductGallery,
  CRUST_SPECS,
  PIZZA_SIZE_SPECS,
} from "@/lib/pizzaRecipes"

export const Route = createFileRoute("/_layout/products/$productId")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { editCartItemId?: string } =>
    typeof search.editCartItemId === "string"
      ? { editCartItemId: search.editCartItemId }
      : {},
  component: ProductDetailPage,
  head: () => ({
    meta: [{ title: "Chi tiết sản phẩm & Tùy chỉnh 3D - Unopizza" }],
  }),
})

function ProductDetailPage() {
  const { productId } = Route.useParams()
  const { editCartItemId } = Route.useSearch()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { selectedBranch, openPicker } = useBranch()
  const { user: currentUser } = useAuth()
  const isOpsUser = Boolean(
    currentUser?.is_superuser ||
      ["ADMIN", "STAFF", "STORE_MANAGER"].includes(currentUser?.role ?? ""),
  )

  const [selectedModifiers, setSelectedModifiers] = useState<
    Record<string, string[]>
  >({})
  const [quantity, setQuantity] = useState(1)
  const [note, setNote] = useState("")
  const [storeConflictMsg, setStoreConflictMsg] = useState<string | null>(null)
  const [viewMode, setViewMode] = useState<"3d" | "photo">("3d")
  const [activePhotoIdx, setActivePhotoIdx] = useState(0)
  const [selectedSauces, setSelectedSauces] = useState<PizzaSauce3D[]>(["tomato"])
  const [bakingPulse, setBakingPulse] = useState(0)
  const [pantryStep, setPantryStep] = useState<
    "base" | "sauce" | "cheese" | "toppings"
  >("base")

  const detailQuery = useQuery({
    queryKey: ["product-detail", productId, selectedBranch?.id ?? "all"],
    queryFn: async (): Promise<ProductDetailPublic> => {
      const qs = selectedBranch?.id
        ? `?store_id=${encodeURIComponent(selectedBranch.id)}`
        : ""
      const r = await fetch(`/api/v1/products/${productId}${qs}`)
      if (!r.ok) throw new Error("Không tìm thấy sản phẩm")
      return r.json()
    },
  })

  const product = detailQuery.data
  const isPizza = isPizzaCategory(product?.category)

  const relatedQuery = useQuery({
    queryKey: [
      "related-products",
      product?.category,
      selectedBranch?.id ?? "all",
    ],
    queryFn: async () =>
      (
        await CatalogService.listPublicProducts({
          query: {
            category: product?.category,
            limit: 5,
            ...(selectedBranch?.id ? { store_id: selectedBranch.id } : {}),
          },
        })
      ).data,
    enabled: Boolean(product?.category),
  })

  const reviewStoreId = selectedBranch?.id ?? product?.store_id
  const reviewsQuery = useQuery({
    queryKey: ["store-reviews", reviewStoreId],
    queryFn: async () =>
      (
        await ReviewsService.listStoreReviews({
          path: { store_id: reviewStoreId! },
        })
      ).data,
    enabled: Boolean(reviewStoreId),
  })

  const favoritesQuery = useQuery({
    queryKey: ["favorites"],
    queryFn: async () => (await CatalogService.listMyFavorites()).data,
    enabled: isLoggedIn(),
  })
  const isFavorited = (favoritesQuery.data?.data ?? []).some(
    (f) => f.id === productId,
  )

  const editInstantCartQuery = useQuery({
    queryKey: ["cart", "INSTANT"],
    queryFn: async () =>
      (await CartsService.getMyCart({ path: { cart_type: "INSTANT" } })).data,
    enabled: Boolean(editCartItemId && isLoggedIn()),
  })
  const editStandardCartQuery = useQuery({
    queryKey: ["cart", "STANDARD"],
    queryFn: async () =>
      (await CartsService.getMyCart({ path: { cart_type: "STANDARD" } })).data,
    enabled: Boolean(editCartItemId && isLoggedIn()),
  })

  const editingCartItem = useMemo(() => {
    if (!editCartItemId) return null
    const allItems = [
      ...(editInstantCartQuery.data?.items ?? []),
      ...(editStandardCartQuery.data?.items ?? []),
    ]
    return allItems.find((i) => i.id === editCartItemId) ?? null
  }, [editCartItemId, editInstantCartQuery.data, editStandardCartQuery.data])

  useEffect(() => {
    setPantryStep("base")
    setActivePhotoIdx(0)
    setStoreConflictMsg(null)
    if (!product) {
      setSelectedSauces(["tomato"])
      setSelectedModifiers({})
      return
    }

    // If editing an existing cart item, hydrate EXACT saved options onto the 3D pizza!
    if (editingCartItem && editingCartItem.product_id === product.id) {
      setViewMode(isPizza ? "3d" : "photo")
      setQuantity(Math.max(1, editingCartItem.quantity))

      const savedIds = new Set(
        (editingCartItem.selected_modifier_ids ?? []).map((id) => String(id)),
      )
      const hydrated: Record<string, string[]> = {}
      for (const grp of product.modifier_groups ?? []) {
        hydrated[grp.id] = (grp.modifiers ?? [])
          .filter((m) => savedIds.has(m.id))
          .map((m) => m.id)
      }
      setSelectedModifiers(hydrated)

      // Parse saved [Xốt (... vị): ...] tag back into 3D sauces + clean user note
      const rawNote = editingCartItem.note ?? ""
      const sauceMatch = rawNote.match(/^\[Xốt \(\d+ vị\): ([^\]]+)\](?:\s*·\s*)?(.*)$/)
      if (sauceMatch) {
        const labelToKey: Record<string, PizzaSauce3D> = {
          "Cà chua Ý": "tomato",
          "Pesto Húng Quế": "pesto",
          "BBQ Khói": "bbq",
          "Kem Truffle": "cream",
        }
        const parsedSauces = sauceMatch[1]
          .split("+")
          .map((s) => labelToKey[s.trim()])
          .filter((s): s is PizzaSauce3D => Boolean(s))
        setSelectedSauces(
          parsedSauces.length > 0
            ? parsedSauces
            : [inferPizzaBaseFromProduct(product.name, product.category).sauce],
        )
        setNote(sauceMatch[2]?.trim() ?? "")
      } else {
        setSelectedSauces([
          inferPizzaBaseFromProduct(product.name, product.category).sauce,
        ])
        setNote(rawNote)
      }
      return
    }

    // Otherwise initialize defaults for a new item
    setQuantity(1)
    setNote("")
    const inferred = inferPizzaBaseFromProduct(product.name, product.category)
    setSelectedSauces([inferred.sauce])
    const defaults: Record<string, string[]> = {}
    for (const grp of product.modifier_groups ?? []) {
      if (grp.is_required && grp.modifiers && grp.modifiers.length > 0) {
        const minNeed = Math.max(1, grp.min_select ?? 1)
        const avail = grp.modifiers.filter((m) => m.is_available)
        const sizeM = avail.find((m) => m.name.toLowerCase().includes("size m"))
        defaults[grp.id] = sizeM
          ? [sizeM.id]
          : avail.slice(0, minNeed).map((m) => m.id)
      } else {
        defaults[grp.id] = []
      }
    }
    setSelectedModifiers(defaults)
  }, [product, editingCartItem, isPizza])

  const allSelectedModifierIds = useMemo(
    () => Object.values(selectedModifiers).flat(),
    [selectedModifiers],
  )

  const selectedModifierNames = useMemo(() => {
    const names: string[] = []
    for (const grp of product?.modifier_groups ?? []) {
      const picked = selectedModifiers[grp.id] ?? []
      for (const m of grp.modifiers ?? []) {
        if (picked.includes(m.id)) names.push(m.name)
      }
    }
    return names
  }, [product, selectedModifiers])

  const parsed3D = useMemo(
    () => parseModifiersTo3D(selectedModifierNames),
    [selectedModifierNames],
  )

  const liveUnitPrice = useMemo(() => {
    if (!product) return 0
    let modSum = 0
    for (const grp of product.modifier_groups ?? []) {
      const picked = selectedModifiers[grp.id] ?? []
      for (const m of grp.modifiers ?? []) {
        if (picked.includes(m.id)) modSum += m.price_delta
      }
    }
    return product.base_price + modSum
  }, [product, selectedModifiers])

  const toggleModifier = (
    groupId: string,
    modId: string,
    maxSelect: number,
  ) => {
    setSelectedModifiers((prev) => {
      const current = prev[groupId] ?? []
      if (maxSelect === 1) {
        return { ...prev, [groupId]: [modId] }
      }
      if (current.includes(modId)) {
        return { ...prev, [groupId]: current.filter((id) => id !== modId) }
      }
      if (current.length >= maxSelect) {
        toast.info(`Nhóm này chỉ được chọn tối đa ${maxSelect} mục`)
        return prev
      }
      return { ...prev, [groupId]: [...current, modId] }
    })
  }

  const missingRequiredGroup = useMemo(() => {
    for (const grp of product?.modifier_groups ?? []) {
      const minNeed = grp.is_required ? Math.max(1, grp.min_select ?? 1) : 0
      const pickedCount = (selectedModifiers[grp.id] ?? []).length
      if (pickedCount < minNeed) return grp.name
    }
    return null
  }, [product, selectedModifiers])

  const SAUCE_LABELS: Record<PizzaSauce3D, string> = {
    tomato: "Cà chua Ý",
    pesto: "Pesto Húng Quế",
    bbq: "BBQ Khói",
    cream: "Kem Truffle",
  }

  const toggleSauce = (sauce: PizzaSauce3D) => {
    setSelectedSauces((prev) => {
      if (prev.includes(sauce)) {
        if (prev.length <= 1) {
          toast.info("Bánh cần giữ ít nhất 1 loại xốt")
          return prev
        }
        return prev.filter((s) => s !== sauce)
      }
      return [...prev, sauce].slice(0, 4)
    })
  }

  const sauceLayoutLabel =
    selectedSauces.length === 1
      ? "1 vị nguyên bánh"
      : selectedSauces.length === 2
        ? "2 vị (Half & Half)"
        : selectedSauces.length === 3
          ? "3 vị chia đều"
          : "4 vị (4 góc)"

  const addMutation = useMutation({
    mutationFn: (replaceCart: boolean) => {
      const sauceTag =
        isPizza && selectedSauces.length > 0
          ? `[Xốt (${selectedSauces.length} vị): ${selectedSauces.map((s) => SAUCE_LABELS[s]).join(" + ")}]`
          : ""
      const combinedNote = [sauceTag, note.trim()].filter(Boolean).join(" · ")
      return CartsService.addCartItem({
        body: {
          product_id: product!.id,
          store_id: selectedBranch?.id,
          quantity,
          selected_modifier_ids: allSelectedModifierIds,
          note: combinedNote || undefined,
          replace_cart: replaceCart,
        } as never,
      })
    },
    onSuccess: () => {
      toast.success("Đã thêm vào giỏ hàng!")
      setStoreConflictMsg(null)
      queryClient.invalidateQueries({ queryKey: ["cart"] })
    },
    onError: (err) => {
      const detail =
        (err instanceof AxiosError
          ? (err.response?.data as { detail?: string } | undefined)?.detail
          : undefined) ?? "Không thể thêm vào giỏ hàng"
      if (detail.includes("replace_cart")) {
        setStoreConflictMsg(detail)
      } else {
        toast.error(detail)
      }
    },
  })

  const updateCartItemMutation = useMutation({
    mutationFn: async () => {
      if (!editCartItemId) return
      const sauceTag =
        isPizza && selectedSauces.length > 0
          ? `[Xốt (${selectedSauces.length} vị): ${selectedSauces.map((s) => SAUCE_LABELS[s]).join(" + ")}]`
          : ""
      const combinedNote = [sauceTag, note.trim()].filter(Boolean).join(" · ")
      await api.patch(`/carts/items/${editCartItemId}`, {
        quantity,
        selected_modifier_ids: allSelectedModifierIds,
        note: combinedNote,
        update_note: true,
      })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cart"] })
      queryClient.invalidateQueries({ queryKey: ["checkout-voucher-options"] })
      toast.success("Đã cập nhật món trong giỏ hàng!")
      navigate({
        to: "/products/$productId",
        params: { productId },
        search: { editCartItemId: undefined },
        replace: true,
      })
      window.dispatchEvent(new CustomEvent("unopizza:open-cart"))
    },
    onError: (err) => {
      const detail =
        (err instanceof AxiosError
          ? (err.response?.data as { detail?: string } | undefined)?.detail
          : undefined) ?? "Không thể cập nhật món trong giỏ hàng"
      toast.error(detail)
    },
  })

  const favMutation = useMutation({
    mutationFn: () =>
      CatalogService.toggleFavorite({ path: { product_id: productId } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["favorites"] })
    },
  })

  const handleAddToCart = (replaceCart = false) => {
    if (
      selectedBranch &&
      (product as { branch_available?: boolean } | undefined)
        ?.branch_available === false
    ) {
      toast.error(
        (product as { branch_unavailable_reason?: string | null })
          ?.branch_unavailable_reason ||
          `Món hiện tạm hết hàng tại chi nhánh ${selectedBranch.name}`,
      )
      return
    }
    if (!isLoggedIn()) {
      toast.info("Vui lòng đăng nhập để thêm sản phẩm vào giỏ hàng")
      navigate({
        to: "/login",
        search: { redirect: `/products/${productId}` },
      })
      return
    }
    setBakingPulse((n) => n + 1)
    addMutation.mutate(replaceCart)
  }

  if (detailQuery.isLoading) {
    return (
      <div className="grid gap-8 lg:grid-cols-2">
        <Skeleton className="h-[420px] w-full rounded-2xl" />
        <div className="space-y-4">
          <Skeleton className="h-8 w-2/3" />
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      </div>
    )
  }

  if (detailQuery.isError || !product) {
    return (
      <QueryErrorState
        title="Không tìm thấy sản phẩm"
        onRetry={() => detailQuery.refetch()}
      />
    )
  }

  const relatedItems = (relatedQuery.data?.data ?? [])
    .filter((p) => p.id !== product.id)
    .slice(0, 4)

  return (
    <div className="flex flex-col gap-10">
      {/* Breadcrumb */}
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" size="sm" asChild className="gap-1.5">
          <Link to="/menu">
            <ArrowLeft className="size-4" />
            Quay lại Thực đơn
          </Link>
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="gap-1.5"
          onClick={() => openPicker()}
        >
          <Store className="size-3.5" />
          {selectedBranch?.name || product.store_name || "Chọn chi nhánh"}
        </Button>
      </div>

      {/* Main 2-column Product + 3D Studio & 4-Angle Photo Gallery */}
      <div className="grid gap-8 lg:grid-cols-12">
        {/* Left: Studio 3D Interactive Pizza Viewer + 4-Angle Product Gallery */}
        <div className="space-y-3 lg:col-span-7">
          {isPizza && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-xl border bg-muted/40 p-1">
                <Button
                  type="button"
                  size="sm"
                  variant={viewMode === "3d" ? "default" : "ghost"}
                  className={
                    viewMode === "3d"
                      ? "h-8 gap-1.5 bg-red-600 text-xs font-semibold text-white hover:bg-red-700"
                      : "h-8 gap-1.5 text-xs"
                  }
                  onClick={() => setViewMode("3d")}
                >
                  <Box className="size-3.5" />
                  Mô hình 3D tương tác (360°)
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={viewMode === "photo" ? "default" : "ghost"}
                  className={
                    viewMode === "photo"
                      ? "h-8 gap-1.5 bg-red-600 text-xs font-semibold text-white hover:bg-red-700"
                      : "h-8 gap-1.5 text-xs"
                  }
                  onClick={() => setViewMode("photo")}
                >
                  <Camera className="size-3.5" />
                  Ảnh sản phẩm
                </Button>
              </div>
              {viewMode === "3d" && (
                <div className="flex flex-wrap items-center gap-1">
                  <span className="mr-1 text-xs font-semibold text-muted-foreground">
                    Xốt ({selectedSauces.length}/4):
                  </span>
                  {(
                    [
                      { key: "tomato", label: "Cà chua", dot: "bg-red-600" },
                      { key: "pesto", label: "Pesto", dot: "bg-emerald-600" },
                      { key: "bbq", label: "BBQ Khói", dot: "bg-amber-900" },
                      { key: "cream", label: "Kem Truffle", dot: "bg-amber-200" },
                    ] as const
                  ).map((s) => {
                    const active = selectedSauces.includes(s.key)
                    return (
                      <Button
                        key={s.key}
                        type="button"
                        size="sm"
                        variant={active ? "default" : "outline"}
                        className={`h-7 gap-1.5 px-2.5 text-[11px] font-semibold ${
                          active
                            ? "bg-red-600 text-white hover:bg-red-700"
                            : ""
                        }`}
                        onClick={() => toggleSauce(s.key)}
                      >
                        <span
                          className={`size-2.5 rounded-full border border-white/40 ${s.dot}`}
                        />
                        {s.label}
                        {active && <Check className="size-3" />}
                      </Button>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          {isPizza && viewMode === "3d" ? (
            <Pizza3DCanvas
              productName={product.name}
              category={product.category}
              fallbackImageUrl={product.image_url}
              size={parsed3D.size}
              crust={parsed3D.crust}
              sauces={selectedSauces}
              toppings={parsed3D.extraToppings}
              bakingPulse={bakingPulse}
              heightClass="h-[400px] sm:h-[500px]"
            />
          ) : (() => {
            const gallery = buildProductGallery(product.image_url, product.name)
            const activePhoto = gallery[activePhotoIdx] ?? gallery[0]
            return (
              <div className="space-y-3">
                <div className="relative overflow-hidden rounded-2xl border bg-stone-950 shadow-md">
                  <img
                    src={activePhoto.url}
                    alt={activePhoto.caption}
                    className="h-[360px] w-full object-cover sm:h-[440px]"
                  />
                  <div className="absolute bottom-3 left-3 right-3 rounded-lg bg-black/70 px-3 py-2 text-xs text-white backdrop-blur">
                    <span className="font-bold text-amber-300">
                      {activePhoto.angleLabel}:
                    </span>{" "}
                    {activePhoto.caption}
                  </div>
                </div>
                {isPizza && (
                  <div className="grid grid-cols-4 gap-2">
                    {gallery.map((photo, idx) => (
                      <button
                        key={photo.id}
                        type="button"
                        onClick={() => setActivePhotoIdx(idx)}
                        className={`overflow-hidden rounded-xl border text-left transition ${
                          activePhotoIdx === idx
                            ? "border-red-600 ring-2 ring-red-500/40"
                            : "border-stone-200 opacity-80 hover:opacity-100 dark:border-stone-800"
                        }`}
                      >
                        <img
                          src={photo.url}
                          alt={photo.angleLabel}
                          className="aspect-[4/3] w-full object-cover"
                        />
                        <p className="truncate bg-card px-2 py-1 text-[11px] font-medium">
                          {photo.angleLabel}
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )
          })()}

          {isPizza && (
            <div className="flex items-center gap-2 rounded-xl border bg-amber-50/70 px-3.5 py-2.5 text-xs text-muted-foreground dark:bg-stone-900">
              <Info className="size-4 shrink-0 text-red-600" />
              <p className="text-foreground">
                <strong>Định lượng:</strong>{" "}
                {PIZZA_SIZE_SPECS[parsed3D.size].diameterCm} cm (
                {PIZZA_SIZE_SPECS[parsed3D.size].slices} miếng · bột tươi{" "}
                {PIZZA_SIZE_SPECS[parsed3D.size].doughWeightGrams}g) ·{" "}
                <strong>{CRUST_SPECS[parsed3D.crust].label}</strong> (viền ~
                {CRUST_SPECS[parsed3D.crust].rimThicknessMm}mm)
                {selectedSauces.length > 0 && (
                  <>
                    {" "}
                    · Xốt ({sauceLayoutLabel}):{" "}
                    <strong>
                      {selectedSauces.map((s) => SAUCE_LABELS[s]).join(" + ")}
                    </strong>
                  </>
                )}
              </p>
            </div>
          )}
        </div>

        {/* Right: Configurator & Add to Cart */}
        <div className="space-y-5 lg:col-span-5">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge className="bg-red-600 text-white">
                {getCategoryLabel(product.category)}
              </Badge>
              {product.is_new && (
                <Badge className="bg-amber-400 text-stone-950">Món mới</Badge>
              )}
              {(product.sold_count ?? 0) > 0 && (
                <Badge variant="outline">Đã bán {product.sold_count}</Badge>
              )}
            </div>

            <div className="flex items-start justify-between gap-3">
              <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
                {product.name}
              </h1>
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => {
                  if (!isLoggedIn()) {
                    toast.info("Đăng nhập để lưu món yêu thích")
                    return
                  }
                  favMutation.mutate()
                }}
              >
                <Heart
                  className={`size-4 ${isFavorited ? "fill-red-600 text-red-600" : ""}`}
                />
              </Button>
            </div>

            <p className="text-sm leading-relaxed text-muted-foreground">
              {product.description}
            </p>

            <div className="flex items-baseline gap-3 pt-1">
              <span className="text-3xl font-black text-red-600 dark:text-red-400">
                {formatVnd(liveUnitPrice)}
              </span>
              {product.compare_at_price &&
                product.compare_at_price > product.base_price && (
                  <span className="text-base text-muted-foreground line-through">
                    {formatVnd(product.compare_at_price)}
                  </span>
                )}
            </div>
          </div>

          <Separator />

          {/* Modifier Groups: 4-Step Dark Glassmorphic 3-Column Pantry for Pizza (CRUST lab + La Luminara inspired) */}
          {(product.modifier_groups ?? []).length > 0 &&
            (isPizza ? (
              (() => {
                const groups = product.modifier_groups ?? []
                const sizeAndCrustGroups = groups.filter((g) => {
                  const n = g.name.toLowerCase()
                  return (
                    n.includes("kích cỡ") ||
                    n.includes("size") ||
                    n.includes("đế") ||
                    n.includes("viền")
                  )
                })
                const toppingGroups = groups.filter(
                  (g) => !sizeAndCrustGroups.includes(g),
                )

                const getToppingThumb = (name: string): string | null => {
                  const m = name.toLowerCase()
                  if (m.includes("pepperoni")) return "/textures/pizza/pepperoni.png"
                  if (m.includes("xúc xích")) return "/textures/pizza/sausage.png"
                  if (m.includes("nấm")) return "/textures/pizza/mushroom.png"
                  if (m.includes("ớt chuông")) return "/textures/pizza/bell_pepper.png"
                  if (m.includes("hành tây")) return "/textures/pizza/onion.png"
                  if (m.includes("tôm")) return "/textures/pizza/shrimp.png"
                  if (m.includes("thịt nguội") || m.includes("ham"))
                    return "/textures/pizza/ham.png"
                  if (m.includes("dứa") || m.includes("thơm"))
                    return "/textures/pizza/pineapple.png"
                  if (m.includes("ô liu")) return "/textures/pizza/olive.png"
                  if (m.includes("húng quế")) return "/textures/pizza/basil.png"
                  return null
                }

                const cheeseMods = toppingGroups.flatMap((g) =>
                  (g.modifiers ?? [])
                    .filter((m) => m.name.toLowerCase().includes("phô mai"))
                    .map((mod) => ({ grp: g, mod })),
                )
                const otherToppingMods = toppingGroups.flatMap((g) =>
                  (g.modifiers ?? [])
                    .filter((m) => !m.name.toLowerCase().includes("phô mai"))
                    .map((mod) => ({ grp: g, mod })),
                )

                const pickedToppingCount = otherToppingMods.filter(({ grp, mod }) =>
                  (selectedModifiers[grp.id] ?? []).includes(mod.id),
                ).length
                const pickedCheeseCount = cheeseMods.filter(({ grp, mod }) =>
                  (selectedModifiers[grp.id] ?? []).includes(mod.id),
                ).length

                const sauceChoices: Array<{
                  id: PizzaSauce3D
                  label: string
                  sub: string
                  swatch: string
                }> = [
                  {
                    id: "tomato",
                    label: "Cà chua Ý",
                    sub: "San Marzano tươi",
                    swatch: "bg-red-600",
                  },
                  {
                    id: "pesto",
                    label: "Pesto Húng Quế",
                    sub: "Húng quế & hạt thông",
                    swatch: "bg-emerald-700",
                  },
                  {
                    id: "bbq",
                    label: "BBQ Khói",
                    sub: "Đậm đà nướng củi",
                    swatch: "bg-amber-900",
                  },
                  {
                    id: "cream",
                    label: "Kem Truffle",
                    sub: "Parmesan béo mịn",
                    swatch: "bg-amber-100",
                  },
                ]

                return (
                  <div className="space-y-4 rounded-2xl border border-amber-500/20 bg-stone-950/95 p-4 text-stone-100 shadow-xl backdrop-blur-md">
                    {/* 4-Step Pantry Navigation */}
                    <div className="grid grid-cols-4 gap-1.5 rounded-xl bg-white/5 p-1">
                      {(
                        [
                          { id: "base", label: "1. Đế & Size", badge: "✓" },
                          {
                            id: "sauce",
                            label: "2. Xốt",
                            badge: String(selectedSauces.length),
                          },
                          {
                            id: "cheese",
                            label: "3. Phô mai",
                            badge:
                              pickedCheeseCount > 0
                                ? String(pickedCheeseCount)
                                : "",
                          },
                          {
                            id: "toppings",
                            label: "4. Topping",
                            badge:
                              pickedToppingCount > 0
                                ? String(pickedToppingCount)
                                : "",
                          },
                        ] as const
                      ).map((tab) => {
                        const active = pantryStep === tab.id
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setPantryStep(tab.id)}
                            className={`flex items-center justify-center gap-1 rounded-lg px-2 py-2 text-[11px] font-bold transition ${
                              active
                                ? "bg-red-600 text-white shadow"
                                : "text-stone-300 hover:bg-white/10"
                            }`}
                          >
                            <span className="truncate">{tab.label}</span>
                            {tab.badge && (
                              <span
                                className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                                  active
                                    ? "bg-white/20 text-white"
                                    : "bg-amber-500/20 text-amber-300"
                                }`}
                              >
                                {tab.badge}
                              </span>
                            )}
                          </button>
                        )
                      })}
                    </div>

                    {/* Step 1: Size & Crust */}
                    {pantryStep === "base" && (
                      <div className="space-y-4">
                        {sizeAndCrustGroups.map((grp) => {
                          const picked = selectedModifiers[grp.id] ?? []
                          return (
                            <div key={grp.id} className="space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-bold uppercase tracking-wider text-amber-300">
                                  {grp.name}
                                </span>
                                <span className="text-[11px] text-stone-400">
                                  {grp.is_required ? "Bắt buộc" : "Tùy chọn"}
                                </span>
                              </div>
                              <div className="grid grid-cols-2 gap-2">
                                {(grp.modifiers ?? []).map((mod) => {
                                  const checked = picked.includes(mod.id)
                                  return (
                                    <button
                                      key={mod.id}
                                      type="button"
                                      disabled={!mod.is_available}
                                      onClick={() =>
                                        toggleModifier(
                                          grp.id,
                                          mod.id,
                                          grp.max_select ?? 1,
                                        )
                                      }
                                      className={`flex flex-col items-start justify-between gap-1 rounded-xl border p-3 text-left transition ${
                                        checked
                                          ? "border-red-500 bg-red-600/20 text-white shadow-[0_0_16px_rgba(220,38,38,0.28)]"
                                          : "border-white/10 bg-white/5 text-stone-200 hover:border-amber-400/40 hover:bg-white/10"
                                      } ${!mod.is_available ? "cursor-not-allowed opacity-45" : ""}`}
                                    >
                                      <div className="flex w-full items-center justify-between gap-2">
                                        <span className="text-xs font-bold">
                                          {mod.name}
                                        </span>
                                        {checked && (
                                          <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-red-600 text-white">
                                            <Check className="size-2.5" />
                                          </span>
                                        )}
                                      </div>
                                      <span className="text-[11px] text-amber-300/90">
                                        {mod.price_delta > 0
                                          ? `+${formatVnd(mod.price_delta)}`
                                          : "Mặc định"}
                                      </span>
                                    </button>
                                  )
                                })}
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    )}

                    {/* Step 2: Sauce (multi-select 1-4 sauces) */}
                    {pantryStep === "sauce" && (
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold uppercase tracking-wider text-amber-300">
                            Chọn 1–4 loại xốt (chia vùng 3D)
                          </span>
                          <span className="text-[11px] font-semibold text-amber-200">
                            {sauceLayoutLabel}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          {sauceChoices.map((s) => {
                            const active = selectedSauces.includes(s.id)
                            const orderNum = selectedSauces.indexOf(s.id) + 1
                            return (
                              <button
                                key={s.id}
                                type="button"
                                onClick={() => toggleSauce(s.id)}
                                className={`flex items-center gap-2.5 rounded-xl border p-3 text-left transition ${
                                  active
                                    ? "border-red-500 bg-red-600/20 text-white shadow-[0_0_16px_rgba(220,38,38,0.28)]"
                                    : "border-white/10 bg-white/5 text-stone-200 hover:border-amber-400/40"
                                }`}
                              >
                                <span
                                  className={`size-8 shrink-0 rounded-full border-2 border-white/30 shadow-inner ${s.swatch}`}
                                />
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-xs font-bold">
                                    {s.label}
                                  </p>
                                  <p className="truncate text-[11px] text-stone-400">
                                    {s.sub}
                                  </p>
                                </div>
                                {active && (
                                  <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-red-600 text-[10px] font-bold text-white">
                                    {selectedSauces.length > 1 ? (
                                      orderNum
                                    ) : (
                                      <Check className="size-3" />
                                    )}
                                  </span>
                                )}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )}

                    {/* Step 3: Extra Cheese */}
                    {pantryStep === "cheese" && (
                      <div className="space-y-2.5">
                        <span className="text-xs font-bold uppercase tracking-wider text-amber-300">
                          Phô mai Mozzarella &amp; kéo sợi thêm
                        </span>
                        {cheeseMods.length === 0 ? (
                          <p className="rounded-xl border border-white/10 bg-white/5 p-3 text-xs text-stone-300">
                            Bánh đã có sẵn lớp phô mai Mozzarella Ý kéo sợi chuẩn vị. Bạn có thể chọn thêm viền phô mai ở tab <strong>1. Đế &amp; Size</strong>.
                          </p>
                        ) : (
                          <div className="grid grid-cols-2 gap-2">
                            {cheeseMods.map(({ grp, mod }) => {
                              const checked = (
                                selectedModifiers[grp.id] ?? []
                              ).includes(mod.id)
                              return (
                                <button
                                  key={mod.id}
                                  type="button"
                                  disabled={!mod.is_available}
                                  onClick={() =>
                                    toggleModifier(
                                      grp.id,
                                      mod.id,
                                      grp.max_select ?? 3,
                                    )
                                  }
                                  className={`relative flex flex-col items-center gap-1.5 rounded-xl border p-3 text-center transition ${
                                    checked
                                      ? "border-amber-400 bg-amber-500/20 text-white shadow-[0_0_16px_rgba(245,158,11,0.28)]"
                                      : "border-white/10 bg-white/5 text-stone-200 hover:border-amber-400/40"
                                  }`}
                                >
                                  {checked && (
                                    <span className="absolute top-1.5 right-1.5 flex size-4 items-center justify-center rounded-full bg-amber-500 text-stone-950 shadow">
                                      <Check className="size-2.5" />
                                    </span>
                                  )}
                                  <span className="flex size-10 items-center justify-center rounded-full bg-amber-200/20 text-lg">
                                    🧀
                                  </span>
                                  <span className="text-xs font-bold">
                                    {mod.name}
                                  </span>
                                  <span className="text-[11px] text-amber-300">
                                    +{formatVnd(mod.price_delta)}
                                  </span>
                                </button>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Step 4: 3-Column Visual Ingredient Grid (La Luminara / CRUST lab style) */}
                    {pantryStep === "toppings" && (
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold uppercase tracking-wider text-amber-300">
                            Chọn Topping thả lên bánh 3D
                          </span>
                          <span className="text-[11px] text-amber-200/80">
                            Đã chọn {pickedToppingCount}/
                            {toppingGroups[0]?.max_select ?? 5}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          {otherToppingMods.map(({ grp, mod }) => {
                            const checked = (
                              selectedModifiers[grp.id] ?? []
                            ).includes(mod.id)
                            const thumb = getToppingThumb(mod.name)
                            return (
                              <button
                                key={mod.id}
                                type="button"
                                disabled={!mod.is_available}
                                onClick={() =>
                                  toggleModifier(
                                    grp.id,
                                    mod.id,
                                    grp.max_select ?? 5,
                                  )
                                }
                                className={`relative flex flex-col items-center justify-between gap-1.5 rounded-xl border p-2.5 text-center transition ${
                                  checked
                                    ? "border-red-500 bg-red-600/20 text-white shadow-[0_0_14px_rgba(220,38,38,0.3)]"
                                    : "border-white/10 bg-white/5 text-stone-200 hover:border-amber-400/40 hover:bg-white/10"
                                } ${!mod.is_available ? "cursor-not-allowed opacity-45" : ""}`}
                              >
                                {checked && (
                                  <span className="absolute top-1.5 right-1.5 flex size-4 items-center justify-center rounded-full bg-red-600 text-white shadow">
                                    <Check className="size-2.5" />
                                  </span>
                                )}
                                <div className="flex size-11 items-center justify-center overflow-hidden rounded-full bg-black/40 p-1">
                                  {thumb ? (
                                    <img
                                      src={thumb}
                                      alt={mod.name}
                                      className="size-9 object-contain drop-shadow"
                                    />
                                  ) : (
                                    <Pizza className="size-5 text-amber-400" />
                                  )}
                                </div>
                                <span className="line-clamp-2 text-[11px] leading-tight font-semibold">
                                  {mod.name}
                                </span>
                                <span className="text-[10px] font-medium text-amber-300">
                                  +{formatVnd(mod.price_delta)}
                                </span>
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )
              })()
            ) : (
              <div className="space-y-5">
                {(product.modifier_groups ?? []).map((grp) => {
                  const picked = selectedModifiers[grp.id] ?? []
                  const isSingle = (grp.max_select ?? 1) === 1
                  return (
                    <div key={grp.id} className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <Label className="text-sm font-bold">{grp.name}</Label>
                        <Badge variant="secondary" className="text-[11px]">
                          {grp.is_required
                            ? "Bắt buộc"
                            : `Tùy chọn (tối đa ${grp.max_select})`}
                        </Badge>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {(grp.modifiers ?? []).map((mod) => {
                          const checked = picked.includes(mod.id)
                          return (
                            <button
                              key={mod.id}
                              type="button"
                              disabled={!mod.is_available}
                              onClick={() =>
                                toggleModifier(grp.id, mod.id, grp.max_select ?? 1)
                              }
                              className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left text-sm transition ${
                                checked
                                  ? "border-red-600 bg-red-50/80 font-semibold text-red-900 shadow-sm dark:bg-red-950/40 dark:text-red-100"
                                  : "border-stone-200 hover:border-red-300 dark:border-stone-800"
                              } ${!mod.is_available ? "cursor-not-allowed opacity-50" : ""}`}
                            >
                              <span className="flex items-center gap-2">
                                {isSingle ? (
                                  <span
                                    className={`flex size-4 items-center justify-center rounded-full border ${
                                      checked
                                        ? "border-red-600 bg-red-600 text-white"
                                        : "border-stone-400"
                                    }`}
                                  >
                                    {checked && <Check className="size-2.5" />}
                                  </span>
                                ) : (
                                  <Checkbox checked={checked} />
                                )}
                                <span>{mod.name}</span>
                              </span>
                              <span className="text-xs font-medium text-muted-foreground">
                                {mod.price_delta > 0
                                  ? `+${formatVnd(mod.price_delta)}`
                                  : "Mặc định"}
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
              </div>
            ))}

          {/* Special Kitchen Note */}
          <div className="space-y-1.5">
            <Label htmlFor="pizza-note" className="text-sm font-bold">
              Ghi chú riêng cho bếp (tùy chọn)
            </Label>
            <Input
              id="pizza-note"
              maxLength={300}
              placeholder="Ví dụ: Không hành tây, cắt 8 miếng, nướng giòn cạnh..."
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          {storeConflictMsg && (
            <div className="rounded-xl border border-amber-400 bg-amber-50 p-3 text-xs text-amber-950">
              <p className="font-semibold">
                Giỏ Giao Ngay hiện đang có món của cửa hàng khác.
              </p>
              <p className="mt-1">
                Bạn có muốn thay thế giỏ hiện tại bằng món này không?
              </p>
              <Button
                size="sm"
                className="mt-2 bg-red-600 hover:bg-red-700"
                onClick={() => handleAddToCart(true)}
                disabled={addMutation.isPending}
              >
                Đồng ý thay thế &amp; Thêm món
              </Button>
            </div>
          )}

          {/* Edit Mode Banner */}
          {editingCartItem && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400 bg-amber-50 px-4 py-2.5 text-xs text-amber-950">
              <span className="font-bold">
                Đang chỉnh sửa món trong giỏ hàng — mọi thay đổi về Size, Đế,
                Xốt, Topping 3D &amp; Ghi chú sẽ cập nhật trực tiếp vào dòng
                món này.
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 border-amber-500 bg-white text-xs font-bold text-amber-900 hover:bg-amber-100"
                onClick={() => {
                  navigate({
                    to: "/products/$productId",
                    params: { productId },
                    search: { editCartItemId: undefined },
                    replace: true,
                  })
                  window.dispatchEvent(new CustomEvent("unopizza:open-cart"))
                }}
              >
                Hủy chỉnh sửa
              </Button>
            </div>
          )}

          {/* Quantity + Add/Update Cart CTA */}
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <div className="flex items-center rounded-xl border bg-background">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              >
                <Minus className="size-4" />
              </Button>
              <span className="w-10 text-center font-bold">{quantity}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setQuantity((q) => q + 1)}
              >
                <Plus className="size-4" />
              </Button>
            </div>

            {editingCartItem ? (
              <Button
                size="lg"
                className="flex-1 gap-2 bg-red-600 text-base font-bold text-white shadow-md hover:bg-red-700"
                disabled={
                  updateCartItemMutation.isPending ||
                  Boolean(missingRequiredGroup)
                }
                onClick={() => {
                  setBakingPulse((n) => n + 1)
                  updateCartItemMutation.mutate()
                }}
              >
                <ShoppingBag className="size-5" />
                {updateCartItemMutation.isPending
                  ? "Đang cập nhật..."
                  : missingRequiredGroup
                    ? `Vui lòng chọn ${missingRequiredGroup}`
                    : `Cập nhật giỏ hàng · ${formatVnd(liveUnitPrice * quantity)}`}
              </Button>
            ) : isOpsUser ? (
              <Button
                size="lg"
                asChild
                className="flex-1 gap-2 bg-emerald-700 text-base font-bold text-white hover:bg-emerald-800"
              >
                <Link to="/admin">Chế độ xem trước · Mở trang Quản trị</Link>
              </Button>
            ) : (
              <Button
                size="lg"
                className="flex-1 gap-2 bg-red-600 text-base font-bold text-white shadow-md hover:bg-red-700"
                disabled={
                  addMutation.isPending ||
                  Boolean(missingRequiredGroup) ||
                  (product as ProductDetailPublic & { branch_available?: boolean })
                    .branch_available === false
                }
                onClick={() => handleAddToCart(false)}
              >
                <ShoppingBag className="size-5" />
                {(product as ProductDetailPublic & { branch_available?: boolean })
                  .branch_available === false
                  ? "Tạm hết hàng tại chi nhánh đã chọn"
                  : missingRequiredGroup
                    ? `Vui lòng chọn ${missingRequiredGroup}`
                    : `Thêm vào giỏ · ${formatVnd(liveUnitPrice * quantity)}`}
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Customer Reviews Section */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Star className="size-5 fill-amber-400 text-amber-400" />
            Đánh giá từ khách hàng ({reviewsQuery.data?.count ?? 0})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {(reviewsQuery.data?.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Chưa có đánh giá nào cho cửa hàng này. Hãy là người đầu tiên trải
              nghiệm!
            </p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {(reviewsQuery.data?.data ?? []).slice(0, 6).map((rev) => (
                <div
                  key={rev.id}
                  className="rounded-xl border bg-muted/20 p-3.5 text-sm"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">
                      {rev.customer_name || "Khách hàng Unopizza"}
                    </span>
                    <span className="flex items-center gap-0.5 text-amber-500">
                      {Array.from({ length: rev.rating }).map((_, i) => (
                        <Star key={i} className="size-3.5 fill-amber-400" />
                      ))}
                    </span>
                  </div>
                  {rev.comment && (
                    <p className="mt-1.5 text-muted-foreground">{rev.comment}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Related Products */}
      {relatedItems.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center gap-2">
            <Pizza className="size-5 text-red-600" />
            <h2 className="text-xl font-bold">Món ngon liên quan</h2>
          </div>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {relatedItems.map((item) => (
              <ProductCard key={item.id} product={item} />
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
