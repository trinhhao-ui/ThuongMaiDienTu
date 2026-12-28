import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import axios, { AxiosError } from "axios"
import { Loader2, Pencil, Plus, Trash2, Upload, UtensilsCrossed } from "lucide-react"
import { useRef, useState } from "react"
import { toast } from "sonner"

import type { FulfillmentType, ProductPublic, StorePublic } from "@/client"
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
import { Label } from "@/components/ui/label"
import { formatVnd } from "@/lib/format"

const apiBase = import.meta.env.VITE_API_URL || ""
function authHeaders() {
  const token = localStorage.getItem("access_token")
  return token ? { Authorization: `Bearer ${token}` } : {}
}

interface AdminProductsTabProps {
  stores: StorePublic[]
}

export function AdminProductsTab({ stores }: AdminProductsTabProps) {
  const queryClient = useQueryClient()
  const fileRef = useRef<HTMLInputElement | null>(null)

  const [filterStoreId, setFilterStoreId] = useState("")
  const [search, setSearch] = useState("")
  const [editingId, setEditingId] = useState<string | null>(null)

  const [storeId, setStoreId] = useState(stores[0]?.id ?? "")
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [basePrice, setBasePrice] = useState("165000")
  const [fulfillmentType, setFulfillmentType] =
    useState<FulfillmentType>("INSTANT")
  const [stockQuantity, setStockQuantity] = useState("30")
  const [imageUrl, setImageUrl] = useState("")

  const productsQuery = useQuery({
    queryKey: ["admin-all-products", filterStoreId],
    queryFn: async () => {
      const res = await axios.get<{ data: ProductPublic[]; count: number }>(
        `${apiBase}/api/v1/admin/products`,
        {
          params: filterStoreId ? { store_id: filterStoreId } : {},
          headers: authHeaders(),
        },
      )
      return res.data
    },
  })

  const uploadPhotoMutation = useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData()
      form.append("file", file)
      const res = await axios.post<{ image_url: string }>(
        `${apiBase}/api/v1/catalog/upload-product-image`,
        form,
        {
          headers: { ...authHeaders(), "Content-Type": "multipart/form-data" },
        },
      )
      return res.data
    },
    onSuccess: (res) => {
      setImageUrl(res.image_url)
      toast.success("Đã tải ảnh món ăn lên thành công!")
    },
    onError: (err) => {
      const detail =
        err instanceof AxiosError
          ? (err.response?.data as { detail?: string })?.detail
          : undefined
      toast.error(detail || "Không thể tải ảnh món ăn (chỉ hỗ trợ JPG/PNG/WebP ≤ 5MB)")
    },
  })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["admin-all-products"] })
    queryClient.invalidateQueries({ queryKey: ["menu-catalog-all"] })
    queryClient.invalidateQueries({ queryKey: ["home-bestsellers"] })
  }

  const saveMutation = useMutation({
    mutationFn: async () => {
      const targetStore = storeId || stores[0]?.id
      if (!editingId && !targetStore) {
        throw new Error("Chưa chọn chi nhánh")
      }
      if (editingId) {
        return axios.patch(
          `${apiBase}/api/v1/admin/products/${editingId}`,
          {
            name: name.trim(),
            description: description.trim() || null,
            base_price: Math.max(0, Number(basePrice) || 0),
            image_url: imageUrl.trim() || null,
            stock_quantity:
              fulfillmentType === "STANDARD"
                ? Math.max(0, Number(stockQuantity) || 0)
                : null,
          },
          { headers: authHeaders() },
        )
      }
      return axios.post(
        `${apiBase}/api/v1/admin/stores/${targetStore}/products`,
        {
          name: name.trim(),
          description: description.trim() || null,
          base_price: Math.max(0, Number(basePrice) || 0),
          fulfillment_type: fulfillmentType,
          stock_quantity:
            fulfillmentType === "STANDARD"
              ? Math.max(0, Number(stockQuantity) || 0)
              : null,
          image_url: imageUrl.trim() || null,
          is_half_eligible: fulfillmentType === "INSTANT",
          is_active: true,
        },
        { headers: authHeaders() },
      )
    },
    onSuccess: () => {
      invalidate()
      toast.success(
        editingId
          ? "Đã cập nhật món ăn, giá & ảnh mới — đồng bộ ngay lên Thực đơn!"
          : "Đã thêm món mới vào Thực đơn UnoPizza!",
      )
      resetForm()
    },
    onError: (err) => {
      const detail =
        err instanceof AxiosError
          ? (err.response?.data as { detail?: string })?.detail
          : undefined
      toast.error(detail || "Không thể lưu món ăn")
    },
  })

  const toggleActiveMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      axios.patch(
        `${apiBase}/api/v1/admin/products/${id}`,
        { is_active: isActive },
        { headers: authHeaders() },
      ),
    onSuccess: () => {
      invalidate()
      toast.success("Đã cập nhật trạng thái hiển thị món ăn!")
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      axios.delete(`${apiBase}/api/v1/admin/products/${id}`, {
        headers: authHeaders(),
      }),
    onSuccess: (res) => {
      invalidate()
      toast.success(
        (res.data as { message?: string })?.message || "Đã xóa món ăn",
      )
    },
  })

  const resetForm = () => {
    setEditingId(null)
    setName("")
    setDescription("")
    setBasePrice("165000")
    setFulfillmentType("INSTANT")
    setStockQuantity("30")
    setImageUrl("")
    if (fileRef.current) fileRef.current.value = ""
  }

  const startEdit = (p: ProductPublic) => {
    setEditingId(p.id)
    setStoreId(p.store_id)
    setName(p.name)
    setDescription(p.description || "")
    setBasePrice(String(p.base_price))
    setFulfillmentType(p.fulfillment_type)
    setStockQuantity(String(p.stock_quantity ?? 30))
    setImageUrl(p.image_url || "")
    window.scrollTo({ top: 0, behavior: "smooth" })
  }

  const storeNameMap = new Map(stores.map((s) => [s.id, s.name]))
  const rows = (productsQuery.data?.data ?? []).filter((p) =>
    search.trim()
      ? p.name.toLowerCase().includes(search.trim().toLowerCase())
      : true,
  )

  return (
    <div className="space-y-6">
      {/* Add / Edit Dish Card */}
      <Card className="border-[#E6D8C5] bg-[#FFFDF9]">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <UtensilsCrossed className="size-5 text-[#C83E2B]" />
            {editingId
              ? "Chỉnh sửa Món ăn, Đổi giá & Thay ảnh"
              : "Thêm Món ăn mới vào Thực đơn UnoPizza"}
          </CardTitle>
          <CardDescription>
            Admin có toàn quyền thêm món, đổi giá bán, tải ảnh món ăn thật và
            bật/tắt hiển thị trên tất cả chi nhánh.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (!name.trim()) {
                toast.warning("Vui lòng nhập tên món ăn")
                return
              }
              saveMutation.mutate()
            }}
            className="grid gap-4 lg:grid-cols-[1.3fr_0.7fr]"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              {!editingId && (
                <div>
                  <Label className="text-xs font-semibold">Chi nhánh</Label>
                  <select
                    className="mt-1 h-9 w-full rounded-md border border-[#E6D8C5] bg-white px-2.5 text-sm"
                    value={storeId || stores[0]?.id || ""}
                    onChange={(e) => setStoreId(e.target.value)}
                  >
                    {stores.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.district})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <Label className="text-xs font-semibold">Tên món ăn *</Label>
                <Input
                  placeholder="vd: Pizza Hải Sản Phô Mai Đặc Biệt"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 bg-white"
                />
              </div>

              <div>
                <Label className="text-xs font-semibold">Giá bán (VND) *</Label>
                <Input
                  type="number"
                  min={0}
                  step={1000}
                  value={basePrice}
                  onChange={(e) => setBasePrice(e.target.value)}
                  className="mt-1 bg-white"
                />
              </div>

              <div>
                <Label className="text-xs font-semibold">Loại giao hàng</Label>
                <select
                  className="mt-1 h-9 w-full rounded-md border border-[#E6D8C5] bg-white px-2.5 text-sm"
                  value={fulfillmentType}
                  disabled={Boolean(editingId)}
                  onChange={(e) =>
                    setFulfillmentType(e.target.value as FulfillmentType)
                  }
                >
                  <option value="INSTANT">Pizza / Món nóng giao ngay</option>
                  <option value="STANDARD">Nguyên liệu &amp; DIY Kit</option>
                </select>
              </div>

              {fulfillmentType === "STANDARD" && (
                <div>
                  <Label className="text-xs font-semibold">Tồn kho</Label>
                  <Input
                    type="number"
                    min={0}
                    value={stockQuantity}
                    onChange={(e) => setStockQuantity(e.target.value)}
                    className="mt-1 bg-white"
                  />
                </div>
              )}

              <div className="sm:col-span-2">
                <Label className="text-xs font-semibold">Mô tả món ăn</Label>
                <Input
                  placeholder="Mô tả thành phần, hương vị..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="mt-1 bg-white"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                <Button
                  type="submit"
                  disabled={saveMutation.isPending || uploadPhotoMutation.isPending}
                  className="gap-1.5 bg-[#C83E2B] text-white hover:bg-[#A93120]"
                >
                  <Plus className="size-4" />
                  {editingId ? "Lưu thay đổi món" : "Thêm món vào Thực đơn"}
                </Button>
                {editingId && (
                  <Button type="button" variant="outline" onClick={resetForm}>
                    Hủy sửa
                  </Button>
                )}
              </div>
            </div>

            {/* Dish Photo Upload & Preview */}
            <div className="flex flex-col items-center justify-between gap-3 rounded-xl border border-[#E6D8C5] bg-[#FAF4EA] p-4">
              <div className="aspect-16/10 w-full overflow-hidden rounded-lg border bg-white">
                <img
                  src={imageUrl || "/images/hero-pizza.jpg"}
                  alt="Xem trước ảnh món ăn"
                  className="h-full w-full object-cover"
                />
              </div>
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) uploadPhotoMutation.mutate(f)
                }}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={uploadPhotoMutation.isPending}
                onClick={() => fileRef.current?.click()}
                className="w-full gap-1.5 border-[#C83E2B] bg-white text-[#C83E2B] hover:bg-[#FFF4F0]"
              >
                {uploadPhotoMutation.isPending ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    Đang tải ảnh món...
                  </>
                ) : (
                  <>
                    <Upload className="size-4" />
                    {imageUrl ? "Thay ảnh món ăn khác" : "Tải ảnh món ăn lên"}
                  </>
                )}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Filter & Product Grid */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            className="h-9 rounded-md border border-[#E6D8C5] bg-white px-3 text-xs"
            value={filterStoreId}
            onChange={(e) => setFilterStoreId(e.target.value)}
          >
            <option value="">Tất cả chi nhánh ({productsQuery.data?.count ?? 0})</option>
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <Input
          placeholder="Tìm tên món ăn..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="h-9 w-64 bg-white text-xs"
        />
      </div>

      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        {rows.map((p) => (
          <Card
            key={p.id}
            className="flex items-center justify-between gap-3 border-[#E6D8C5] bg-white p-3"
          >
            <div className="flex min-w-0 items-center gap-3">
              <img
                src={p.image_url || "/images/hero-pizza.jpg"}
                alt={p.name}
                className="size-16 shrink-0 rounded-lg object-cover"
              />
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-[#2F1E16]">
                  {p.name}
                </p>
                <p className="truncate text-[11px] text-[#7A5C48]">
                  {storeNameMap.get(p.store_id) ?? "UnoPizza"}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-extrabold text-[#C83E2B]">
                    {formatVnd(p.base_price)}
                  </span>
                  <Badge
                    variant={p.is_active ? "default" : "secondary"}
                    className={
                      p.is_active
                        ? "bg-emerald-600 text-[10px] text-white"
                        : "text-[10px]"
                    }
                  >
                    {p.is_active ? "Đang bán" : "Tạm ẩn"}
                  </Badge>
                </div>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <Button
                size="sm"
                variant="outline"
                className="h-7 px-2 text-xs"
                onClick={() =>
                  toggleActiveMutation.mutate({ id: p.id, isActive: !p.is_active })
                }
              >
                {p.is_active ? "Ẩn" : "Bật"}
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className="size-7"
                aria-label={`Sửa ${p.name}`}
                onClick={() => startEdit(p)}
              >
                <Pencil className="size-3.5" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className="size-7 text-muted-foreground hover:text-destructive"
                aria-label={`Xóa ${p.name}`}
                onClick={() => deleteMutation.mutate(p.id)}
              >
                <Trash2 className="size-3.5" />
              </Button>
            </div>
          </Card>
        ))}
      </div>
    </div>
  )
}
