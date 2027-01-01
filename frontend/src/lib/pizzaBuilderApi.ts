import axios from "axios"

export type IngredientCategory =
  | "CRUST"
  | "SAUCE"
  | "CHEESE"
  | "MEAT"
  | "VEGGIE"

export type PizzaSize = "S" | "M" | "L"

export interface IngredientItem {
  id: string
  name: string
  category: IngredientCategory
  price: number
  visual_key: string
  color_hex: string
  image_url?: string | null
  layer_image_url?: string | null
  description?: string | null
  is_available: boolean
  sort_order: number
  created_at?: string
}

export interface CustomPizzaIngredientSnapshot {
  id: string
  name: string
  category: IngredientCategory | string
  price: number
  visual_key: string
  color_hex: string
  image_url?: string | null
  layer_image_url?: string | null
}

export interface CustomPizzaConfig {
  is_custom_builder: boolean
  pizza_name: string
  size: PizzaSize
  base_price: number
  size_price: number
  unit_price: number
  ingredients: CustomPizzaIngredientSnapshot[]
}

export const CUSTOM_PIZZA_BASE_PRICE = 89_000

export const PIZZA_SIZE_OPTIONS: {
  size: PizzaSize
  label: string
  diameter: string
  price: number
  slices: string
}[] = [
  { size: "S", label: "Size S", diameter: "20 cm", price: 0, slices: "6 miếng" },
  {
    size: "M",
    label: "Size M",
    diameter: "25 cm",
    price: 35_000,
    slices: "8 miếng",
  },
  {
    size: "L",
    label: "Size L",
    diameter: "30 cm",
    price: 70_000,
    slices: "10 miếng",
  },
]

const apiBase = import.meta.env.VITE_API_URL || ""

function authHeaders() {
  const token = localStorage.getItem("access_token")
  return token ? { Authorization: `Bearer ${token}` } : {}
}

export async function fetchIngredients(includeUnavailable = false) {
  const res = await axios.get<{ data: IngredientItem[]; count: number }>(
    `${apiBase}/api/v1/ingredients/`,
    {
      params: { include_unavailable: includeUnavailable },
      headers: authHeaders(),
    },
  )
  return res.data
}

export async function createIngredient(payload: {
  name: string
  category: IngredientCategory
  price: number
  visual_key: string
  color_hex: string
  image_url?: string | null
  layer_image_url?: string | null
  description?: string | null
  is_available?: boolean
  sort_order?: number
}) {
  const res = await axios.post<IngredientItem>(
    `${apiBase}/api/v1/ingredients/`,
    payload,
    { headers: authHeaders() },
  )
  return res.data
}

export async function updateIngredient(
  id: string,
  payload: Partial<{
    name: string
    category: IngredientCategory
    price: number
    visual_key: string
    color_hex: string
    image_url: string | null
    layer_image_url: string | null
    description: string | null
    is_available: boolean
    sort_order: number
  }>,
) {
  const res = await axios.patch<IngredientItem>(
    `${apiBase}/api/v1/ingredients/${id}`,
    payload,
    { headers: authHeaders() },
  )
  return res.data
}

export interface UploadedIngredientImage {
  image_url: string
  layer_image_url: string
  width: number
  height: number
  size_bytes: number
  format: string
}

export async function uploadIngredientImage(
  file: File,
  category: IngredientCategory,
  removeBg = true,
) {
  const form = new FormData()
  form.append("file", file)
  form.append("category", category)
  form.append("remove_bg", String(removeBg))
  const res = await axios.post<UploadedIngredientImage>(
    `${apiBase}/api/v1/ingredients/upload-image`,
    form,
    {
      headers: {
        ...authHeaders(),
        "Content-Type": "multipart/form-data",
      },
    },
  )
  return res.data
}

export async function deleteIngredient(id: string) {
  const res = await axios.delete<{ message: string }>(
    `${apiBase}/api/v1/ingredients/${id}`,
    { headers: authHeaders() },
  )
  return res.data
}

export async function addCustomPizzaToCart(payload: {
  pizza_name: string
  size: PizzaSize
  ingredient_ids: string[]
  quantity?: number
  store_id?: string
  replace_cart?: boolean
}) {
  const res = await axios.post(`${apiBase}/api/v1/carts/custom-pizza`, payload, {
    headers: authHeaders(),
  })
  return res.data
}

export async function updateCustomPizzaInCart(
  itemId: string,
  payload: {
    pizza_name: string
    size: PizzaSize
    ingredient_ids: string[]
    quantity?: number
  },
) {
  const res = await axios.put(
    `${apiBase}/api/v1/carts/custom-pizza/${itemId}`,
    payload,
    { headers: authHeaders() },
  )
  return res.data
}
