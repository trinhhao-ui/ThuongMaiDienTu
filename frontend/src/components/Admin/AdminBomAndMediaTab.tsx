import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  AlertTriangle,
  CheckCircle2,
  ChefHat,
  Eye,
  ImageIcon,
  Plus,
  Search,
  Star,
  Trash2,
  Upload,
} from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { getAuthHeaders } from "@/lib/api"

interface BomRecipeItem {
  id: string
  product_id: string
  product_name?: string | null
  ingredient_id: string
  ingredient_name?: string | null
  ingredient_unit?: string | null
  size_code?: string | null
  crust_code?: string | null
  qty_per_unit: number
  wastage_pct: number
  note?: string | null
}

interface ConsumptionItem {
  ingredient_id: string
  ingredient_name: string
  unit: string
  total_deducted: number
  total_wasted: number
  current_stock: number
  min_threshold: number
}

interface ProductMediaItem {
  id: string
  product_id: string
  url: string
  media_type: string
  source: string
  license_info: string
  verification_status: string
  is_approved: boolean
}

export function AdminBomTab({ isAdmin = false }: { isAdmin?: boolean }) {
  const qc = useQueryClient()
  const [productId, setProductId] = useState("")
  const [ingredientId, setIngredientId] = useState("")
  const [sizeCode, setSizeCode] = useState("")
  const [qtyPerUnit, setQtyPerUnit] = useState("0.25")
  const [wastagePct, setWastagePct] = useState("5")

  const productsQuery = useQuery({
    queryKey: ["bom-products-list"],
    queryFn: async (): Promise<{ data: Array<{ id: string; name: string }> }> => {
      const r = await fetch("/api/v1/products?limit=100")
      return r.ok ? r.json() : { data: [] }
    },
  })

  const ingredientsQuery = useQuery({
    queryKey: ["bom-ingredients-list"],
    queryFn: async (): Promise<{
      data: Array<{ id: string; name: string; unit: string; stock_qty: number }>
    }> => {
      const r = await fetch("/api/v1/admin/ingredients", {
        headers: getAuthHeaders(),
      })
      return r.ok ? r.json() : { data: [] }
    },
  })

  const recipesQuery = useQuery({
    queryKey: ["admin-bom-recipes"],
    queryFn: async (): Promise<{ data: BomRecipeItem[]; count: number }> => {
      const r = await fetch("/api/v1/admin/bom/recipes", {
        headers: getAuthHeaders(),
      })
      if (!r.ok) return { data: [], count: 0 }
      return r.json()
    },
  })

  const reportQuery = useQuery({
    queryKey: ["admin-bom-consumption"],
    queryFn: async (): Promise<{ data: ConsumptionItem[]; count: number }> => {
      const r = await fetch("/api/v1/admin/bom/consumption", {
        headers: getAuthHeaders(),
      })
      if (!r.ok) return { data: [], count: 0 }
      return r.json()
    },
  })

  const addMutation = useMutation({
    mutationFn: async () => {
      const r = await fetch("/api/v1/admin/bom/recipes", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify({
          product_id: productId,
          ingredient_id: ingredientId,
          size_code: sizeCode || null,
          qty_per_unit: Number(qtyPerUnit),
          wastage_pct: Number(wastagePct) || 0,
        }),
      })
      if (!r.ok) {
        const err = await r.json().catch(() => ({}))
        throw new Error(err?.detail || "Không thể tạo định lượng BOM")
      }
      return r.json()
    },
    onSuccess: () => {
      toast.success("Đã thêm công thức BOM thành công")
      qc.invalidateQueries({ queryKey: ["admin-bom-recipes"] })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const r = await fetch(`/api/v1/admin/bom/recipes/${id}`, {
        method: "DELETE",
        headers: getAuthHeaders(),
      })
      if (!r.ok) throw new Error("Xóa công thức thất bại")
    },
    onSuccess: () => {
      toast.success("Đã xóa dòng công thức BOM")
      qc.invalidateQueries({ queryKey: ["admin-bom-recipes"] })
    },
    onError: (e: Error) => toast.error(e.message || "Xóa công thức thất bại"),
  })

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <ChefHat className="size-5 text-[#D9362B]" />
            Cấu hình Định lượng Nguyên liệu (BOM – Bill of Materials)
          </CardTitle>
          <CardDescription>
            Khi đơn hàng chuyển sang trạng thái Chế biến (PREPARING), hệ thống tự
            động trừ tồn kho nguyên liệu theo công thức BOM (có chống trừ trùng &amp;
            chặn tồn kho âm).
          </CardDescription>
        </CardHeader>
        <CardContent>
          {isAdmin ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (!productId || !ingredientId) {
                toast.error("Chọn sản phẩm và nguyên liệu")
                return
              }
              addMutation.mutate()
            }}
            className="grid gap-3 sm:grid-cols-6"
          >
            <div className="space-y-1 sm:col-span-2">
              <Label className="text-xs">Sản phẩm</Label>
              <select
                className="w-full rounded-md border bg-background px-2.5 py-2 text-xs"
                value={productId}
                onChange={(e) => setProductId(e.target.value)}
              >
                <option value="">-- Chọn món --</option>
                {(productsQuery.data?.data ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label className="text-xs">Nguyên liệu</Label>
              <select
                className="w-full rounded-md border bg-background px-2.5 py-2 text-xs"
                value={ingredientId}
                onChange={(e) => setIngredientId(e.target.value)}
              >
                <option value="">-- Chọn nguyên liệu --</option>
                {(ingredientsQuery.data?.data ?? []).map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name} ({i.stock_qty} {i.unit})
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Định lượng / Size</Label>
              <div className="flex gap-1">
                <Input
                  type="number"
                  step="0.01"
                  min="0.01"
                  className="h-8 text-xs"
                  value={qtyPerUnit}
                  onChange={(e) => setQtyPerUnit(e.target.value)}
                />
                <select
                  className="w-16 rounded-md border bg-background px-1 text-xs"
                  value={sizeCode}
                  onChange={(e) => setSizeCode(e.target.value)}
                >
                  <option value="">All</option>
                  <option value="S">S</option>
                  <option value="M">M</option>
                  <option value="L">L</option>
                </select>
              </div>
            </div>
            <div className="flex items-end gap-1.5">
              <div className="w-16 space-y-1">
                <Label className="text-xs">Hao hụt%</Label>
                <Input
                  type="number"
                  step="0.5"
                  min="0"
                  max="50"
                  className="h-8 text-xs"
                  value={wastagePct}
                  onChange={(e) => setWastagePct(e.target.value)}
                />
              </div>
              <Button
                type="submit"
                size="sm"
                className="h-8 gap-1 bg-[#D9362B] text-xs text-white hover:bg-[#B4271D]"
                disabled={addMutation.isPending}
              >
                <Plus className="size-3.5" />
                Thêm
              </Button>
            </div>
          </form>
          ) : (
            <p className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
              Chế độ chỉ xem: Công thức định lượng BOM dùng chung toàn chuỗi do
              Quản trị viên (ADMIN) cấu hình. Bạn có thể theo dõi báo cáo tiêu
              hao chi nhánh bên dưới.
            </p>
          )}

          <div className="mt-5 space-y-2">
            {(recipesQuery.data?.data ?? []).length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Chưa có dòng công thức BOM nào. Thêm định lượng phía trên để bật
                tự động trừ kho khi bếp chế biến.
              </p>
            ) : (
              (recipesQuery.data?.data ?? []).map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <strong>{r.product_name || r.product_id}</strong>
                    <span className="text-muted-foreground">→</span>
                    <span>
                      {r.ingredient_name}: <strong>{r.qty_per_unit}</strong>{" "}
                      {r.ingredient_unit}
                    </span>
                    {r.size_code && (
                      <Badge variant="outline">Size {r.size_code}</Badge>
                    )}
                    {r.wastage_pct > 0 && (
                      <Badge variant="secondary">+{r.wastage_pct}% hao hụt</Badge>
                    )}
                  </div>
                  {isAdmin && (
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-7 text-red-600 hover:bg-red-50"
                      onClick={() => deleteMutation.mutate(r.id)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  )}
                </div>
              ))
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Báo cáo Tiêu hao &amp; Cảnh báo Tồn kho ({reportQuery.data?.count ?? 0})
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {(reportQuery.data?.data ?? []).map((row) => {
            const isLow = row.current_stock <= row.min_threshold
            return (
              <div
                key={row.ingredient_id}
                className={`rounded-xl border p-3 text-xs ${
                  isLow ? "border-amber-400 bg-amber-50/70" : "bg-background"
                }`}
              >
                <div className="flex items-center justify-between font-bold">
                  <span>{row.ingredient_name}</span>
                  {isLow && (
                    <Badge className="gap-1 bg-amber-500 text-stone-950">
                      <AlertTriangle className="size-3" />
                      Sắp hết
                    </Badge>
                  )}
                </div>
                <div className="mt-1.5 space-y-0.5 text-muted-foreground">
                  <div>
                    Tồn hiện tại:{" "}
                    <strong className="text-foreground">
                      {row.current_stock} {row.unit}
                    </strong>{" "}
                    (tối thiểu {row.min_threshold})
                  </div>
                  <div>
                    Đã tiêu hao BOM: <strong>{row.total_deducted}</strong>{" "}
                    {row.unit} · Hao hụt hủy đơn:{" "}
                    <strong>{row.total_wasted}</strong> {row.unit}
                  </div>
                </div>
              </div>
            )
          })}
        </CardContent>
      </Card>
    </div>
  )
}

