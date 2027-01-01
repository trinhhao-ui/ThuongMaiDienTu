import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { AxiosError } from "axios"
import {
  Check,
  ChefHat,
  Flame,
  Minus,
  Pencil,
  Pizza,
  Plus,
  Sparkles,
  StickyNote,
} from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { toast } from "sonner"

import type { CartItemPublic } from "@/client"
import { LivePizzaCanvas } from "@/components/PizzaBuilder/LivePizzaCanvas"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { api } from "@/lib/api"
import { formatVnd } from "@/lib/format"
import {
  CUSTOM_PIZZA_BASE_PRICE,
  type CustomPizzaConfig,
  fetchIngredients,
  type IngredientCategory,
  type IngredientItem,
  PIZZA_SIZE_OPTIONS,
  type PizzaSize,
} from "@/lib/pizzaBuilderApi"

interface ProductModifierItem {
  id: string
  name: string
  price_delta: number
  is_available?: boolean
}

interface ProductModifierGroup {
  id: string
  name: string
  min_select?: number
  max_select?: number
  is_required?: boolean
  modifiers?: ProductModifierItem[]
}

interface ProductDetailData {
  id: string
  name: string
  description?: string | null
  base_price: number
  modifier_groups?: ProductModifierGroup[]
}

interface EditCartItemModalProps {
  item: CartItemPublic | null
  open: boolean
  onOpenChange: (open: boolean) => void
}

const INGREDIENT_GROUPS: {
  category: IngredientCategory
  label: string
  single: boolean
}[] = [
  { category: "CRUST", label: "Loại đế bánh", single: true },
  { category: "SAUCE", label: "Nước xốt nền", single: true },
  { category: "CHEESE", label: "Phô mai", single: true },
  { category: "MEAT", label: "Thịt & Hải sản", single: false },
  { category: "VEGGIE", label: "Rau củ & Nấm tươi", single: false },
]

function getToppingBadgeColor(name: string): string {
  const lower = name.toLowerCase()
  if (lower.includes("phô mai") || lower.includes("cheese"))
    return "bg-amber-100 text-amber-800 border-amber-300"
  if (
    lower.includes("pepperoni") ||
    lower.includes("xúc xích") ||
    lower.includes("thịt") ||
    lower.includes("bò") ||
    lower.includes("gà")
  )
    return "bg-red-100 text-red-800 border-red-300"
  if (lower.includes("tôm") || lower.includes("mực") || lower.includes("hải sản"))
    return "bg-orange-100 text-orange-800 border-orange-300"
  if (
    lower.includes("nấm") ||
    lower.includes("ớt") ||
    lower.includes("hành") ||
    lower.includes("olive") ||
    lower.includes("dứa")
  )
    return "bg-emerald-100 text-emerald-800 border-emerald-300"
  return "bg-[#FFF4E5] text-[#7A3520] border-[#E6D3BF]"
}

