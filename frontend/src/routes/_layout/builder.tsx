import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { AxiosError } from "axios"
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChefHat,
  Flame,
  Minus,
  Plus,
  Redo2,
  RotateCcw,
  ShoppingBag,
  Sparkles,
  Undo2,
  X,
} from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"

import { CartsService } from "@/client"
import { QueryErrorState } from "@/components/Common/QueryState"
import { IngredientThumb } from "@/components/PizzaBuilder/LivePizzaCanvas"
import {
  Pizza3DCanvas,
  type PizzaCrust3D,
  type PizzaSauce3D,
  type ToppingKey3D,
} from "@/components/Pizza3D/Pizza3DCanvas"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useBranch } from "@/contexts/BranchContext"
import useAuth, { isLoggedIn } from "@/hooks/useAuth"
import { formatVnd } from "@/lib/format"
import {
  addCustomPizzaToCart,
  CUSTOM_PIZZA_BASE_PRICE,
  type CustomPizzaConfig,
  fetchIngredients,
  type IngredientCategory,
  type IngredientItem,
  PIZZA_SIZE_OPTIONS,
  type PizzaSize,
  updateCustomPizzaInCart,
} from "@/lib/pizzaBuilderApi"

type BuilderStep = 1 | 2 | 3 | 4 | 5

interface BuilderSnapshot {
  size: PizzaSize
  crustId: string | null
  borderId: string | null
  sauceId: string | null
  cheeseId: string | null
  toppingIds: string[]
}

function parseIngredientLabel(rawName: string): { vi: string; en: string | null } {
  const m = rawName.match(/^(.+?)\s*\((.+?)\)\s*$/)
  if (m) {
    return { vi: m[2].trim(), en: m[1].trim() }
  }
  return { vi: rawName.trim(), en: null }
}

function buildAutoPizzaName(
  crust: IngredientItem | null,
  sauce: IngredientItem | null,
  cheese: IngredientItem | null,
  toppings: IngredientItem[],
): string {
  if (toppings.length >= 4) {
    const top2 = toppings
      .slice(0, 2)
      .map((t) => parseIngredientLabel(t.name).vi)
      .join(", ")
    return `Pizza Tự Tạo (${top2} + ${toppings.length - 2} vị)`
  }
  if (toppings.length > 0) {
    const names = toppings.map((t) => parseIngredientLabel(t.name).vi)
    return `Pizza ${names.join(" & ")}`
  }
  const parts: string[] = []
  if (cheese) parts.push(parseIngredientLabel(cheese.name).vi)
  if (sauce) parts.push(parseIngredientLabel(sauce.name).vi)
  if (parts.length > 0) return `Pizza ${parts.join(" · ")}`
  if (crust) return `Pizza ${parseIngredientLabel(crust.name).vi}`
  return "UnoPizza Tự Tạo"
}

export const Route = createFileRoute("/_layout/builder")({
  component: PizzaBuilderPage,
  validateSearch: (
    search: Record<string, unknown>,
  ): { editItemId?: string } =>
    typeof search.editItemId === "string"
      ? { editItemId: search.editItemId }
      : {},
  head: () => ({
    meta: [{ title: "Tự tạo Pizza (Live Builder) - UnoPizza" }],
  }),
})

const STEPS: {
  id: BuilderStep
  label: string
  title: string
  subtitle: string
}[] = [
  {
    id: 1,
    label: "Đế bánh",
    title: "Bước 1: Chọn đế bánh",
    subtitle: "Bột tươi ủ lạnh 48 giờ — chọn độ mỏng dày bạn yêu thích.",
  },
  {
    id: 2,
    label: "Sốt nền",
    title: "Bước 2: Chọn sốt nền",
    subtitle: "Phết 1 loại sốt lên mặt bánh. Nhấn lại để bỏ chọn.",
  },
  {
    id: 3,
    label: "Phô mai",
    title: "Bước 3: Chọn phô mai",
    subtitle: "Rắc lớp phô mai tươi tan chảy. Nhấn lại để bỏ chọn.",
  },
  {
    id: 4,
    label: "Topping",
    title: "Bước 4: Chọn topping yêu thích",
    subtitle: "Chỉ những nguyên liệu bạn chọn mới xuất hiện trực tiếp trên bánh 3D.",
  },
  {
    id: 5,
    label: "Viền bánh",
    title: "Bước 5: Chọn viền bánh",
    subtitle: "Nâng cấp viền phô mai béo ngậy hoặc giữ viền nướng củi nguyên bản.",
  },
]

