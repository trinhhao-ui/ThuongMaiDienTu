import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { AxiosError } from "axios"
import {
  Check,
  Flame,
  Loader2,
  Minus,
  Plus,
  RotateCcw,
  RotateCw,
  Upload,
  X,
} from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"

import { CartsService } from "@/client"
import { QueryErrorState } from "@/components/Common/QueryState"
import {
  type BakePhase,
  IngredientThumb,
  LivePizzaCanvas,
} from "@/components/PizzaBuilder/LivePizzaCanvas"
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
import useAuth, { isLoggedIn } from "@/hooks/useAuth"
import { formatVnd } from "@/lib/format"
import {
  addCustomPizzaToCart,
  createIngredient,
  CUSTOM_PIZZA_BASE_PRICE,
  type CustomPizzaConfig,
  type CustomPizzaIngredientSnapshot,
  fetchIngredients,
  type IngredientCategory,
  type IngredientItem,
  PIZZA_SIZE_OPTIONS,
  type PizzaSize,
  updateCustomPizzaInCart,
  uploadIngredientImage,
} from "@/lib/pizzaBuilderApi"

type BuilderStep = 1 | 2 | 3 | 4
type DeliveryMode = "PICKUP" | "DELIVERY"

/** Parse "English (Tiếng Việt)" into clear Vietnamese primary name + optional English subtitle */
function parseIngredientLabel(rawName: string): { vi: string; en: string | null } {
  const m = rawName.match(/^(.+?)\s*\((.+?)\)\s*$/)
  if (m) {
    return { vi: m[2].trim(), en: m[1].trim() }
  }
  return { vi: rawName.trim(), en: null }
}

/** Auto-generate a natural Vietnamese dish name based on the user's current selections */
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
    return `Pizza Thập Cẩm (${top2} + ${toppings.length - 2} vị)`
  }
  if (toppings.length > 0) {
    const names = toppings.map((t) => parseIngredientLabel(t.name).vi)
    return `Pizza ${names.join(" & ")}`
  }
  const parts: string[] = []
  if (cheese) parts.push(parseIngredientLabel(cheese.name).vi)
  if (sauce) parts.push(parseIngredientLabel(sauce.name).vi)
  if (parts.length > 0) {
    return `Pizza ${parts.join(" · ")}`
  }
  if (crust) {
    return `Pizza ${parseIngredientLabel(crust.name).vi}`
  }
  return "UnoPizza Tự Tạo"
}

export const Route = createFileRoute("/_layout/builder")({
  component: PizzaBuilderPage,
  validateSearch: (search: Record<string, unknown>) => ({
    editItemId:
      typeof search.editItemId === "string" ? search.editItemId : undefined,
  }),
  head: () => ({
    meta: [{ title: "Tự tạo Pizza (Live Builder) - UnoPizza" }],
  }),
})

const STEP_META: Record<
  BuilderStep,
  { short: string; title: string; subtitle: string }
> = {
  1: {
    short: "Đế bánh",
    title: "Chọn đế bánh.",
    subtitle: "Cán tay thủ công mỗi sáng — chọn độ giòn bạn thích.",
  },
  2: {
    short: "Sốt",
    title: "Phết lớp sốt.",
    subtitle: "Chọn 1 loại sốt nền. Nhấn lại để bỏ chọn.",
  },
  3: {
    short: "Phô mai",
    title: "Rắc phô mai.",
    subtitle: "Phô mai tươi phủ lên sốt — lò 450°C sẽ làm tan chảy.",
  },
  4: {
    short: "Topping",
    title: "Thêm topping.",
    subtitle: "Nhấn để thả nguyên liệu rơi trực tiếp lên mặt bánh!",
  },
}

/** Smooth rolling number animation just like the reference video total */
function useAnimatedNumber(target: number, durationMs = 260) {
  const [display, setDisplay] = useState(target)
  const prevRef = useRef(target)

  useEffect(() => {
    const startVal = prevRef.current
    if (startVal === target) return
    const startTime = performance.now()
    let raf = 0

    const tick = (now: number) => {
      const progress = Math.min(1, (now - startTime) / durationMs)
      const eased = 1 - (1 - progress) ** 3
      const next = Math.round(startVal + (target - startVal) * eased)
      setDisplay(next)
      if (progress < 1) {
        raf = requestAnimationFrame(tick)
      } else {
        prevRef.current = target
      }
    }

    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target, durationMs])

  return display
}