export function EditCartItemModal({
  item,
  open,
  onOpenChange,
}: EditCartItemModalProps) {
  const queryClient = useQueryClient()

  const customCfg = (item as { custom_config?: CustomPizzaConfig | null } | null)
    ?.custom_config
  const isCustomPizza = Boolean(customCfg?.is_custom_builder)

  // Regular product state
  const [selectedModifierIds, setSelectedModifierIds] = useState<string[]>([])
  // Custom builder state
  const [customPizzaName, setCustomPizzaName] = useState("UnoPizza Tự Tạo")
  const [customSize, setCustomSize] = useState<PizzaSize>("M")
  const [customIngredientIds, setCustomIngredientIds] = useState<string[]>([])
  // Shared state
  const [note, setNote] = useState("")
  const [quantity, setQuantity] = useState(1)

  // Pre-fill EXACT existing options whenever modal opens for an item
  useEffect(() => {
    if (!item || !open) return
    setQuantity(Math.max(1, item.quantity))
    setNote(item.note ?? "")
    if (isCustomPizza && customCfg) {
      setCustomPizzaName(customCfg.pizza_name || "UnoPizza Tự Tạo")
      setCustomSize(customCfg.size || "M")
      setCustomIngredientIds(customCfg.ingredients.map((i) => i.id))
    } else {
      setSelectedModifierIds(
        (item.selected_modifier_ids ?? []).map((id) => String(id)),
      )
    }
  }, [item, open, isCustomPizza, customCfg])

  // Fetch product details + modifier groups for regular items
  const productQuery = useQuery({
    queryKey: ["product-detail", item?.product_id],
    queryFn: async () =>
      (await api.get<ProductDetailData>(`/products/${item!.product_id}`)).data,
    enabled: Boolean(open && item && !isCustomPizza),
  })

  // Fetch ingredients for Custom Builder items
  const ingredientsQuery = useQuery<IngredientItem[]>({
    queryKey: ["pizza-builder-ingredients"],
    queryFn: async () => (await fetchIngredients()).data,
    enabled: Boolean(open && item && isCustomPizza),
  })

  const modifierGroups: ProductModifierGroup[] =
    productQuery.data?.modifier_groups ?? []

  // Toggle modifier respecting single vs multi select and max_select
  const toggleModifier = (group: ProductModifierGroup, modifierId: string) => {
    const groupModIds = new Set((group.modifiers ?? []).map((m) => m.id))
    const isSingle = group.max_select === 1

    setSelectedModifierIds((prev) => {
      const exists = prev.includes(modifierId)
      if (isSingle) {
        // Remove any other option in this group, then select this one
        const withoutGroup = prev.filter((id) => !groupModIds.has(id))
        if (exists && (group.min_select ?? 0) === 0) {
          return withoutGroup
        }
        return [...withoutGroup, modifierId]
      }
      if (exists) {
        return prev.filter((id) => id !== modifierId)
      }
      const currentInGroup = prev.filter((id) => groupModIds.has(id)).length
      if (group.max_select && currentInGroup >= group.max_select) {
        toast.info(
          `Nhóm "${group.name}" chỉ cho phép chọn tối đa ${group.max_select} mục`,
        )
        return prev
      }
      return [...prev, modifierId]
    })
  }

  // Toggle ingredient for Custom Builder pizza
  const toggleCustomIngredient = (
    category: IngredientCategory,
    ingredientId: string,
    single: boolean,
  ) => {
    const allInCat = new Set(
      (ingredientsQuery.data ?? [])
        .filter((i) => i.category === category)
        .map((i) => i.id),
    )
    setCustomIngredientIds((prev) => {
      const exists = prev.includes(ingredientId)
      if (single) {
        const withoutCat = prev.filter((id) => !allInCat.has(id))
        if (exists && category !== "CRUST") return withoutCat
        return [...withoutCat, ingredientId]
      }
      return exists
        ? prev.filter((id) => id !== ingredientId)
        : [...prev, ingredientId]
    })
  }

  // Real-time price calculation
  const priceBreakdown = useMemo(() => {
    if (!item) {
      return { base: 0, surcharge: 0, unitPrice: 0, lineTotal: 0 }
    }
    if (isCustomPizza) {
      const sizeOpt =
        PIZZA_SIZE_OPTIONS.find((s) => s.size === customSize) ??
        PIZZA_SIZE_OPTIONS[1]
      const ingMap = new Map(
        (ingredientsQuery.data ?? []).map((i) => [i.id, i]),
      )
      const ingSum = customIngredientIds.reduce(
        (sum, id) => sum + (ingMap.get(id)?.price ?? 0),
        0,
      )
      const unitPrice = CUSTOM_PIZZA_BASE_PRICE + sizeOpt.price + ingSum
      return {
        base: CUSTOM_PIZZA_BASE_PRICE,
        surcharge: sizeOpt.price + ingSum,
        unitPrice,
        lineTotal: unitPrice * quantity,
      }
    }

    const basePrice = productQuery.data?.base_price ?? item.unit_price
    const modPriceMap = new Map<string, number>()
    for (const grp of modifierGroups) {
      for (const m of grp.modifiers ?? []) {
        modPriceMap.set(m.id, m.price_delta ?? 0)
      }
    }
    const modSum = selectedModifierIds.reduce(
      (sum, id) => sum + (modPriceMap.get(id) ?? 0),
      0,
    )
    const unitPrice = productQuery.data
      ? basePrice + modSum
      : item.unit_price
    return {
      base: basePrice,
      surcharge: modSum,
      unitPrice,
      lineTotal: unitPrice * quantity,
    }
  }, [
    item,
    isCustomPizza,
    customSize,
    customIngredientIds,
    ingredientsQuery.data,
    productQuery.data,
    modifierGroups,
    selectedModifierIds,
    quantity,
  ])

  // Validate required groups for regular products
  const missingGroup = useMemo(() => {
    if (isCustomPizza) return null
    for (const grp of modifierGroups) {
      const minReq = grp.min_select ?? (grp.is_required ? 1 : 0)
      if (minReq > 0) {
        const grpIds = new Set((grp.modifiers ?? []).map((m) => m.id))
        const count = selectedModifierIds.filter((id) => grpIds.has(id)).length
        if (count < minReq) return grp.name
      }
    }
    return null
  }, [isCustomPizza, modifierGroups, selectedModifierIds])

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!item) return
      if (isCustomPizza) {
        await api.put(`/carts/custom-pizza/${item.id}`, {
          pizza_name: customPizzaName.trim() || "UnoPizza Tự Tạo",
          size: customSize,
          ingredient_ids: customIngredientIds,
          quantity,
          note: note.trim(),
        })
        return
      }
      await api.patch(`/carts/items/${item.id}`, {
        quantity,
        selected_modifier_ids: selectedModifierIds,
        note: note.trim(),
        update_note: true,
      })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cart"] })
      queryClient.invalidateQueries({ queryKey: ["checkout-voucher-options"] })
      toast.success("Đã cập nhật tùy chọn món trong giỏ hàng!")
      onOpenChange(false)
    },
    onError: (err) => {
      const detail =
        err instanceof AxiosError
          ? (err.response?.data as { detail?: string })?.detail
          : undefined
      toast.error(detail || "Không thể cập nhật món trong giỏ hàng")
    },
  })

  if (!item) return null

  const thumbUrl = (item as { product_image_url?: string | null })
    .product_image_url
  const selectedIngredients = (ingredientsQuery.data ?? []).filter((i) =>
    customIngredientIds.includes(i.id),
  )
  const customCrust = selectedIngredients.find((i) => i.category === "CRUST")
  const customSauce = selectedIngredients.find((i) => i.category === "SAUCE")
  const customCheese = selectedIngredients.find((i) => i.category === "CHEESE")
  const customToppings = selectedIngredients.filter(
    (i) => i.category === "MEAT" || i.category === "VEGGIE",
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92vh] max-w-3xl flex-col gap-0 overflow-hidden border-[#E6D3BF] bg-[#FFFBF5] p-0 sm:max-w-3xl">
        {/* Header */}
        <DialogHeader className="border-b border-[#EADBC8] bg-gradient-to-r from-[#241B18] via-[#4A1C16] to-[#922820] px-5 py-4 text-left text-white">
          <DialogTitle className="flex items-center gap-2 text-lg font-extrabold text-white">
            <Pencil className="size-4.5 text-amber-300" />
            Chỉnh sửa món trong giỏ hàng
          </DialogTitle>
          <DialogDescription className="text-xs text-amber-100/85">
            Thay đổi kích cỡ, loại đế, topping, ghi chú &amp; số lượng — giá sẽ
            tự động cập nhật ngay lập tức.
          </DialogDescription>
        </DialogHeader>

        {/* Scrollable Body */}
        <div className="grid min-h-0 flex-1 gap-5 overflow-y-auto p-5 md:grid-cols-12">
          {/* Left Column: Visual Preview & Price Summary */}
          <div className="space-y-3 md:col-span-5">
            <div className="overflow-hidden rounded-2xl border border-[#E6D3BF] bg-white shadow-sm">
              {isCustomPizza ? (
                <div className="flex aspect-square items-center justify-center bg-[#FFF4E5] p-3">
                  <LivePizzaCanvas
                    size={customSize}
                    crustKey={customCrust?.visual_key ?? "original_crust"}
                    sauceKey={customSauce?.visual_key ?? null}
                    cheeseKey={customCheese?.visual_key ?? null}
                    toppings={customToppings}
                    isBaked
                  />
                </div>
              ) : (
                <div className="relative aspect-[4/3] w-full overflow-hidden bg-stone-100">
                  <img
                    src={thumbUrl || "/images/menu/pizza-margherita.jpg"}
                    alt={item.product_name}
                    className="size-full object-cover transition-transform duration-300 hover:scale-105"
                  />
                  <Badge className="absolute top-2.5 left-2.5 gap-1 bg-[#241B18]/85 text-[11px] font-bold text-amber-300">
                    <Flame className="size-3" />
                    Nướng củi 400°C
                  </Badge>
                </div>
              )}

              <div className="space-y-2 p-3.5">
                <h3 className="text-base font-extrabold leading-snug text-[#241B18]">
                  {isCustomPizza ? customPizzaName : item.product_name}
                </h3>
                {productQuery.data?.description && !isCustomPizza && (
                  <p className="line-clamp-2 text-xs text-stone-500">
                    {productQuery.data.description}
                  </p>
                )}

                <div className="space-y-1 rounded-xl border border-[#F0E2D2] bg-[#FFF8F0] p-2.5 text-xs">
                  <div className="flex justify-between text-stone-600">
                    <span>Giá cơ bản</span>
                    <span className="font-semibold">
                      {formatVnd(priceBreakdown.base)}
                    </span>
                  </div>
                  <div className="flex justify-between text-stone-600">
                    <span>Phụ phí kích cỡ / đế / topping</span>
                    <span className="font-semibold text-[#922820]">
                      +{formatVnd(priceBreakdown.surcharge)}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-dashed border-[#E6D3BF] pt-1.5 text-sm font-extrabold text-[#241B18]">
                    <span>Đơn giá mới</span>
                    <span className="text-[#D9362B]">
                      {formatVnd(priceBreakdown.unitPrice)}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Quantity Stepper */}
            <div className="flex items-center justify-between rounded-xl border border-[#E6D3BF] bg-white px-3.5 py-2.5">
              <span className="text-xs font-bold text-[#241B18]">Số lượng</span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  className="size-8 rounded-lg border-[#DFCBB2]"
                  disabled={quantity <= 1}
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                >
                  <Minus className="size-3.5" />
                </Button>
                <span className="w-7 text-center text-sm font-extrabold text-[#241B18]">
                  {quantity}
                </span>
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  className="size-8 rounded-lg border-[#DFCBB2]"
                  onClick={() => setQuantity((q) => q + 1)}
                >
                  <Plus className="size-3.5" />
                </Button>
              </div>
            </div>
          </div>

          {/* Right Column: All Customization Options */}
          <div className="space-y-4 md:col-span-7">
            {isCustomPizza ? (
              ingredientsQuery.isLoading ? (
                <div className="space-y-3">
                  {[1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="h-24 animate-pulse rounded-xl bg-stone-200/70"
                    />
                  ))}
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Custom Pizza Name */}
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold text-[#241B18]">
                      Tên chiếc Pizza của bạn
                    </Label>
                    <Input
                      value={customPizzaName}
                      onChange={(e) => setCustomPizzaName(e.target.value)}
                      className="border-[#E6D3BF] bg-white"
                      placeholder="Vd: Pizza Hải Sản Đặc Biệt"
                    />
                  </div>

                  {/* Size S / M / L */}
                  <div className="space-y-2">
                    <Label className="text-xs font-bold text-[#241B18]">
                      Kích cỡ bánh (Bắt buộc)
                    </Label>
                    <div className="grid grid-cols-3 gap-2">
                      {PIZZA_SIZE_OPTIONS.map((opt) => {
                        const active = customSize === opt.size
                        return (
                          <button
                            key={opt.size}
                            type="button"
                            onClick={() => setCustomSize(opt.size)}
                            className={`rounded-xl border p-2.5 text-left transition-all ${
                              active
                                ? "border-[#D9362B] bg-[#FFF2EE] shadow-xs ring-1 ring-[#D9362B]"
                                : "border-[#E6D3BF] bg-white hover:border-[#C99A56]"
                            }`}
                          >
                            <p className="text-xs font-extrabold text-[#241B18]">
                              {opt.label}
                            </p>
                            <p className="text-[10.5px] text-stone-500">
                              {opt.diameter} · {opt.slices}
                            </p>
                            <p className="mt-1 text-[11px] font-bold text-[#D9362B]">
                              {opt.price > 0
                                ? `+${formatVnd(opt.price)}`
                                : "Mặc định"}
                            </p>
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  {/* Builder Ingredient Groups */}
                  {INGREDIENT_GROUPS.map((grp) => {
                    const options = (ingredientsQuery.data ?? []).filter(
                      (i) => i.category === grp.category && i.is_available,
                    )
                    if (options.length === 0) return null
                    return (
                      <div key={grp.category} className="space-y-2">
                        <div className="flex items-center justify-between">
                          <Label className="text-xs font-bold text-[#241B18]">
                            {grp.label}
                          </Label>
                          <span className="text-[10.5px] text-stone-500">
                            {grp.single ? "Chọn 1" : "Chọn nhiều"}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          {options.map((ing) => {
                            const active = customIngredientIds.includes(ing.id)
                            return (
                              <button
                                key={ing.id}
                                type="button"
                                onClick={() =>
                                  toggleCustomIngredient(
                                    grp.category,
                                    ing.id,
                                    grp.single,
                                  )
                                }
                                className={`flex items-center gap-2 rounded-xl border p-2 text-left transition-all ${
                                  active
                                    ? "border-[#D9362B] bg-[#FFF2EE] ring-1 ring-[#D9362B]"
                                    : "border-[#E6D3BF] bg-white hover:border-[#C99A56]"
                                }`}
                              >
                                {ing.image_url ? (
                                  <img
                                    src={ing.image_url}
                                    alt={ing.name}
                                    className="size-8 shrink-0 rounded-lg object-cover"
                                  />
                                ) : (
                                  <span
                                    className="size-7 shrink-0 rounded-lg border"
                                    style={{
                                      backgroundColor: ing.color_hex || "#D9362B",
                                    }}
                                  />
                                )}
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-xs font-bold text-[#241B18]">
                                    {ing.name}
                                  </p>
                                  <p className="text-[10.5px] font-semibold text-[#D9362B]">
                                    {ing.price > 0
                                      ? `+${formatVnd(ing.price)}`
                                      : "Miễn phí"}
                                  </p>
                                </div>
                                {active && (
                                  <Check className="size-4 shrink-0 text-[#D9362B]" />
                                )}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )
            ) : productQuery.isLoading ? (
              <div className="space-y-3">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-24 animate-pulse rounded-xl bg-stone-200/70"
                  />
                ))}
              </div>
            ) : modifierGroups.length === 0 ? (
              <div className="flex items-center gap-2.5 rounded-xl border border-[#E6D3BF] bg-white p-4 text-xs text-stone-600">
                <ChefHat className="size-5 shrink-0 text-[#D9362B]" />
                <span>
                  Món này không có nhóm tùy chọn riêng. Bạn có thể thay đổi số
                  lượng hoặc thêm ghi chú chế biến cho bếp bên dưới.
                </span>
              </div>
            ) : (
              <div className="space-y-4">
                {modifierGroups.map((grp) => {
                  const isSingle = grp.max_select === 1
                  const isRequired = (grp.min_select ?? 0) > 0 || grp.is_required
                  return (
                    <div
                      key={grp.id}
                      className="space-y-2 rounded-2xl border border-[#EFE1D1] bg-white p-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <Pizza className="size-4 text-[#D9362B]" />
                          <span className="text-sm font-extrabold text-[#241B18]">
                            {grp.name}
                          </span>
                        </div>
                        <Badge
                          variant={isRequired ? "default" : "outline"}
                          className={
                            isRequired
                              ? "bg-[#D9362B] text-[10px] font-bold text-white"
                              : "border-[#DFCBB2] text-[10px] text-[#5C3D2E]"
                          }
                        >
                          {isRequired
                            ? "Bắt buộc · Chọn 1"
                            : grp.max_select
                              ? `Tùy chọn · Tối đa ${grp.max_select}`
                              : "Tùy chọn"}
                        </Badge>
                      </div>

                      <div className="grid gap-2 sm:grid-cols-2">
                        {(grp.modifiers ?? [])
                          .filter((m) => m.is_available !== false)
                          .map((mod) => {
                            const active = selectedModifierIds.includes(mod.id)
                            return (
                              <button
                                key={mod.id}
                                type="button"
                                onClick={() => toggleModifier(grp, mod.id)}
                                className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 text-left transition-all ${
                                  active
                                    ? "border-[#D9362B] bg-[#FFF2EE] shadow-xs ring-1 ring-[#D9362B]"
                                    : "border-[#E6D3BF] bg-[#FFFDFB] hover:border-[#C99A56] hover:bg-[#FFF8F0]"
                                }`}
                              >
                                <div className="flex min-w-0 items-center gap-2">
                                  {!isSingle && (
                                    <span
                                      className={`flex size-7 shrink-0 items-center justify-center rounded-lg border text-[10px] font-black ${getToppingBadgeColor(mod.name)}`}
                                    >
                                      <Sparkles className="size-3.5" />
                                    </span>
                                  )}
                                  <div className="min-w-0">
                                    <p className="truncate text-xs font-bold text-[#241B18]">
                                      {mod.name}
                                    </p>
                                    <p className="text-[11px] font-semibold text-[#D9362B]">
                                      {(mod.price_delta ?? 0) > 0
                                        ? `+${formatVnd(mod.price_delta ?? 0)}`
                                        : "Mặc định (0đ)"}
                                    </p>
                                  </div>
                                </div>
                                <span
                                  className={`flex size-5 shrink-0 items-center justify-center border transition-colors ${
                                    isSingle ? "rounded-full" : "rounded-md"
                                  } ${
                                    active
                                      ? "border-[#D9362B] bg-[#D9362B] text-white"
                                      : "border-stone-300 bg-white"
                                  }`}
                                >
                                  {active && <Check className="size-3" />}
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

            {/* Customer Note */}
            <div className="space-y-1.5 rounded-2xl border border-[#EFE1D1] bg-white p-3.5">
              <Label
                htmlFor="edit-cart-item-note"
                className="flex items-center gap-1.5 text-xs font-bold text-[#241B18]"
              >
                <StickyNote className="size-3.5 text-[#D9362B]" />
                Ghi chú riêng cho bếp (tùy chọn)
              </Label>
              <textarea
                id="edit-cart-item-note"
                rows={2}
                maxLength={300}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Vd: Ít hành tây, nướng giòn viền, cắt 8 miếng, kèm thêm tương ớt..."
                className="w-full rounded-xl border border-[#E6D3BF] bg-[#FFFBF7] px-3 py-2 text-xs text-[#241B18] focus:border-[#D9362B] focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Sticky Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EADBC8] bg-white px-5 py-3.5 shadow-[0_-4px_12px_rgba(36,27,24,0.06)]">
          <div>
            <p className="text-[11px] font-medium text-stone-500">
              Tổng cộng ({quantity} món)
            </p>
            <p className="text-lg font-black text-[#D9362B]">
              {formatVnd(priceBreakdown.lineTotal)}
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <Button
              type="button"
              variant="outline"
              className="border-[#DFCBB2] font-bold text-[#5C3D2E] hover:bg-[#FAF1E4]"
              disabled={saveMutation.isPending}
              onClick={() => onOpenChange(false)}
            >
              Hủy
            </Button>
            <Button
              type="button"
              disabled={Boolean(missingGroup) || saveMutation.isPending}
              className="gap-1.5 bg-[#D9362B] px-5 font-extrabold text-white shadow-sm hover:bg-[#B4271D]"
              onClick={() => saveMutation.mutate()}
            >
              {saveMutation.isPending
                ? "Đang lưu..."
                : missingGroup
                  ? `Chọn ${missingGroup}`
                  : "Cập nhật giỏ hàng"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