function PizzaBuilderPage() {
  const { editItemId } = Route.useSearch()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const loggedIn = isLoggedIn()
  const { user: currentUser } = useAuth()
  const { selectedBranch, openPicker } = useBranch()

  const isOpsUser = Boolean(
    loggedIn &&
      (currentUser?.is_superuser ||
        ["ADMIN", "STORE_MANAGER", "STAFF"].includes(currentUser?.role ?? "")),
  )

  const [step, setStep] = useState<BuilderStep>(1)
  const [pizzaName, setPizzaName] = useState("UnoPizza Tự Tạo")
  const [isCustomName, setIsCustomName] = useState(false)
  const [size, setSize] = useState<PizzaSize>("M")
  const [crustId, setCrustId] = useState<string | null>(null)
  const [borderId, setBorderId] = useState<string | null>(null)
  const [sauceId, setSauceId] = useState<string | null>(null)
  const [cheeseId, setCheeseId] = useState<string | null>(null)
  const [toppingIds, setToppingIds] = useState<string[]>([])
  const [quantity, setQuantity] = useState(1)
  const [bakingPulse, setBakingPulse] = useState(0)
  const [initialized, setInitialized] = useState(false)

  // Undo / Redo history stack
  const [undoStack, setUndoStack] = useState<BuilderSnapshot[]>([])
  const [redoStack, setRedoStack] = useState<BuilderSnapshot[]>([])
  const currentSnapshotRef = useRef<BuilderSnapshot>({
    size: "M",
    crustId: null,
    borderId: null,
    sauceId: null,
    cheeseId: null,
    toppingIds: [],
  })

  useEffect(() => {
    currentSnapshotRef.current = {
      size,
      crustId,
      borderId,
      sauceId,
      cheeseId,
      toppingIds,
    }
  }, [size, crustId, borderId, sauceId, cheeseId, toppingIds])

  const pushHistory = useCallback(() => {
    setUndoStack((prev) => [...prev.slice(-24), currentSnapshotRef.current])
    setRedoStack([])
  }, [])

  const applySnapshot = useCallback((snap: BuilderSnapshot) => {
    setSize(snap.size)
    setCrustId(snap.crustId)
    setBorderId(snap.borderId)
    setSauceId(snap.sauceId)
    setCheeseId(snap.cheeseId)
    setToppingIds(snap.toppingIds)
  }, [])

  const handleUndo = () => {
    if (undoStack.length === 0) return
    const prevSnap = undoStack[undoStack.length - 1]
    setUndoStack((s) => s.slice(0, -1))
    setRedoStack((r) => [...r, currentSnapshotRef.current])
    applySnapshot(prevSnap)
  }

  const handleRedo = () => {
    if (redoStack.length === 0) return
    const nextSnap = redoStack[redoStack.length - 1]
    setRedoStack((r) => r.slice(0, -1))
    setUndoStack((s) => [...s, currentSnapshotRef.current])
    applySnapshot(nextSnap)
  }

  const ingredientsQuery = useQuery({
    queryKey: ["builder-ingredients"],
    queryFn: () => fetchIngredients(),
  })

  const instantCartQuery = useQuery({
    queryKey: ["cart", "INSTANT"],
    queryFn: async () =>
      (await CartsService.getMyCart({ path: { cart_type: "INSTANT" } })).data,
    enabled: Boolean(editItemId && loggedIn),
  })

  const ingredients = ingredientsQuery.data?.data ?? []

  const byCategory = useMemo(() => {
    const map: Record<IngredientCategory, IngredientItem[]> = {
      CRUST: [],
      SAUCE: [],
      CHEESE: [],
      MEAT: [],
      VEGGIE: [],
    }
    for (const ing of ingredients) {
      if (ing.is_available && map[ing.category]) {
        map[ing.category].push(ing)
      }
    }
    return map
  }, [ingredients])

  // Split CRUST ingredients into base crusts vs stuffed borders (e.g. cheese_burst)
  const baseCrusts = useMemo(
    () =>
      byCategory.CRUST.filter(
        (c) =>
          !c.visual_key.toLowerCase().includes("burst") &&
          !c.name.toLowerCase().includes("viền"),
      ),
    [byCategory.CRUST],
  )
  const borderOptions = useMemo(
    () =>
      byCategory.CRUST.filter(
        (c) =>
          c.visual_key.toLowerCase().includes("burst") ||
          c.name.toLowerCase().includes("viền"),
      ),
    [byCategory.CRUST],
  )

  const ingById = useMemo(
    () => new Map(ingredients.map((i) => [i.id, i])),
    [ingredients],
  )

  // Initialize: default to ONLY base crust (0 toppings, 0 sauce, 0 extra cheese) OR hydrate from cart editItemId
  useEffect(() => {
    if (initialized || ingredients.length === 0) return
    if (editItemId) {
      const cartItem = instantCartQuery.data?.items?.find(
        (i) => i.id === editItemId,
      )
      if (!cartItem) {
        if (instantCartQuery.isLoading) return
      } else {
        const cfg = (
          cartItem as { custom_config?: CustomPizzaConfig | null }
        ).custom_config
        if (cfg?.is_custom_builder) {
          setPizzaName(cfg.pizza_name || "UnoPizza Tự Tạo")
          setIsCustomName(true)
          setSize(cfg.size || "M")
          setQuantity(cartItem.quantity)
          const crustIng = cfg.ingredients.find((i) => i.category === "CRUST")
          if (crustIng) {
            const isBorder =
              crustIng.visual_key.toLowerCase().includes("burst") ||
              crustIng.name.toLowerCase().includes("viền")
            if (isBorder) {
              setBorderId(crustIng.id)
              setCrustId(baseCrusts[0]?.id ?? null)
            } else {
              setCrustId(crustIng.id)
              setBorderId(null)
            }
          }
          const sauceIng = cfg.ingredients.find((i) => i.category === "SAUCE")
          const cheeseIng = cfg.ingredients.find((i) => i.category === "CHEESE")
          const tops = cfg.ingredients
            .filter((i) => i.category === "MEAT" || i.category === "VEGGIE")
            .map((i) => i.id)
          setSauceId(sauceIng?.id ?? null)
          setCheeseId(cheeseIng?.id ?? null)
          setToppingIds(tops)
          setInitialized(true)
          return
        }
      }
    }

    // Fresh builder: ONLY default base crust, 0 toppings, 0 sauce, 0 cheese
    const defaultCrust =
      baseCrusts.find((c) => c.visual_key === "thin_crust") ??
      baseCrusts[0] ??
      byCategory.CRUST[0] ??
      null
    setCrustId(defaultCrust?.id ?? null)
    setBorderId(null)
    setSauceId(null)
    setCheeseId(null)
    setToppingIds([])
    setInitialized(true)
  }, [
    initialized,
    ingredients,
    editItemId,
    instantCartQuery.data,
    instantCartQuery.isLoading,
    baseCrusts,
    byCategory.CRUST,
  ])

  const selectedCrust = crustId ? (ingById.get(crustId) ?? null) : null
  const selectedBorder = borderId ? (ingById.get(borderId) ?? null) : null
  const selectedSauce = sauceId ? (ingById.get(sauceId) ?? null) : null
  const selectedCheese = cheeseId ? (ingById.get(cheeseId) ?? null) : null
  const selectedToppings = useMemo(
    () =>
      toppingIds
        .map((id) => ingById.get(id))
        .filter((x): x is IngredientItem => Boolean(x)),
    [toppingIds, ingById],
  )

  useEffect(() => {
    if (!initialized || isCustomName) return
    setPizzaName(
      buildAutoPizzaName(
        selectedCrust,
        selectedSauce,
        selectedCheese,
        selectedToppings,
      ),
    )
  }, [
    initialized,
    isCustomName,
    selectedCrust,
    selectedSauce,
    selectedCheese,
    selectedToppings,
  ])

  // Exact mapping to 3D Canvas (blankCanvasMode=true -> ZERO auto toppings!)
  const builder3DProps = useMemo(() => {
    let crust3D: PizzaCrust3D = "thin"
    if (selectedBorder) {
      const bKey = selectedBorder.visual_key.toLowerCase()
      const bName = selectedBorder.name.toLowerCase()
      crust3D =
        bKey.includes("sausage") || bName.includes("xúc xích")
          ? "sausage"
          : "cheese"
    } else if (selectedCrust) {
      const cKey = selectedCrust.visual_key.toLowerCase()
      const cName = selectedCrust.name.toLowerCase()
      if (cKey.includes("thick") || cKey.includes("original") || cName.includes("dày") || cName.includes("truyền thống")) {
        crust3D = "thick"
      } else {
        crust3D = "thin"
      }
    }

    const sauces3D: PizzaSauce3D[] = []
    if (selectedSauce) {
      const sKey = selectedSauce.visual_key.toLowerCase()
      if (sKey.includes("pesto")) sauces3D.push("pesto")
      else if (sKey.includes("bbq")) sauces3D.push("bbq")
      else if (sKey.includes("cream")) sauces3D.push("cream")
      else sauces3D.push("tomato")
    }

    const toppingSet = new Set<ToppingKey3D>()
    if (selectedCheese) {
      toppingSet.add("extra_cheese")
    }
    for (const t of selectedToppings) {
      const k = t.visual_key.toLowerCase()
      const n = t.name.toLowerCase()
      if (k.includes("pepperoni")) toppingSet.add("pepperoni")
      else if (k.includes("sausage") || k.includes("beef") || k.includes("chicken"))
        toppingSet.add("sausage")
      else if (k.includes("ham") || k.includes("bacon")) toppingSet.add("ham")
      else if (k.includes("seafood") || k.includes("shrimp") || n.includes("tôm"))
        toppingSet.add("shrimp")
      else if (k.includes("mushroom") || n.includes("nấm"))
        toppingSet.add("mushroom")
      else if (k.includes("onion") || n.includes("hành")) toppingSet.add("onion")
      else if (k.includes("bell_pepper") || n.includes("ớt chuông"))
        toppingSet.add("bell_pepper")
      else if (k.includes("olive") || n.includes("ô liu")) toppingSet.add("olive")
      else if (k.includes("basil") || n.includes("húng quế"))
        toppingSet.add("basil")
      else if (k.includes("pineapple") || k.includes("corn") || n.includes("dứa"))
        toppingSet.add("pineapple")
    }

    return {
      crust3D,
      sauces3D,
      toppings3D: Array.from(toppingSet),
    }
  }, [selectedCrust, selectedBorder, selectedSauce, selectedCheese, selectedToppings])

  const sizeInfo =
    PIZZA_SIZE_OPTIONS.find((s) => s.size === size) ?? PIZZA_SIZE_OPTIONS[1]

  // Active crust sent to backend: if border (cheese_burst) is selected, use it as the CRUST ingredient; otherwise use selectedCrust
  const effectiveCrustForCart = selectedBorder ?? selectedCrust

  const unitPrice = useMemo(() => {
    const ingSum =
      (effectiveCrustForCart?.price ?? 0) +
      (selectedSauce?.price ?? 0) +
      (selectedCheese?.price ?? 0) +
      selectedToppings.reduce((acc, t) => acc + t.price, 0)
    return CUSTOM_PIZZA_BASE_PRICE + sizeInfo.price + ingSum
  }, [
    effectiveCrustForCart,
    selectedSauce,
    selectedCheese,
    selectedToppings,
    sizeInfo.price,
  ])

  const totalPrice = unitPrice * quantity

  // Completion progress (5 steps)
  const completedStepsCount = [
    Boolean(selectedCrust),
    Boolean(selectedSauce),
    Boolean(selectedCheese),
    selectedToppings.length > 0,
    Boolean(selectedBorder || step === 5),
  ].filter(Boolean).length

  const toggleTopping = (id: string) => {
    pushHistory()
    setToppingIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )
  }

  const handleReset = () => {
    pushHistory()
    const defaultCrust =
      baseCrusts.find((c) => c.visual_key === "thin_crust") ??
      baseCrusts[0] ??
      null
    setIsCustomName(false)
    setSize("M")
    setCrustId(defaultCrust?.id ?? null)
    setBorderId(null)
    setSauceId(null)
    setCheeseId(null)
    setToppingIds([])
    setQuantity(1)
    setStep(1)
    toast.info("Đã đặt lại về đế bánh nguyên bản (0 topping)")
  }

  const savePizzaMutation = useMutation({
    mutationFn: async () => {
      const allIds = [
        ...(effectiveCrustForCart ? [effectiveCrustForCart.id] : []),
        ...(selectedSauce ? [selectedSauce.id] : []),
        ...(selectedCheese ? [selectedCheese.id] : []),
        ...toppingIds,
      ]
      if (editItemId) {
        return updateCustomPizzaInCart(editItemId, {
          pizza_name: pizzaName.trim() || "UnoPizza Tự Tạo",
          size,
          ingredient_ids: allIds,
          quantity,
        })
      }
      if (!selectedBranch) {
        openPicker(
          "Vui lòng chọn chi nhánh UnoPizza phục vụ trước khi thêm bánh tự tạo vào giỏ hàng.",
        )
        throw new Error("Vui lòng chọn chi nhánh UnoPizza trước.")
      }
      return addCustomPizzaToCart({
        pizza_name: pizzaName.trim() || "UnoPizza Tự Tạo",
        size,
        ingredient_ids: allIds,
        quantity,
        store_id: selectedBranch.id,
        replace_cart: false,
      })
    },
    onSuccess: () => {
      setBakingPulse((n) => n + 1)
      queryClient.invalidateQueries({ queryKey: ["cart"] })
      toast.success(
        editItemId
          ? `Đã cập nhật "${pizzaName}" trong giỏ hàng!`
          : `Đã thêm "${pizzaName}" vào giỏ hàng!`,
      )
      if (editItemId) {
        navigate({ to: "/builder", search: {}, replace: true })
      }
      window.dispatchEvent(new CustomEvent("unopizza:open-cart"))
    },
    onError: (err) => {
      const status = err instanceof AxiosError ? err.response?.status : undefined
      const detail =
        err instanceof AxiosError
          ? (err.response?.data as { detail?: string })?.detail
          : err instanceof Error
            ? err.message
            : undefined
      toast.error(detail || "Không thể lưu bánh vào giỏ hàng")
      if (status === 409) {
        openPicker(
          detail ||
            "Giỏ hàng đang gắn với chi nhánh khác. Vui lòng chọn lại chi nhánh phù hợp.",
        )
      }
    },
  })

  const handleSubmitCart = () => {
    if (!loggedIn) {
      toast.info("Vui lòng đăng nhập để thêm Pizza tự tạo vào giỏ hàng")
      navigate({ to: "/login", search: { redirect: "/builder" } })
      return
    }
    if (!effectiveCrustForCart) {
      toast.error("Vui lòng chọn đế bánh trước khi thêm vào giỏ")
      setStep(1)
      return
    }
    savePizzaMutation.mutate()
  }

  if (ingredientsQuery.isError) {
    return (
      <QueryErrorState
        title="Không tải được danh sách nguyên liệu Pizza Builder"
        onRetry={() => ingredientsQuery.refetch()}
      />
    )
  }

  const activeStepMeta = STEPS.find((s) => s.id === step) ?? STEPS[0]

  const renderCard = (
    ing: IngredientItem,
    isSelected: boolean,
    onClick: () => void,
  ) => {
    const label = parseIngredientLabel(ing.name)
    return (
      <button
        key={ing.id}
        type="button"
        onClick={onClick}
        className={`group relative flex flex-col items-center gap-1.5 rounded-2xl border p-3 text-center transition-all duration-150 ${
          isSelected
            ? "border-[#D9362B] bg-[#FFF2EE] shadow-sm ring-1 ring-[#D9362B]"
            : "border-[#E6D3BF] bg-white hover:-translate-y-0.5 hover:border-[#C99A56] hover:bg-[#FFFBF5]"
        }`}
      >
        {isSelected && (
          <span className="absolute top-2 right-2 flex size-5 items-center justify-center rounded-full bg-[#D9362B] text-white shadow-xs">
            <Check className="size-3" />
          </span>
        )}
        <div className="flex size-12 items-center justify-center overflow-hidden rounded-full border border-[#F0E2D2] bg-[#FFF8F0]">
          <IngredientThumb
            visualKey={ing.visual_key}
            colorHex={ing.color_hex}
            imageUrl={ing.image_url}
            name={label.vi}
          />
        </div>
        <span className="line-clamp-2 text-xs font-bold leading-snug text-[#241B18]">
          {label.vi}
        </span>
        <span className="text-[11px] font-bold text-[#D9362B]">
          {ing.price > 0 ? `+${formatVnd(ing.price)}` : "Miễn phí"}
        </span>
      </button>
    )
  }

  return (
    <div className="space-y-5 pb-24 font-sans text-[#241B18]">
      {/* ================= KHU VỰC 1: THÔNG TIN PIZZA & TIẾN TRÌNH ================= */}
      <section className="rounded-3xl border border-[#E6D3BF] bg-gradient-to-r from-[#241B18] via-[#4A1C16] to-[#922820] p-5 text-white shadow-lg">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge className="gap-1 bg-amber-400 font-extrabold text-[#241B18] hover:bg-amber-400">
                <ChefHat className="size-3.5" />
                LIVE PIZZA BUILDER
              </Badge>
              <span className="text-xs font-medium text-amber-100/90">
                Giá cơ bản: <strong>{formatVnd(CUSTOM_PIZZA_BASE_PRICE)}</strong>{" "}
                · Bước {step}/5
              </span>
              {editItemId && (
                <Badge className="bg-emerald-500 text-xs font-bold text-white">
                  Đang chỉnh sửa bánh trong giỏ
                </Badge>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Input
                value={pizzaName}
                onChange={(e) => {
                  setPizzaName(e.target.value)
                  setIsCustomName(true)
                }}
                maxLength={80}
                aria-label="Tên chiếc Pizza của bạn"
                className="h-10 max-w-sm border-white/25 bg-white/10 text-base font-extrabold text-white placeholder:text-white/60 focus-visible:ring-amber-300"
                placeholder="Đặt tên cho chiếc Pizza của bạn..."
              />

              {/* Size Selector S / M / L */}
              <div className="flex items-center gap-1.5 rounded-xl bg-black/25 p-1">
                {PIZZA_SIZE_OPTIONS.map((opt) => {
                  const active = size === opt.size
                  return (
                    <button
                      key={opt.size}
                      type="button"
                      onClick={() => {
                        pushHistory()
                        setSize(opt.size)
                      }}
                      className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                        active
                          ? "bg-amber-400 text-[#241B18] shadow-xs"
                          : "text-amber-100 hover:bg-white/10"
                      }`}
                    >
                      {opt.label} ({opt.diameter})
                      {opt.price > 0 ? ` +${Math.round(opt.price / 1000)}K` : ""}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>

          {/* Undo / Redo / Reset + Progress */}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={undoStack.length === 0}
              onClick={handleUndo}
              className="h-9 gap-1 border-white/25 bg-white/10 text-xs font-semibold text-white hover:bg-white/20 hover:text-white"
            >
              <Undo2 className="size-3.5" />
              Hoàn tác
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={redoStack.length === 0}
              onClick={handleRedo}
              className="h-9 gap-1 border-white/25 bg-white/10 text-xs font-semibold text-white hover:bg-white/20 hover:text-white"
            >
              <Redo2 className="size-3.5" />
              Làm lại
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleReset}
              className="h-9 gap-1 border-white/25 bg-white/10 text-xs font-semibold text-white hover:bg-white/20 hover:text-white"
            >
              <RotateCcw className="size-3.5" />
              Đặt lại
            </Button>
          </div>
        </div>

        {/* 5-step progress bar */}
        <div className="mt-4 space-y-1">
          <div className="flex justify-between text-[11px] font-medium text-amber-100/85">
            <span>Tiến trình hoàn thiện chiếc bánh của bạn</span>
            <span>{completedStepsCount}/5 nhóm nguyên liệu</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-white/15">
            <div
              className="h-full rounded-full bg-gradient-to-r from-amber-300 to-orange-400 transition-all duration-300"
              style={{ width: `${Math.max(20, (step / 5) * 100)}%` }}
            />
          </div>
        </div>
      </section>

      {/* ================= MAIN WORKSPACE: 3D STAGE + 5-STEP INGREDIENTS + SUMMARY ================= */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* KHU VỰC 2 – KHÔNG GIAN SÁNG TẠO PIZZA 3D */}
        <section className="space-y-3 lg:col-span-5">
          <div className="overflow-hidden rounded-3xl border border-[#E6D3BF] bg-white p-3 shadow-sm">
            <Pizza3DCanvas
              productName={pizzaName}
              category="PIZZA_CUSTOM"
              size={size}
              crust={builder3DProps.crust3D}
              sauces={builder3DProps.sauces3D}
              toppings={builder3DProps.toppings3D}
              bakingPulse={bakingPulse}
              blankCanvasMode
              heightClass="h-[380px] sm:h-[440px]"
            />

            {/* Live layer status badges directly synced to user selections */}
            <div className="mt-3 flex flex-wrap items-center gap-1.5 rounded-2xl border border-[#F0E2D2] bg-[#FFF8F0] p-3 text-xs">
              <Badge variant="outline" className="border-[#DFCBB2] bg-white font-semibold text-[#241B18]">
                Đế:{" "}
                {selectedCrust
                  ? parseIngredientLabel(selectedCrust.name).vi
                  : "Chưa chọn"}
              </Badge>
              <Badge variant="outline" className="border-[#DFCBB2] bg-white font-semibold text-[#241B18]">
                Sốt:{" "}
                {selectedSauce
                  ? parseIngredientLabel(selectedSauce.name).vi
                  : "Chưa chọn"}
              </Badge>
              <Badge variant="outline" className="border-[#DFCBB2] bg-white font-semibold text-[#241B18]">
                Phô mai:{" "}
                {selectedCheese
                  ? parseIngredientLabel(selectedCheese.name).vi
                  : "Chưa chọn"}
              </Badge>
              <Badge className="bg-[#D9362B] font-bold text-white hover:bg-[#D9362B]">
                Topping: {selectedToppings.length} món
              </Badge>
              {selectedBorder && (
                <Badge className="bg-amber-500 font-bold text-[#241B18] hover:bg-amber-500">
                  {parseIngredientLabel(selectedBorder.name).vi}
                </Badge>
              )}
            </div>
          </div>
        </section>

        {/* KHU VỰC 3 – DANH SÁCH NGUYÊN LIỆU 5 BƯỚC */}
        <section className="flex flex-col rounded-3xl border border-[#E6D3BF] bg-white p-5 shadow-sm lg:col-span-4">
          {/* 5 Step Tabs */}
          <div className="flex flex-wrap gap-1.5 border-b border-[#F3E5D5] pb-3">
            {STEPS.map((s) => {
              const active = step === s.id
              const badgeCount =
                s.id === 1
                  ? selectedCrust
                    ? 1
                    : 0
                  : s.id === 2
                    ? selectedSauce
                      ? 1
                      : 0
                    : s.id === 3
                      ? selectedCheese
                        ? 1
                        : 0
                      : s.id === 4
                        ? selectedToppings.length
                        : selectedBorder
                          ? 1
                          : 0
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStep(s.id)}
                  className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold transition ${
                    active
                      ? "bg-[#D9362B] text-white shadow-xs"
                      : "bg-[#FFF4E5] text-[#5C3D2E] hover:bg-[#FDE5CC]"
                  }`}
                >
                  <span>
                    {s.id}. {s.label}
                  </span>
                  {badgeCount > 0 && (
                    <span
                      className={`rounded-full px-1.5 text-[10px] font-extrabold ${
                        active
                          ? "bg-white/25 text-white"
                          : "bg-[#D9362B] text-white"
                      }`}
                    >
                      {badgeCount}
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          <div className="mt-3.5">
            <h2 className="text-lg font-extrabold tracking-tight text-[#241B18]">
              {activeStepMeta.title}
            </h2>
            <p className="mt-0.5 text-xs text-stone-500">
              {activeStepMeta.subtitle}
            </p>
          </div>

          {/* Step Content */}
          <div className="mt-4 flex-1">
            {ingredientsQuery.isLoading ? (
              <div className="grid grid-cols-2 gap-2.5">
                {[1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className="h-28 animate-pulse rounded-2xl bg-stone-100"
                  />
                ))}
              </div>
            ) : step === 1 ? (
              <div className="grid grid-cols-2 gap-2.5">
                {baseCrusts.map((ing) =>
                  renderCard(ing, crustId === ing.id, () => {
                    pushHistory()
                    setCrustId(ing.id)
                  }),
                )}
              </div>
            ) : step === 2 ? (
              <div className="grid grid-cols-2 gap-2.5">
                {byCategory.SAUCE.map((ing) =>
                  renderCard(ing, sauceId === ing.id, () => {
                    pushHistory()
                    setSauceId((prev) => (prev === ing.id ? null : ing.id))
                  }),
                )}
              </div>
            ) : step === 3 ? (
              <div className="grid grid-cols-2 gap-2.5">
                {byCategory.CHEESE.map((ing) =>
                  renderCard(ing, cheeseId === ing.id, () => {
                    pushHistory()
                    setCheeseId((prev) => (prev === ing.id ? null : ing.id))
                  }),
                )}
              </div>
            ) : step === 4 ? (
              <div className="max-h-[380px] space-y-4 overflow-y-auto pr-1">
                <div>
                  <p className="mb-2 text-[11px] font-extrabold uppercase tracking-wider text-[#922820]">
                    Thịt &amp; Hải sản ({byCategory.MEAT.length})
                  </p>
                  <div className="grid grid-cols-2 gap-2.5">
                    {byCategory.MEAT.map((ing) =>
                      renderCard(ing, toppingIds.includes(ing.id), () =>
                        toggleTopping(ing.id),
                      ),
                    )}
                  </div>
                </div>
                <div>
                  <p className="mb-2 text-[11px] font-extrabold uppercase tracking-wider text-emerald-700">
                    Rau củ &amp; Nấm tươi ({byCategory.VEGGIE.length})
                  </p>
                  <div className="grid grid-cols-2 gap-2.5">
                    {byCategory.VEGGIE.map((ing) =>
                      renderCard(ing, toppingIds.includes(ing.id), () =>
                        toggleTopping(ing.id),
                      ),
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    pushHistory()
                    setBorderId(null)
                  }}
                  className={`relative flex flex-col items-center gap-1.5 rounded-2xl border p-3 text-center transition-all ${
                    borderId === null
                      ? "border-[#D9362B] bg-[#FFF2EE] shadow-sm ring-1 ring-[#D9362B]"
                      : "border-[#E6D3BF] bg-white hover:border-[#C99A56]"
                  }`}
                >
                  {borderId === null && (
                    <span className="absolute top-2 right-2 flex size-5 items-center justify-center rounded-full bg-[#D9362B] text-white">
                      <Check className="size-3" />
                    </span>
                  )}
                  <div className="flex size-12 items-center justify-center rounded-full bg-[#FFF4E5] text-[#D9362B]">
                    <Flame className="size-6" />
                  </div>
                  <span className="text-xs font-bold text-[#241B18]">
                    Viền nướng củi nguyên bản
                  </span>
                  <span className="text-[11px] font-bold text-[#D9362B]">
                    Miễn phí
                  </span>
                </button>
                {borderOptions.map((ing) =>
                  renderCard(ing, borderId === ing.id, () => {
                    pushHistory()
                    setBorderId((prev) => (prev === ing.id ? null : ing.id))
                  }),
                )}
              </div>
            )}
          </div>

          {/* Step Navigation Footer */}
          <div className="mt-4 flex items-center justify-between gap-2 border-t border-dashed border-[#EADBC8] pt-3.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={step === 1}
              onClick={() => setStep((s) => Math.max(1, s - 1) as BuilderStep)}
              className="gap-1 border-[#DFCBB2] text-xs font-bold"
            >
              <ArrowLeft className="size-3.5" />
              Bước trước
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={step === 5}
              onClick={() => setStep((s) => Math.min(5, s + 1) as BuilderStep)}
              className="gap-1 bg-[#241B18] text-xs font-bold text-white hover:bg-[#3A2B24]"
            >
              Bước tiếp theo
              <ArrowRight className="size-3.5" />
            </Button>
          </div>
        </section>

        {/* KHU VỰC 4 – TÓM TẮT ĐƠN HÀNG */}
        <aside className="flex flex-col justify-between rounded-3xl border border-[#E6D3BF] bg-white p-5 shadow-sm lg:col-span-3">
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-[#F3E5D5] pb-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#922820]">
                  Tóm tắt chiếc bánh
                </p>
                <h3 className="text-base font-extrabold text-[#241B18]">
                  {pizzaName}
                </h3>
              </div>
              <Sparkles className="size-5 text-amber-500" />
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-stone-600">
                  Cỡ bánh ({sizeInfo.label} · {sizeInfo.diameter})
                </span>
                <span className="font-bold">
                  {formatVnd(CUSTOM_PIZZA_BASE_PRICE + sizeInfo.price)}
                </span>
              </div>

              <div className="flex justify-between">
                <span className="text-stone-600">
                  {selectedBorder
                    ? parseIngredientLabel(selectedBorder.name).vi
                    : selectedCrust
                      ? parseIngredientLabel(selectedCrust.name).vi
                      : "Đế bánh"}
                </span>
                <span className="font-bold">
                  {(effectiveCrustForCart?.price ?? 0) > 0
                    ? `+${formatVnd(effectiveCrustForCart!.price)}`
                    : "Miễn phí"}
                </span>
              </div>

              {selectedSauce && (
                <div className="flex items-center justify-between gap-1">
                  <span className="text-stone-600">
                    Sốt: {parseIngredientLabel(selectedSauce.name).vi}
                  </span>
                  <div className="flex items-center gap-1">
                    <span className="font-bold">
                      {selectedSauce.price > 0
                        ? `+${formatVnd(selectedSauce.price)}`
                        : "Miễn phí"}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        pushHistory()
                        setSauceId(null)
                      }}
                      className="text-stone-400 hover:text-red-600"
                      title="Bỏ sốt"
                    >
                      <X className="size-3" />
                    </button>
                  </div>
                </div>
              )}

              {selectedCheese && (
                <div className="flex items-center justify-between gap-1">
                  <span className="text-stone-600">
                    Phô mai: {parseIngredientLabel(selectedCheese.name).vi}
                  </span>
                  <div className="flex items-center gap-1">
                    <span className="font-bold">
                      {selectedCheese.price > 0
                        ? `+${formatVnd(selectedCheese.price)}`
                        : "Miễn phí"}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        pushHistory()
                        setCheeseId(null)
                      }}
                      className="text-stone-400 hover:text-red-600"
                      title="Bỏ phô mai"
                    >
                      <X className="size-3" />
                    </button>
                  </div>
                </div>
              )}

              <div className="border-t border-dashed border-[#EADBC8] pt-2">
                <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-stone-500">
                  Topping đã chọn ({selectedToppings.length})
                </p>
                {selectedToppings.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-[#E6D3BF] bg-[#FFFBF7] px-3 py-2 text-[11px] text-stone-500">
                    Chưa chọn topping nào. Chuyển sang bước 4 để thêm topping lên
                    bánh!
                  </p>
                ) : (
                  <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
                    {selectedToppings.map((t) => (
                      <div
                        key={t.id}
                        className="flex items-center justify-between gap-1 rounded-lg bg-[#FFF8F0] px-2.5 py-1.5"
                      >
                        <span className="truncate font-semibold text-[#241B18]">
                          {parseIngredientLabel(t.name).vi}
                        </span>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <span className="font-bold text-[#D9362B]">
                            +{formatVnd(t.price)}
                          </span>
                          <button
                            type="button"
                            onClick={() => toggleTopping(t.id)}
                            className="text-stone-400 hover:text-red-600"
                            title="Bỏ topping này"
                          >
                            <X className="size-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="mt-5 space-y-3 border-t border-[#EADBC8] pt-4">
            {/* Quantity */}
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-stone-600">Số lượng</span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  className="size-7 rounded-lg border-[#DFCBB2]"
                  disabled={quantity <= 1}
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                >
                  <Minus className="size-3.5" />
                </Button>
                <span className="w-6 text-center text-sm font-extrabold">
                  {quantity}
                </span>
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  className="size-7 rounded-lg border-[#DFCBB2]"
                  onClick={() => setQuantity((q) => q + 1)}
                >
                  <Plus className="size-3.5" />
                </Button>
              </div>
            </div>

            {/* Total */}
            <div className="flex items-baseline justify-between rounded-xl bg-[#FFF4E5] px-3.5 py-2.5">
              <span className="text-xs font-bold uppercase text-[#7A3520]">
                Tổng cộng
              </span>
              <span
                data-testid="builder-total-price"
                className="text-xl font-black text-[#D9362B]"
              >
                {formatVnd(totalPrice)}
              </span>
            </div>

            {isOpsUser ? (
              <Button
                type="button"
                variant="outline"
                className="w-full border-[#D9362B] font-bold text-[#D9362B] hover:bg-[#FFF4E5]"
                onClick={() => navigate({ to: "/admin" })}
              >
                Chế độ xem trước (Mở trang Quản trị)
              </Button>
            ) : (
              <Button
                type="button"
                size="lg"
                disabled={savePizzaMutation.isPending}
                onClick={handleSubmitCart}
                className="w-full gap-2 rounded-xl bg-[#D9362B] py-5 text-sm font-extrabold text-white shadow-md hover:bg-[#B4271D]"
              >
                <ShoppingBag className="size-4" />
                {savePizzaMutation.isPending
                  ? "Đang lưu..."
                  : editItemId
                    ? "Cập nhật giỏ hàng"
                    : "Thêm vào giỏ hàng"}
              </Button>
            )}
          </div>
        </aside>
      </div>
    </div>
  )
}