const CATEGORY_LABELS: Record<string, string> = {
  PIZZA: "Pizza",
  COMBO: "Combo",
  PASTA: "Mì Ý",
  SIDE_DISH: "Món ăn kèm",
  SALAD: "Salad",
  DRINK: "Nước uống",
  DESSERT: "Tráng miệng",
  DIY_INGREDIENT: "Nguyên liệu DIY",
}

const FALLBACK_IMG = "/images/menu/pizza-margherita.jpg"

export function AdminMediaGovernanceTab() {
  const qc = useQueryClient()
  const [selectedProdId, setSelectedProdId] = useState("")
  const [file, setFile] = useState<File | null>(null)
  const [mediaType, setMediaType] = useState<"PRIMARY" | "GALLERY">("PRIMARY")
  const [source, setSource] = useState("UnoPizza Studio")
  const [uploadStatus, setUploadStatus] = useState<"VERIFIED_REAL" | "UNVERIFIED_LICENSE">(
    "VERIFIED_REAL",
  )
  const [filterStatus, setFilterStatus] = useState("ALL")
  const [filterCategory, setFilterCategory] = useState("ALL")
  const [searchTerm, setSearchTerm] = useState("")
  const [previewItem, setPreviewItem] = useState<{
    url: string
    name: string
    meta: string
  } | null>(null)

  const invalidateAllProductCaches = () => {
    qc.invalidateQueries({ queryKey: ["admin-product-media"] })
    qc.invalidateQueries({ queryKey: ["media-products-list"] })
    qc.invalidateQueries({ queryKey: ["public-products"] })
    qc.invalidateQueries({ queryKey: ["product-detail"] })
    qc.invalidateQueries({ queryKey: ["related-products"] })
    qc.invalidateQueries({ queryKey: ["home-bestsellers"] })
    qc.invalidateQueries({ queryKey: ["home-combos"] })
    qc.invalidateQueries({ queryKey: ["promo-combos"] })
  }

  const productsQuery = useQuery({
    queryKey: ["media-products-list"],
    queryFn: async (): Promise<{
      data: Array<{ id: string; name: string; category?: string; image_url?: string }>
    }> => {
      const r = await fetch("/api/v1/products?limit=200")
      return r.ok ? r.json() : { data: [] }
    },
  })

  const mediaQuery = useQuery({
    queryKey: ["admin-product-media"],
    queryFn: async (): Promise<{ data: ProductMediaItem[]; count: number }> => {
      const r = await fetch("/api/v1/admin/media", { headers: getAuthHeaders() })
      return r.ok ? r.json() : { data: [], count: 0 }
    },
  })

  const uploadMutation = useMutation({
    mutationFn: async () => {
      if (!selectedProdId || !file) {
        throw new Error("Vui lòng chọn sản phẩm và tệp ảnh JPG/PNG/WEBP")
      }
      const fd = new FormData()
      fd.append("product_id", selectedProdId)
      fd.append("file", file)
      fd.append("media_type", mediaType)
      fd.append("source", source.trim() || "UnoPizza Studio")
      fd.append(
        "license_info",
        uploadStatus === "VERIFIED_REAL"
          ? "Ảnh chụp thực tế thuộc bản quyền UnoPizza"
          : "Chưa xác minh bản quyền thương mại",
      )
      fd.append("verification_status", uploadStatus)
      const r = await fetch("/api/v1/admin/media/upload", {
        method: "POST",
        headers: getAuthHeaders(),
        body: fd,
      })
      if (!r.ok) {
        const err = await r.json().catch(() => ({}))
        throw new Error(err?.detail || "Tải ảnh thất bại")
      }
      return r.json()
    },
    onSuccess: () => {
      toast.success(
        mediaType === "PRIMARY"
          ? "Đã cập nhật ảnh chính và đồng bộ toàn website!"
          : "Đã thêm ảnh phụ vào thư viện sản phẩm!",
      )
      setFile(null)
      invalidateAllProductCaches()
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const updateMediaMutation = useMutation({
    mutationFn: async (payload: {
      id: string
      media_type?: "PRIMARY" | "GALLERY"
      verification_status?: "VERIFIED_REAL" | "UNVERIFIED_LICENSE" | "NEEDS_REAL_IMAGE"
    }) => {
      const r = await fetch(`/api/v1/admin/media/${payload.id}`, {
        method: "PATCH",
        headers: { ...getAuthHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(payload.media_type ? { media_type: payload.media_type } : {}),
          ...(payload.verification_status
            ? { verification_status: payload.verification_status }
            : {}),
        }),
      })
      if (!r.ok) throw new Error("Cập nhật trạng thái ảnh thất bại")
      return r.json()
    },
    onSuccess: (_data, vars) => {
      toast.success(
        vars.media_type === "PRIMARY"
          ? "Đã đặt làm ảnh chính và đồng bộ toàn website!"
          : "Đã cập nhật trạng thái xác minh ảnh!",
      )
      invalidateAllProductCaches()
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const r = await fetch(`/api/v1/admin/media/${id}`, {
        method: "DELETE",
        headers: getAuthHeaders(),
      })
      if (!r.ok) throw new Error("Không thể xóa bản ghi ảnh")
    },
    onSuccess: () => {
      toast.success("Đã xóa bản ghi ảnh")
      invalidateAllProductCaches()
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const prodById = Object.fromEntries(
    (productsQuery.data?.data ?? []).map((p) => [p.id, p]),
  )
  const categories = Array.from(
    new Set((productsQuery.data?.data ?? []).map((p) => p.category || "OTHER")),
  ).sort()

  const allItems = mediaQuery.data?.data ?? []
  const verifiedCount = allItems.filter((m) => m.verification_status === "VERIFIED_REAL").length
  const unverifiedCount = allItems.filter(
    (m) => m.verification_status !== "VERIFIED_REAL" && m.verification_status !== "NEEDS_REAL_IMAGE",
  ).length
  const needsRealCount = allItems.filter(
    (m) => m.verification_status === "NEEDS_REAL_IMAGE",
  ).length

  const q = searchTerm.trim().toLowerCase()
  const items = allItems.filter((m) => {
    const prod = prodById[m.product_id]
    const matchesStatus =
      filterStatus === "ALL" || m.verification_status === filterStatus
    const matchesCategory =
      filterCategory === "ALL" || (prod?.category || "OTHER") === filterCategory
    const matchesSearch =
      !q || (prod?.name || "").toLowerCase().includes(q) || m.source.toLowerCase().includes(q)
    return matchesStatus && matchesCategory && matchesSearch
  })

  return (
    <Card className="border-stone-200 bg-white shadow-sm">
      <CardHeader className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-lg text-[#241B18]">
              <ImageIcon className="size-5 text-[#8D2525]" />
              Quản trị Hình ảnh &amp; Xác minh Ảnh Sản phẩm ({allItems.length})
            </CardTitle>
            <CardDescription>
              Tải ảnh chụp thực tế theo đúng món ăn, thêm nhiều ảnh phụ, đặt ảnh chính và
              đồng bộ ngay lên Trang chủ, Thực đơn, Giỏ hàng và Checkout.
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <Badge className="bg-emerald-600 text-white">
              Đã xác minh ảnh thật: {verifiedCount}
            </Badge>
            <Badge className="bg-amber-500 text-stone-950">
              Chưa xác minh bản quyền: {unverifiedCount}
            </Badge>
            <Badge className="bg-red-600 text-white">
              Cần thay ảnh thật: {needsRealCount}
            </Badge>
          </div>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-stone-400" />
            <Input
              placeholder="Tìm theo tên sản phẩm..."
              className="h-9 pl-8 text-xs"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          <select
            className="h-9 rounded-md border bg-background px-3 text-xs font-medium"
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
          >
            <option value="ALL">Tất cả danh mục ({productsQuery.data?.data.length ?? 0} món)</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {CATEGORY_LABELS[cat] ?? cat}
              </option>
            ))}
          </select>
          <select
            className="h-9 rounded-md border bg-background px-3 text-xs font-medium"
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
          >
            <option value="ALL">Tất cả trạng thái ({allItems.length})</option>
            <option value="VERIFIED_REAL">VERIFIED_REAL (Ảnh thật cửa hàng đã duyệt)</option>
            <option value="UNVERIFIED_LICENSE">UNVERIFIED_LICENSE (Ảnh món thật — chưa xác minh bản quyền)</option>
            <option value="NEEDS_REAL_IMAGE">NEEDS_REAL_IMAGE (Cần thay ảnh thật)</option>
          </select>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid gap-3 rounded-xl border border-stone-200 bg-[#F6EBDD]/50 p-4 sm:grid-cols-2 lg:grid-cols-6">
          <select
            className="h-9 rounded-md border bg-white px-2.5 text-xs lg:col-span-2"
            value={selectedProdId}
            onChange={(e) => setSelectedProdId(e.target.value)}
          >
            <option value="">-- Chọn sản phẩm cần cập nhật ảnh --</option>
            {(productsQuery.data?.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                [{CATEGORY_LABELS[p.category || ""] ?? p.category}] {p.name}
              </option>
            ))}
          </select>
          <select
            className="h-9 rounded-md border bg-white px-2.5 text-xs"
            value={mediaType}
            onChange={(e) => setMediaType(e.target.value as "PRIMARY" | "GALLERY")}
          >
            <option value="PRIMARY">Ảnh chính (PRIMARY)</option>
            <option value="GALLERY">Ảnh phụ (GALLERY)</option>
          </select>
          <Input
            type="file"
            accept=".jpg,.jpeg,.png,.webp"
            className="h-9 bg-white text-xs"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
          <select
            className="h-9 rounded-md border bg-white px-2.5 text-xs"
            value={uploadStatus}
            onChange={(e) =>
              setUploadStatus(e.target.value as "VERIFIED_REAL" | "UNVERIFIED_LICENSE")
            }
          >
            <option value="VERIFIED_REAL">Ảnh cửa hàng chụp (VERIFIED_REAL)</option>
            <option value="UNVERIFIED_LICENSE">Ảnh tham khảo (UNVERIFIED_LICENSE)</option>
          </select>
          <Button
            type="button"
            size="sm"
            className="h-9 gap-1.5 bg-[#8D2525] text-xs text-white hover:bg-[#6E1C1C]"
            disabled={uploadMutation.isPending}
            onClick={() => uploadMutation.mutate()}
          >
            <Upload className="size-3.5" />
            {uploadMutation.isPending ? "Đang tải..." : "Tải ảnh lên"}
          </Button>
          <div className="sm:col-span-2 lg:col-span-6 flex flex-wrap items-center gap-3 text-xs text-stone-600">
            <Input
              placeholder="Nguồn ảnh (vd: UnoPizza Kitchen Studio)"
              className="h-8 max-w-xs bg-white text-xs"
              value={source}
              onChange={(e) => setSource(e.target.value)}
            />
            {file && (
              <span className="text-emerald-700 font-medium">
                Đã chọn: {file.name} ({Math.round(file.size / 1024)} KB)
              </span>
            )}
          </div>
        </div>

        <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {items.map((m) => {
            const prod = prodById[m.product_id]
            const prodName = prod?.name ?? m.product_id
            const catLabel = CATEGORY_LABELS[prod?.category || ""] ?? prod?.category ?? ""
            const isVerified = m.verification_status === "VERIFIED_REAL"
            return (
              <div
                key={m.id}
                className="flex flex-col justify-between space-y-2.5 rounded-xl border border-stone-200 bg-white p-3 text-xs shadow-xs"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <strong className="line-clamp-1 text-[13px] text-[#241B18]">
                        {prodName}
                      </strong>
                      {catLabel && (
                        <span className="text-[11px] text-stone-500">{catLabel}</span>
                      )}
                    </div>
                    <Badge
                      className={
                        isVerified
                          ? "shrink-0 bg-emerald-600 text-white"
                          : m.verification_status === "NEEDS_REAL_IMAGE"
                            ? "shrink-0 bg-red-600 text-white"
                            : "shrink-0 bg-amber-500 text-stone-950"
                      }
                    >
                      {isVerified && <CheckCircle2 className="mr-1 size-3" />}
                      {isVerified
                        ? "VERIFIED_REAL"
                        : m.verification_status === "NEEDS_REAL_IMAGE"
                          ? "NEEDS_REAL_IMAGE"
                          : "UNVERIFIED_LICENSE"}
                    </Badge>
                  </div>
                  <div className="group relative overflow-hidden rounded-lg border bg-stone-100">
                    <img
                      src={m.url}
                      alt={prodName}
                      loading="lazy"
                      onError={(e) => {
                        const img = e.currentTarget
                        if (!img.dataset.fallbackApplied) {
                          img.dataset.fallbackApplied = "1"
                          img.src = FALLBACK_IMG
                        }
                      }}
                      className="aspect-square w-full object-cover transition-transform duration-200 group-hover:scale-105"
                    />
                    <span className="absolute top-2 left-2 rounded-md bg-black/70 px-2 py-0.5 text-[10px] font-semibold text-white">
                      {m.media_type === "PRIMARY" ? "Ảnh chính" : "Ảnh phụ"}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewItem({
                          url: m.url,
                          name: prodName,
                          meta: `${m.source} · ${m.media_type} · ${m.verification_status}`,
                        })
                      }
                      className="absolute right-2 bottom-2 flex items-center gap-1 rounded-md bg-black/70 px-2 py-1 text-[11px] text-white opacity-90 hover:bg-black"
                    >
                      <Eye className="size-3" />
                      Xem lớn
                    </button>
                  </div>
                </div>

                <div className="space-y-2 border-t pt-2">
                  <div className="line-clamp-1 text-[11px] text-stone-500" title={m.source}>
                    {m.source}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap gap-1">
                      {m.media_type !== "PRIMARY" && (
                        <button
                          type="button"
                          onClick={() =>
                            updateMediaMutation.mutate({ id: m.id, media_type: "PRIMARY" })
                          }
                          className="inline-flex items-center gap-1 rounded border border-[#C99A56] bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-[#241B18] hover:bg-amber-100"
                        >
                          <Star className="size-3 text-[#C99A56]" />
                          Đặt ảnh chính
                        </button>
                      )}
                      {!isVerified && (
                        <button
                          type="button"
                          onClick={() =>
                            updateMediaMutation.mutate({
                              id: m.id,
                              verification_status: "VERIFIED_REAL",
                            })
                          }
                          className="inline-flex items-center gap-1 rounded border border-emerald-600/40 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 hover:bg-emerald-100"
                        >
                          <CheckCircle2 className="size-3" />
                          Duyệt thật
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => deleteMutation.mutate(m.id)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-red-600 hover:underline"
                    >
                      <Trash2 className="size-3" />
                      Xóa
                    </button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>

        {items.length === 0 && (
          <div className="rounded-xl border border-dashed py-10 text-center text-sm text-stone-500">
            Không tìm thấy hình ảnh nào khớp bộ lọc hiện tại.
          </div>
        )}
      </CardContent>

      <Dialog
        open={Boolean(previewItem)}
        onOpenChange={(open) => {
          if (!open) setPreviewItem(null)
        }}
      >
        <DialogContent className="max-w-2xl overflow-hidden p-0">
          {previewItem && (
            <>
              <DialogHeader className="border-b px-4 py-3 text-left">
                <DialogTitle className="font-bold text-[#241B18]">
                  {previewItem.name}
                </DialogTitle>
                <DialogDescription className="text-xs text-stone-500">
                  {previewItem.meta}
                </DialogDescription>
              </DialogHeader>
              <img
                src={previewItem.url}
                alt={previewItem.name}
                className="max-h-[75vh] w-full bg-stone-100 object-contain"
              />
            </>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  )
}
