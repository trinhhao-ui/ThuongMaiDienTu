export interface CategoryMeta {
  key: string
  label: string
  shortLabel: string
  isPizza: boolean
}

export const PRODUCT_CATEGORIES: CategoryMeta[] = [
  { key: "PIZZA_SEAFOOD", label: "Pizza Hải Sản", shortLabel: "Hải Sản", isPizza: true },
  { key: "PIZZA_BEEF", label: "Pizza Bò", shortLabel: "Pizza Bò", isPizza: true },
  { key: "PIZZA_SAUSAGE", label: "Pizza Xúc Xích", shortLabel: "Xúc Xích", isPizza: true },
  { key: "PIZZA_CHICKEN", label: "Pizza Gà", shortLabel: "Pizza Gà", isPizza: true },
  { key: "PIZZA_CHEESE", label: "Pizza Phô Mai", shortLabel: "Phô Mai", isPizza: true },
  { key: "PIZZA_VEGGIE", label: "Pizza Rau Củ", shortLabel: "Rau Củ", isPizza: true },
  { key: "PIZZA_SPECIAL", label: "Pizza Đặc Biệt", shortLabel: "Đặc Biệt", isPizza: true },
  { key: "COMBO", label: "Combo Tiết Kiệm", shortLabel: "Combo", isPizza: false },
  { key: "PASTA", label: "Mì Ý", shortLabel: "Mì Ý", isPizza: false },
  { key: "CHICKEN_SIDES", label: "Gà & Món Ăn Kèm", shortLabel: "Gà & Ăn Kèm", isPizza: false },
  { key: "SALAD", label: "Salad", shortLabel: "Salad", isPizza: false },
  { key: "DRINK", label: "Nước Uống", shortLabel: "Nước Uống", isPizza: false },
  { key: "DESSERT", label: "Tráng Miệng", shortLabel: "Tráng Miệng", isPizza: false },
  { key: "DIY_INGREDIENT", label: "Nguyên Liệu DIY", shortLabel: "DIY Tại Nhà", isPizza: false },
]

export const CATEGORY_MAP: Record<string, CategoryMeta> = Object.fromEntries(
  PRODUCT_CATEGORIES.map((c) => [c.key, c]),
)

export function getCategoryLabel(category?: string | null): string {
  if (!category) return "Pizza"
  return CATEGORY_MAP[category]?.label ?? category
}

export function isPizzaCategory(category?: string | null): boolean {
  if (!category) return true
  return CATEGORY_MAP[category]?.isPizza ?? false
}

export interface TrackerStageMeta {
  key: string
  label: string
  shortLabel: string
  description: string
}

export const PIZZA_TRACKER_STAGES: TrackerStageMeta[] = [
  {
    key: "PENDING",
    label: "Chờ xác nhận",
    shortLabel: "Chờ xác nhận",
    description: "Đơn hàng đã gửi tới cửa hàng",
  },
  {
    key: "CONFIRMED",
    label: "Đã xác nhận",
    shortLabel: "Đã xác nhận",
    description: "Cửa hàng đã tiếp nhận đơn hàng",
  },
  {
    key: "PREPPING",
    label: "Chuẩn bị nguyên liệu",
    shortLabel: "Chuẩn bị",
    description: "Sơ chế nguyên liệu tươi & phô mai",
  },
  {
    key: "MAKING",
    label: "Đang làm bánh",
    shortLabel: "Làm bánh",
    description: "Đầu bếp cán đế & phủ topping",
  },
  {
    key: "BAKING",
    label: "Đang nướng bánh",
    shortLabel: "Nướng lò",
    description: "Nướng nóng giòn trong lò củi 400°C",
  },
  {
    key: "READY",
    label: "Đã hoàn thành",
    shortLabel: "Hoàn thành",
    description: "Bánh đã ra lò, đóng hộp giữ nhiệt",
  },
  {
    key: "DELIVERING",
    label: "Đang giao hàng",
    shortLabel: "Đang giao",
    description: "Tài xế đang trên đường giao tới bạn",
  },
  {
    key: "COMPLETED",
    label: "Giao thành công",
    shortLabel: "Thành công",
    description: "Chúc bạn ngon miệng cùng Unopizza!",
  },
]
