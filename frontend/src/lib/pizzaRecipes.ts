import type { PizzaCrust3D, PizzaSize3D } from "@/components/Pizza3D/Pizza3DCanvas"

export interface ProductGalleryPhoto {
  id: string
  angleLabel: string
  caption: string
  url: string
}

export interface PizzaSizeSpec {
  size: PizzaSize3D
  diameterCm: number
  slices: number
  scaleRatio: number
  portionMultiplier: number
  doughWeightGrams: number
}

export const PIZZA_SIZE_SPECS: Record<PizzaSize3D, PizzaSizeSpec> = {
  S: {
    size: "S",
    diameterCm: 20,
    slices: 6,
    scaleRatio: 20 / 26,
    portionMultiplier: 0.65,
    doughWeightGrams: 180,
  },
  M: {
    size: "M",
    diameterCm: 26,
    slices: 8,
    scaleRatio: 1.0,
    portionMultiplier: 1.0,
    doughWeightGrams: 260,
  },
  L: {
    size: "L",
    diameterCm: 32,
    slices: 10,
    scaleRatio: 32 / 26,
    portionMultiplier: 1.35,
    doughWeightGrams: 350,
  },
}

export const CRUST_SPECS: Record<
  PizzaCrust3D,
  { label: string; rimThicknessMm: number; note: string }
> = {
  thin: {
    label: "Đế mỏng giòn Ý",
    rimThicknessMm: 14,
    note: "Cán mỏng tay, viền giòn nhẹ, ít tinh bột",
  },
  thick: {
    label: "Đế dày truyền thống",
    rimThicknessMm: 26,
    note: "Ủ lạnh 48h, viền phồng xốp, ruột bánh mềm ẩm",
  },
  cheese: {
    label: "Đế viền phô mai Mozzarella",
    rimThicknessMm: 30,
    note: "Cuộn nhân phô mai Mozzarella kéo sợi dọc viền bánh",
  },
  sausage: {
    label: "Đế viền xúc xích phô mai",
    rimThicknessMm: 31,
    note: "Viền bánh cuộn xúc xích xông khói & phô mai tan chảy",
  },
}

/**
 * Structured 4-angle product gallery builder.
 * Replace these URLs with UnoPizza's own kitchen studio photography
 * (e.g., `/images/kitchen/{product_slug}/top.jpg`, `angle45.jpg`, `macro.jpg`, `side.jpg`)
 * without changing any component code.
 */
export function buildProductGallery(
  primaryImageUrl?: string | null,
  productName?: string,
): ProductGalleryPhoto[] {
  const main = primaryImageUrl || "/textures/pizza/pizza_base_albedo.png"
  return [
    {
      id: "top",
      angleLabel: "Từ trên xuống",
      caption: `${productName || "Pizza"} — Góc chụp thẳng 90° thấy rõ phân bố topping`,
      url: main,
    },
    {
      id: "angle45",
      angleLabel: "Góc nghiêng 45°",
      caption: "Góc nhìn thực tế trên bàn ăn, thể hiện độ phồng viền bánh & độ bóng phô mai",
      url: "https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=1000&q=85",
    },
    {
      id: "macro",
      angleLabel: "Cận cảnh bề mặt",
      caption: "Chi tiết vết nướng lò củi, kết cấu phô mai tan chảy và topping nướng",
      url: "https://images.unsplash.com/photo-1628840042765-356cda07504e?auto=format&fit=crop&w=1000&q=85",
    },
    {
      id: "thickness",
      angleLabel: "Độ dày đế bánh",
      caption: "Mặt cắt thể hiện độ xốp tổ ong của bột ủ lạnh 48 giờ và độ dày đế",
      url: "https://images.unsplash.com/photo-1574071318508-1cdbab80d002?auto=format&fit=crop&w=1000&q=85",
    },
  ]
}