function PizzaBuilderPage() {
  const { editItemId } = Route.useSearch()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const loggedIn = isLoggedIn()
  const { user: currentUser } = useAuth()
  const canManageIngredients = Boolean(
    loggedIn &&
      (currentUser?.is_superuser ||
        currentUser?.role === "ADMIN" ||
        currentUser?.role === "MERCHANT"),
  )

  // Quick Add Ingredient Modal state (Admin & Staff directly inside /builder!)
  const [addOpen, setAddOpen] = useState(false)
  const [newCat, setNewCat] = useState<IngredientCategory>("CRUST")
  const [newName, setNewName] = useState("")
  const [newPrice, setNewPrice] = useState("15000")
  const [newImageUrl, setNewImageUrl] = useState("")
  const [newLayerUrl, setNewLayerUrl] = useState("")
  const addFileRef = useRef<HTMLInputElement | null>(null)

  const openQuickAdd = (cat: IngredientCategory) => {
    setNewCat(cat)
    setNewName("")
    setNewPrice(cat === "CRUST" ? "20000" : cat === "SAUCE" ? "15000" : "25000")
    setNewImageUrl("")
    setNewLayerUrl("")
    if (addFileRef.current) addFileRef.current.value = ""
    setAddOpen(true)
  }

  const quickUploadMutation = useMutation({
    mutationFn: (file: File) => uploadIngredientImage(file, newCat, true),
    onSuccess: (res) => {
      setNewImageUrl(res.image_url)
      setNewLayerUrl(res.layer_image_url)
      toast.success("Đã tải ảnh & tách nền PNG trong suốt thành công!")
    },
    onError: (err) => {
      const detail =
        err instanceof AxiosError
          ? (err.response?.data as { detail?: string })?.detail
          : undefined
      toast.error(detail || "Tải ảnh thất bại (chỉ nhận JPG/PNG/WebP ≤ 5MB)")
    },
  })

  const quickCreateIngMutation = useMutation({
    mutationFn: () => {
      const slug =
        newName
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/[^a-z0-9]+/g, "_")
          .replace(/^_|_$/g, "")
          .slice(0, 48) || "custom_item"
      return createIngredient({
        name: newName.trim(),
        category: newCat,
        price: Math.max(0, Number(newPrice) || 0),
        visual_key: slug,
        color_hex: "#C84B2E",
        image_url: newImageUrl || null,
        layer_image_url: newLayerUrl || null,
        is_available: true,
        sort_order: 100,
      })
    },
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["ingredients"] })
      queryClient.invalidateQueries({ queryKey: ["admin-ingredients"] })
      setAddOpen(false)
      toast.success(`Đã thêm "${created.name}" thành công!`)
      if (created.category === "CRUST") setCrustId(created.id)
      else if (created.category === "SAUCE") setSauceId(created.id)
      else if (created.category === "CHEESE") setCheeseId(created.id)
      else setToppingIds((prev) => [...prev, created.id])
    },
    onError: () => toast.error("Không thể thêm nguyên liệu mới"),
  })

  const [step, setStep] = useState<BuilderStep>(1)
  const [pizzaName, setPizzaName] = useState("Pizza Đế mỏng giòn")
  const [isCustomName, setIsCustomName] = useState(false)
  const [size, setSize] = useState<PizzaSize>("M")
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>("PICKUP")
  const [quantity, setQuantity] = useState(1)
  const [crustId, setCrustId] = useState<string | null>(null)
  const [sauceId, setSauceId] = useState<string | null>(null)
  const [cheeseId, setCheeseId] = useState<string | null>(null)
  const [toppingIds, setToppingIds] = useState<string[]>([])
  const [rotationDeg, setRotationDeg] = useState(0)
  const [bakePhase, setBakePhase] = useState<BakePhase>("idle")
  const [bakeCountdown, setBakeCountdown] = useState("01:02")
  const [isBakedPreview, setIsBakedPreview] = useState(false)
  const [initialized, setInitialized] = useState(false)

  const ingredientsQuery = useQuery({
    queryKey: ["ingredients"],
    queryFn: () => fetchIngredients(false),
  })

  const instantCartQuery = useQuery({
    queryKey: ["cart", "INSTANT"],
    queryFn: async () =>
      (await CartsService.getMyCart({ path: { cart_type: "INSTANT" } })).data,
    enabled: Boolean(editItemId) && loggedIn,
  })

  const ingredients = ingredientsQuery.data?.data ?? []

  const byCategory = useMemo(() => {
    const map: Record<string, IngredientItem[]> = {
      CRUST: [],
      SAUCE: [],
      CHEESE: [],
      MEAT: [],
      VEGGIE: [],
    }
    for (const ing of ingredients) {
      if (map[ing.category]) {
        map[ing.category].push(ing)
      }
    }
    return map
  }, [ingredients])

  const ingById = useMemo(
    () => new Map(ingredients.map((i) => [i.id, i])),
    [ingredients],
  )

  useEffect(() => {
    if (ingredients.length === 0) return

    if (editItemId && instantCartQuery.data) {
      const target = instantCartQuery.data.items?.find(
        (it) => it.id === editItemId,
      )
      const cfg = (target as { custom_config?: CustomPizzaConfig } | undefined)
        ?.custom_config
      if (cfg && cfg.is_custom_builder) {
        setPizzaName(cfg.pizza_name || "UnoPizza Tự Tạo")
        setIsCustomName(true)
        setSize(cfg.size || "M")
        setQuantity(target?.quantity ?? 1)
        const cIng = cfg.ingredients.find((i) => i.category === "CRUST")
        const sIng = cfg.ingredients.find((i) => i.category === "SAUCE")
        const chIng = cfg.ingredients.find((i) => i.category === "CHEESE")
        const tIngs = cfg.ingredients.filter(
          (i) => i.category === "MEAT" || i.category === "VEGGIE",
        )
        setCrustId(cIng?.id ?? byCategory.CRUST[0]?.id ?? null)
        setSauceId(sIng?.id ?? null)
        setCheeseId(chIng?.id ?? null)
        setToppingIds(tIngs.map((t) => t.id))
        setInitialized(true)
        return
      }
    }

    if (!initialized && !editItemId) {
      const defaultCrust =
        byCategory.CRUST.find((c) => c.visual_key === "thin_crust") ??
        byCategory.CRUST[0]
      setCrustId(defaultCrust?.id ?? null)
      setSauceId(null)
      setCheeseId(null)
      setInitialized(true)
    }
  }, [ingredients, editItemId, instantCartQuery.data, initialized, byCategory])

  const selectedCrust = crustId ? ingById.get(crustId) ?? null : null
  const selectedSauce = sauceId ? ingById.get(sauceId) ?? null : null
  const selectedCheese = cheeseId ? ingById.get(cheeseId) ?? null : null
  const selectedToppings = useMemo(
    () =>
      toppingIds
        .map((id) => ingById.get(id))
        .filter((x): x is IngredientItem => Boolean(x)),
    [toppingIds, ingById],
  )

  // Auto-update dish name to match the selected ingredients (unless user manually edited it)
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

  const toppingSnapshots: CustomPizzaIngredientSnapshot[] = useMemo(
    () =>
      selectedToppings.map((t) => ({
        id: t.id,
        name: t.name,
        category: t.category,
        price: t.price,
        visual_key: t.visual_key,
        color_hex: t.color_hex,
        image_url: t.image_url,
        layer_image_url: t.layer_image_url,
      })),
    [selectedToppings],
  )

  const sizeInfo =
    PIZZA_SIZE_OPTIONS.find((s) => s.size === size) ?? PIZZA_SIZE_OPTIONS[1]

  const deliveryFeePreview = deliveryMode === "DELIVERY" ? 18_000 : 0

  const unitPrice = useMemo(() => {
    const ingSum =
      (selectedCrust?.price ?? 0) +
      (selectedSauce?.price ?? 0) +
      (selectedCheese?.price ?? 0) +
      selectedToppings.reduce((acc, t) => acc + t.price, 0)
    return CUSTOM_PIZZA_BASE_PRICE + sizeInfo.price + ingSum
  }, [selectedCrust, selectedSauce, selectedCheese, selectedToppings, sizeInfo])

  const totalPrice = unitPrice * quantity + deliveryFeePreview
  const animatedTotal = useAnimatedNumber(totalPrice)

  const toggleTopping = (id: string) => {
    setToppingIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )
  }

  const handleReset = () => {
    const defaultCrust =
      byCategory.CRUST.find((c) => c.visual_key === "thin_crust") ??
      byCategory.CRUST[0]
    setPizzaName("Pizza Đế mỏng giòn")
    setIsCustomName(false)
    setSize("M")
    setQuantity(1)
    setCrustId(defaultCrust?.id ?? null)
    setSauceId(null)
    setCheeseId(null)
    setToppingIds([])
    setRotationDeg(0)
    setIsBakedPreview(false)
    setBakePhase("idle")
    setStep(1)
    toast.info("Đã đặt lại về đế bánh nguyên bản")
  }

  const savePizzaMutation = useMutation({
    mutationFn: async () => {
      const allIds = [
        ...(crustId ? [crustId] : []),
        ...(sauceId ? [sauceId] : []),
        ...(cheeseId ? [cheeseId] : []),
        ...toppingIds,
      ]
      if (editItemId) {
        return updateCustomPizzaInCart(editItemId, {
          pizza_name: pizzaName.trim() || "UnoPizza #101",
          size,
          ingredient_ids: allIds,
          quantity,
        })
      }
      return addCustomPizzaToCart({
        pizza_name: pizzaName.trim() || "UnoPizza #101",
        size,
        ingredient_ids: allIds,
        quantity,
        replace_cart: true,
      })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cart"] })
      setBakePhase("boxing")
      setIsBakedPreview(true)
      window.setTimeout(() => {
        setBakePhase("idle")
        toast.success(
          editItemId
            ? `${pizzaName} đã được lưu & nướng lại!`
            : `${pizzaName} đã đóng hộp và thêm vào giỏ hàng!`,
        )
        window.dispatchEvent(new CustomEvent("unopizza:open-cart"))
        if (editItemId) {
          navigate({ to: "/builder", search: { editItemId: undefined } })
        }
      }, 950)
    },
    onError: (err) => {
      setBakePhase("idle")
      const detail =
        err instanceof AxiosError
          ? (err.response?.data as { detail?: string })?.detail
          : undefined
      toast.error(detail || "Không thể thêm pizza vào giỏ hàng")
    },
  })

  const handleBakeAndAdd = () => {
    if (!loggedIn) {
      toast.info("Vui lòng đăng nhập để nướng & thêm pizza vào giỏ hàng")
      navigate({ to: "/login" })
      return
    }
    if (!crustId) {
      toast.warning("Vui lòng chọn loại đế bánh trước khi nướng")
      setStep(1)
      return
    }
    // 2-stage video animation: Baking (countdown) -> Boxing (3D box lid close) -> Cart
    setBakePhase("baking")
    setIsBakedPreview(false)
    setBakeCountdown("01:02")
    window.setTimeout(() => setBakeCountdown("00:34"), 350)
    window.setTimeout(() => setBakeCountdown("00:11"), 700)
    window.setTimeout(() => {
      setBakeCountdown("00:00")
      savePizzaMutation.mutate()
    }, 1050)
  }

  if (ingredientsQuery.isError) {
    return (
      <QueryErrorState
        title="Không tải được danh sách nguyên liệu Pizza Builder"
        onRetry={() => ingredientsQuery.refetch()}
      />
    )
  }

  const stepCounts: Record<BuilderStep, number> = {
    1: crustId ? 1 : 0,
    2: sauceId ? 1 : 0,
    3: cheeseId ? 1 : 0,
    4: toppingIds.length,
  }

  const boxSummaryLines = [
    selectedSauce ? parseIngredientLabel(selectedSauce.name).vi : null,
    selectedCheese ? parseIngredientLabel(selectedCheese.name).vi : null,
    ...selectedToppings.map((t) => parseIngredientLabel(t.name).vi),
  ].filter((x): x is string => Boolean(x))

  const renderIngredientCard = (
    ing: IngredientItem,
    selected: boolean,
    onClick: () => void,
  ) => {
    const label = parseIngredientLabel(ing.name)
    return (
      <button
        key={ing.id}
        type="button"
        onClick={onClick}
        className={`group relative flex flex-col items-center gap-1 rounded-xl border p-2.5 text-center transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md active:scale-95 ${
          selected
            ? "border-[#C84B2E] bg-[#FFF4F0] ring-2 ring-[#C84B2E]/25"
            : "border-[#EAE0D2] bg-white hover:border-[#D9A77A]"
        }`}
      >
        {selected && (
          <span className="absolute top-1.5 right-1.5 flex size-4 items-center justify-center rounded-full bg-[#C84B2E] text-white shadow-xs animate-in zoom-in-50 duration-150">
            <Check className="size-2.5 stroke-[3]" />
          </span>
        )}
        <IngredientThumb
          visualKey={ing.visual_key}
          colorHex={ing.color_hex}
          imageUrl={ing.image_url}
          name={label.vi}
        />
        <span className="mt-0.5 line-clamp-2 text-[11px] font-bold leading-tight text-[#2F1E16]">
          {label.vi}
        </span>
        {label.en && (
          <span className="line-clamp-1 text-[9px] leading-tight text-[#9A7F6A]">
            {label.en}
          </span>
        )}
        <span className="text-[10px] font-semibold text-[#C84B2E]">
          {ing.price > 0 ? `+${formatVnd(ing.price)}` : "Miễn phí"}
        </span>
      </button>
    )
  }

  return (
    <div className="mx-auto flex w-full max-w-[1360px] flex-col gap-5">
      {/* 3-COLUMN WORKSPACE MATCHED TO unopizza.mp4 */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[275px_minmax(0,1fr)_375px] xl:grid-cols-[290px_minmax(0,1fr)_405px]">
        {/* ================= LEFT COLUMN: YOUR CREATION (RECEIPT TICKET) ================= */}
        <aside className="rounded-2xl border border-[#E6D9C6] bg-[#FFFDF9] p-5 shadow-[0_8px_30px_rgba(47,30,22,0.06)] lg:sticky lg:top-20">
          <div className="border-b border-dashed border-[#E0D1BC] pb-3">
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#9A5B36]">
              UNOPIZZA · {editItemId ? "CHỈNH SỬA" : "ĐƠN HÀNG #101"}
            </p>
            <h1 className="mt-0.5 font-serif text-2xl font-bold text-[#2F1E16]">
              {editItemId ? "Đang chỉnh sửa" : "Chiếc bánh của bạn"}
            </h1>
          </div>

          {/* Pizza Name + Size S/M/L */}
          <div className="mt-3.5 space-y-3">
            <Input
              aria-label="Tên chiếc pizza"
              value={pizzaName}
              onChange={(e) => {
                const v = e.target.value
                setPizzaName(v)
                setIsCustomName(v.trim().length > 0)
              }}
              maxLength={80}
              className="h-8 border-[#E6D9C6] bg-white text-xs font-semibold text-[#2F1E16]"
            />
            <div className="grid grid-cols-3 gap-1.5">
              {PIZZA_SIZE_OPTIONS.map((opt) => (
                <button
                  key={opt.size}
                  type="button"
                  onClick={() => setSize(opt.size)}
                  className={`rounded-lg border px-2 py-1.5 text-center transition ${
                    size === opt.size
                      ? "border-[#C84B2E] bg-[#C84B2E] text-white shadow-xs"
                      : "border-[#E6D9C6] bg-white text-[#3B261D] hover:border-[#C84B2E]/50"
                  }`}
                >
                  <div className="text-[11px] font-bold">{opt.label}</div>
                  <div
                    className={`text-[9px] ${
                      size === opt.size ? "text-orange-100" : "text-[#8C6D56]"
                    }`}
                  >
                    {opt.diameter}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Receipt Line Items */}
          <div className="mt-4 space-y-2.5 border-y border-dashed border-[#E0D1BC] py-3.5 text-xs">
            <div>
              <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#9A7F6A]">
                ĐẾ BÁNH &amp; CỠ BÁNH
              </p>
              <div className="mt-0.5 flex items-center justify-between text-[#2F1E16]">
                <span className="font-medium">
                  {selectedCrust
                    ? parseIngredientLabel(selectedCrust.name).vi
                    : "Chưa chọn"}{" "}
                  ({size})
                </span>
                <span className="font-semibold">
                  {formatVnd(
                    CUSTOM_PIZZA_BASE_PRICE +
                      sizeInfo.price +
                      (selectedCrust?.price ?? 0),
                  )}
                </span>
              </div>
            </div>

            {selectedSauce && (
              <div>
                <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#9A7F6A]">
                  SỐT NỀN
                </p>
                <div className="mt-0.5 flex items-center justify-between text-[#2F1E16]">
                  <span className="font-medium">
                    {parseIngredientLabel(selectedSauce.name).vi}
                  </span>
                  <span className="font-semibold">
                    {selectedSauce.price > 0
                      ? `+${formatVnd(selectedSauce.price)}`
                      : "0đ"}
                  </span>
                </div>
              </div>
            )}

            {selectedCheese && (
              <div>
                <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#9A7F6A]">
                  PHÔ MAI
                </p>
                <div className="mt-0.5 flex items-center justify-between text-[#2F1E16]">
                  <span className="font-medium">
                    {parseIngredientLabel(selectedCheese.name).vi}
                  </span>
                  <span className="font-semibold">
                    {selectedCheese.price > 0
                      ? `+${formatVnd(selectedCheese.price)}`
                      : "0đ"}
                  </span>
                </div>
              </div>
            )}

            <div>
              <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-[#9A7F6A]">
                TOPPING ĐÃ CHỌN ({selectedToppings.length})
              </p>
              {selectedToppings.length === 0 ? (
                <p className="mt-1 italic text-[#A08A78]">
                  Chọn topping ở cột phải để thả lên bánh
                </p>
              ) : (
                <ul className="mt-1 max-h-36 space-y-1 overflow-y-auto pr-1">
                  {selectedToppings.map((t) => (
                    <li
                      key={t.id}
                      className="flex items-center justify-between gap-2 text-[#2F1E16]"
                    >
                      <span className="truncate font-medium">
                        {parseIngredientLabel(t.name).vi}
                      </span>
                      <div className="flex shrink-0 items-center gap-1">
                        <span className="font-semibold text-[#C84B2E]">
                          +{formatVnd(t.price)}
                        </span>
                        <button
                          type="button"
                          aria-label={`Bỏ ${t.name}`}
                          onClick={() => toggleTopping(t.id)}
                          className="rounded-full p-0.5 text-[#8C7362] hover:bg-[#F3E6D5] hover:text-[#C84B2E]"
                        >
                          <X className="size-3" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* Pickup / Delivery toggle (matched to video 00:33-00:34) */}
          <div className="mt-3.5 grid grid-cols-2 gap-1 rounded-xl bg-[#F3EAD9] p-1 text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setDeliveryMode("PICKUP")}
              className={`rounded-lg py-1.5 transition ${
                deliveryMode === "PICKUP"
                  ? "bg-white text-[#2F1E16] shadow-xs"
                  : "text-[#7A5C48] hover:text-[#2F1E16]"
              }`}
            >
              Nhận tại quán
            </button>
            <button
              type="button"
              onClick={() => setDeliveryMode("DELIVERY")}
              className={`rounded-lg py-1.5 transition ${
                deliveryMode === "DELIVERY"
                  ? "bg-white text-[#2F1E16] shadow-xs"
                  : "text-[#7A5C48] hover:text-[#2F1E16]"
              }`}
            >
              Giao hàng +18k
            </button>
          </div>

          {/* Quantity + Rolling Total */}
          <div className="mt-3 flex items-center justify-between">
            <span className="text-[11px] font-semibold text-[#7A5C48]">
              Số lượng
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="icon"
                variant="outline"
                className="size-6 border-[#DFCBB2]"
                disabled={quantity <= 1}
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              >
                <Minus className="size-3" />
              </Button>
              <span className="w-5 text-center text-xs font-bold text-[#2F1E16]">
                {quantity}
              </span>
              <Button
                type="button"
                size="icon"
                variant="outline"
                className="size-6 border-[#DFCBB2]"
                onClick={() => setQuantity((q) => q + 1)}
              >
                <Plus className="size-3" />
              </Button>
            </div>
          </div>

          <div className="mt-3.5 flex items-baseline justify-between">
            <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#8C6D56]">
              TỔNG CỘNG
            </span>
            <span
              data-testid="builder-total-price"
              className="font-serif text-2xl font-extrabold text-[#2F1E16]"
            >
              {formatVnd(animatedTotal)}
            </span>
          </div>

          {canManageIngredients ? (
            <div className="mt-4 space-y-2.5 rounded-xl border border-[#C84B2E]/25 bg-[#FFF5F0] p-3 text-xs text-[#5C3D2E]">
              <p className="font-bold text-[#C84B2E]">
                Chế độ Xem trước &amp; Quản lý (
                {currentUser?.is_superuser || currentUser?.role === "ADMIN"
                  ? "Admin"
                  : "Nhân viên"}
                )
              </p>
              <p className="leading-relaxed text-[#7A5C48]">
                Tài khoản nội bộ không đặt hàng hay thêm vào giỏ. Hãy bấm các ô{" "}
                <strong>+ Thêm</strong> ở cột bên phải để thêm Đế bánh, Sốt,
                Phô mai hoặc Topping mới.
              </p>
              <Button
                type="button"
                size="sm"
                className="w-full rounded-xl bg-[#C84B2E] font-bold text-white hover:bg-[#AE3C21]"
                onClick={() =>
                  navigate({
                    to:
                      currentUser?.is_superuser || currentUser?.role === "ADMIN"
                        ? "/admin"
                        : "/merchant",
                  })
                }
              >
                Mở trang Quản lý Hình ảnh &amp; Giá →
              </Button>
            </div>
          ) : (
            <>
              <Button
                type="button"
                size="lg"
                disabled={bakePhase !== "idle" || savePizzaMutation.isPending}
                onClick={handleBakeAndAdd}
                className="mt-4 w-full gap-2 rounded-xl bg-[#C84B2E] py-5 text-sm font-bold text-white shadow-md transition hover:bg-[#AA3920]"
              >
                <Flame className="size-4" />
                {bakePhase === "baking"
                  ? "Baking..."
                  : bakePhase === "boxing"
                    ? "Boxing..."
                    : editItemId
                      ? "Lưu & Nướng lại →"
                      : "Vào lò nướng →"}
              </Button>
              <p className="mt-2 text-center text-[10px] text-[#9A7F6A]">
                Giảm ngay 30% khi áp mã{" "}
                <strong className="text-[#C84B2E]">UNOPIZZA30</strong> lúc thanh
                toán
              </p>
            </>
          )}
        </aside>

        {/* ================= CENTER COLUMN: MADE BY YOU (LIVE PIZZA BOX) ================= */}
        <section className="flex flex-col items-center justify-center py-2 text-center">
          <h2 className="font-serif text-3xl font-bold tracking-tight text-[#2F1E16]">
            {pizzaName}
          </h2>
          <p className="mt-1 text-[11px] font-bold uppercase tracking-[0.18em] text-[#8C6D56]">
            {selectedCrust
              ? parseIngredientLabel(selectedCrust.name).vi
              : "Đế truyền thống"}{" "}
            · {sizeInfo.diameter}
          </p>

          <div className="my-5 w-full">
            <LivePizzaCanvas
              size={size}
              crustKey={selectedCrust?.visual_key ?? "original_crust"}
              crustLayerUrl={selectedCrust?.layer_image_url ?? null}
              sauceKey={selectedSauce?.visual_key ?? null}
              sauceLayerUrl={selectedSauce?.layer_image_url ?? null}
              cheeseKey={selectedCheese?.visual_key ?? null}
              cheeseLayerUrl={selectedCheese?.layer_image_url ?? null}
              toppings={toppingSnapshots}
              pizzaName={pizzaName}
              crustLabel={
                selectedCrust
                  ? parseIngredientLabel(selectedCrust.name).vi
                  : "Đế truyền thống"
              }
              summaryLines={boxSummaryLines}
              rotationDeg={rotationDeg}
              bakePhase={bakePhase}
              bakeCountdown={bakeCountdown}
              isBaked={isBakedPreview}
            />
          </div>

          {/* Rotate / Preview / Reset controls below pizza box (matched to 00:28-00:32) */}
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-[#7A5C48]">
            <Button
              type="button"
              size="icon"
              variant="outline"
              aria-label="Xoay pizza sang trái"
              className="size-8 rounded-full border-[#DFCBB2] bg-white text-[#5C3D2E] hover:bg-[#FAF1E4]"
              onClick={() => setRotationDeg((d) => d - 35)}
            >
              <RotateCcw className="size-3.5" />
            </Button>
            <Button
              type="button"
              size="icon"
              variant="outline"
              aria-label="Xoay pizza sang phải"
              className="size-8 rounded-full border-[#DFCBB2] bg-white text-[#5C3D2E] hover:bg-[#FAF1E4]"
              onClick={() => setRotationDeg((d) => d + 35)}
            >
              <RotateCw className="size-3.5" />
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 rounded-full border-[#DFCBB2] bg-white px-3 text-xs text-[#5C3D2E] hover:bg-[#FAF1E4]"
              onClick={() => setIsBakedPreview((v) => !v)}
            >
              <Flame className="mr-1 size-3.5 text-[#C84B2E]" />
              {isBakedPreview ? "Xem bột tươi" : "Xem sau khi nướng"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-8 rounded-full px-3 text-xs text-[#8C6D56]"
              onClick={handleReset}
            >
              Đặt lại
            </Button>
          </div>
          <p className="mt-2 text-[11px] text-[#9A7F6A]">
            Nhấn nguyên liệu bên phải để thả rơi trực tiếp lên bánh · Xoay để
            ngắm mọi góc độ
          </p>
        </section>

        {/* ================= RIGHT COLUMN: CHOOSE INGREDIENTS ================= */}
        <section className="rounded-2xl border border-[#E6D9C6] bg-[#FFFDF9] p-5 shadow-[0_8px_30px_rgba(47,30,22,0.06)]">
          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#9A5B36]">
            CHỌN NGUYÊN LIỆU TƯƠI
          </p>
          <h3 className="mt-0.5 font-serif text-2xl font-bold text-[#2F1E16]">
            {STEP_META[step].title}
          </h3>
          <p className="mt-0.5 text-xs text-[#7A5C48]">
            {STEP_META[step].subtitle}
          </p>

          {/* 4 Pill Tabs with Count Badges (matched to video 00:08–00:25) */}
          <div className="mt-4 flex flex-wrap gap-1.5 border-b border-[#EFE3D3] pb-3.5">
            {([1, 2, 3, 4] as BuilderStep[]).map((s) => {
              const active = step === s
              const cnt = stepCounts[s]
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStep(s)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                    active
                      ? "bg-[#C84B2E] text-white shadow-xs"
                      : "bg-[#F3EAD9] text-[#5C3D2E] hover:bg-[#EAE0CE]"
                  }`}
                >
                  <span>{STEP_META[s].short}</span>
                  {cnt > 0 && (
                    <span
                      className={`flex size-4 items-center justify-center rounded-full text-[10px] font-bold ${
                        active
                          ? "bg-white text-[#C84B2E]"
                          : "bg-[#C84B2E]/15 text-[#C84B2E]"
                      }`}
                    >
                      {cnt}
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          {/* 3-Column Real Photo Ingredient Grid */}
          <div className="mt-4">
            {ingredientsQuery.isLoading ? (
              <div className="grid grid-cols-3 gap-2.5">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-28 animate-pulse rounded-xl bg-[#F2E8DC]"
                  />
                ))}
              </div>
            ) : step === 1 ? (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {byCategory.CRUST.map((ing) =>
                  renderIngredientCard(ing, crustId === ing.id, () =>
                    setCrustId(ing.id),
                  ),
                )}
                {canManageIngredients && (
                  <button
                    type="button"
                    onClick={() => openQuickAdd("CRUST")}
                    className="flex flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-[#C84B2E]/50 bg-[#FFF8F5] p-3 text-center text-[#C84B2E] transition hover:border-[#C84B2E] hover:bg-[#FFF0EA]"
                  >
                    <Plus className="size-6" />
                    <span className="text-[11px] font-bold">Thêm đế bánh</span>
                  </button>
                )}
              </div>
            ) : step === 2 ? (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {byCategory.SAUCE.map((ing) =>
                  renderIngredientCard(ing, sauceId === ing.id, () =>
                    setSauceId((prev) => (prev === ing.id ? null : ing.id)),
                  ),
                )}
                {canManageIngredients && (
                  <button
                    type="button"
                    onClick={() => openQuickAdd("SAUCE")}
                    className="flex flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-[#C84B2E]/50 bg-[#FFF8F5] p-3 text-center text-[#C84B2E] transition hover:border-[#C84B2E] hover:bg-[#FFF0EA]"
                  >
                    <Plus className="size-6" />
                    <span className="text-[11px] font-bold">Thêm sốt mới</span>
                  </button>
                )}
              </div>
            ) : step === 3 ? (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {byCategory.CHEESE.map((ing) =>
                  renderIngredientCard(ing, cheeseId === ing.id, () =>
                    setCheeseId((prev) => (prev === ing.id ? null : ing.id)),
                  ),
                )}
                {canManageIngredients && (
                  <button
                    type="button"
                    onClick={() => openQuickAdd("CHEESE")}
                    className="flex flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-[#C84B2E]/50 bg-[#FFF8F5] p-3 text-center text-[#C84B2E] transition hover:border-[#C84B2E] hover:bg-[#FFF0EA]"
                  >
                    <Plus className="size-6" />
                    <span className="text-[11px] font-bold">Thêm phô mai</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="max-h-[430px] space-y-4 overflow-y-auto pr-1">
                <div>
                  <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.16em] text-[#C84B2E]">
                    Thịt &amp; Hải sản ({byCategory.MEAT.length})
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {byCategory.MEAT.map((ing) =>
                      renderIngredientCard(
                        ing,
                        toppingIds.includes(ing.id),
                        () => toggleTopping(ing.id),
                      ),
                    )}
                    {canManageIngredients && (
                      <button
                        type="button"
                        onClick={() => openQuickAdd("MEAT")}
                        className="flex flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-[#C84B2E]/50 bg-[#FFF8F5] p-2.5 text-center text-[#C84B2E] transition hover:border-[#C84B2E]"
                      >
                        <Plus className="size-5" />
                        <span className="text-[10px] font-bold">Thêm thịt</span>
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.16em] text-[#2E7D32]">
                    Rau củ &amp; Thảo mộc ({byCategory.VEGGIE.length})
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {byCategory.VEGGIE.map((ing) =>
                      renderIngredientCard(
                        ing,
                        toppingIds.includes(ing.id),
                        () => toggleTopping(ing.id),
                      ),
                    )}
                    {canManageIngredients && (
                      <button
                        type="button"
                        onClick={() => openQuickAdd("VEGGIE")}
                        className="flex flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-emerald-600/50 bg-emerald-50/40 p-2.5 text-center text-emerald-700 transition hover:border-emerald-600"
                      >
                        <Plus className="size-5" />
                        <span className="text-[10px] font-bold">Thêm rau củ</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Inline Quick Add Ingredient Dialog (Admin & Staff ONLY) */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              Thêm{" "}
              {newCat === "CRUST"
                ? "Đế bánh"
                : newCat === "SAUCE"
                  ? "Nước sốt"
                  : newCat === "CHEESE"
                    ? "Phô mai"
                    : newCat === "MEAT"
                      ? "Topping Thịt"
                      : "Topping Rau củ"}{" "}
              mới
            </DialogTitle>
            <DialogDescription>
              Dành riêng cho Admin &amp; Nhân viên. Nguyên liệu mới sẽ xuất hiện
              ngay trên Pizza Builder.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (!newName.trim()) {
                toast.warning("Vui lòng nhập tên nguyên liệu")
                return
              }
              quickCreateIngMutation.mutate()
            }}
            className="space-y-4"
          >
            <div>
              <Label className="text-xs font-semibold">Tên nguyên liệu *</Label>
              <Input
                placeholder={
                  newCat === "CRUST"
                    ? "vd: Đế than tre giòn"
                    : newCat === "SAUCE"
                      ? "vd: Sốt nấm Truffle"
                      : "vd: Xúc xích phô mai"
                }
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="mt-1"
              />
            </div>

            <div>
              <Label className="text-xs font-semibold">Giá phụ thu (VND)</Label>
              <Input
                type="number"
                min={0}
                step={1000}
                value={newPrice}
                onChange={(e) => setNewPrice(e.target.value)}
                className="mt-1"
              />
            </div>

            <div className="space-y-2 rounded-xl border border-dashed border-[#DFCBB2] bg-[#FAF4EA] p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#3B261D]">
                  Ảnh nguyên liệu (JPG/PNG/WebP ≤ 5MB)
                </span>
                <input
                  ref={addFileRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) quickUploadMutation.mutate(f)
                  }}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={quickUploadMutation.isPending}
                  onClick={() => addFileRef.current?.click()}
                  className="gap-1.5 bg-white text-xs"
                >
                  {quickUploadMutation.isPending ? (
                    <>
                      <Loader2 className="size-3.5 animate-spin" />
                      Đang tải...
                    </>
                  ) : (
                    <>
                      <Upload className="size-3.5" />
                      {newImageUrl ? "Đổi ảnh" : "Tải ảnh lên"}
                    </>
                  )}
                </Button>
              </div>
              {newImageUrl && (
                <div className="flex items-center gap-3 pt-1">
                  <img
                    src={newImageUrl}
                    alt="Xem trước"
                    className="size-12 rounded-full border object-cover"
                  />
                  <span className="text-xs font-medium text-emerald-700">
                    Đã tạo ảnh đại diện &amp; lớp PNG trong suốt!
                  </span>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setAddOpen(false)}
              >
                Hủy
              </Button>
              <Button
                type="submit"
                disabled={
                  quickCreateIngMutation.isPending ||
                  quickUploadMutation.isPending
                }
                className="bg-[#C84B2E] text-white hover:bg-[#AA3920]"
              >
                {quickCreateIngMutation.isPending
                  ? "Đang lưu..."
                  : "Lưu & Hiện ngay"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
