import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  AlertTriangle,
  CheckCircle2,
  ChefHat,
  ImageIcon,
  Plus,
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
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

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

function authHeader(): Record<string, string> {
  const tok = localStorage.getItem("access_token")
  return tok ? { Authorization: `Bearer ${tok}` } : {}
}

export function AdminBomTab() {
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
        headers: authHeader(),
      })
      return r.ok ? r.json() : { data: [] }
    },
  })

  const recipesQuery = useQuery({
    queryKey: ["admin-bom-recipes"],
    queryFn: async (): Promise<{ data: BomRecipeItem[]; count: number }> => {
      const r = await fetch("/api/v1/admin/bom/recipes", {
        headers: authHeader(),
      })
      if (!r.ok) return { data: [], count: 0 }
      return r.json()
    },
  })

  const reportQuery = useQuery({
    queryKey: ["admin-bom-consumption"],
    queryFn: async (): Promise<{ data: ConsumptionItem[]; count: number }> => {
      const r = await fetch("/api/v1/admin/bom/consumption", {
        headers: authHeader(),
      })
      if (!r.ok) return { data: [], count: 0 }
      return r.json()
    },
  })

  const addMutation = useMutation({
    mutationFn: async () => {
      const r = await fetch("/api/v1/admin/bom/recipes", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeader() },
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
        headers: authHeader(),
      })
      if (!r.ok) throw new Error("Xóa công thức thất bại")
    },
    onSuccess: () => {
      toast.success("Đã xóa dòng công thức BOM")
      qc.invalidateQueries({ queryKey: ["admin-bom-recipes"] })
    },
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
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-7 text-red-600 hover:bg-red-50"
                    onClick={() => deleteMutation.mutate(r.id)}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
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

export function AdminMediaGovernanceTab() {
  const qc = useQueryClient()
  const [selectedProdId, setSelectedProdId] = useState("")
  const [file, setFile] = useState<File | null>(null)
  const [source, setSource] = useState("UnoPizza Studio")
  const [filterStatus, setFilterStatus] = useState("ALL")

  const productsQuery = useQuery({
    queryKey: ["media-products-list"],
    queryFn: async (): Promise<{ data: Array<{ id: string; name: string }> }> => {
      const r = await fetch("/api/v1/products?limit=100")
      return r.ok ? r.json() : { data: [] }
    },
  })

  const mediaQuery = useQuery({
    queryKey: ["admin-product-media"],
    queryFn: async (): Promise<{ data: ProductMediaItem[]; count: number }> => {
      const r = await fetch("/api/v1/admin/media", { headers: authHeader() })
      return r.ok ? r.json() : { data: [], count: 0 }
    },
  })

  const uploadMutation = useMutation({
    mutationFn: async () => {
      if (!selectedProdId || !file) {
        throw new Error("Chọn sản phẩm và file ảnh JPG/PNG/WEBP")
      }
      const fd = new FormData()
      fd.append("product_id", selectedProdId)
      fd.append("file", file)
      fd.append("media_type", "PRIMARY")
      fd.append("source", source)
      fd.append("license_info", "Owned by UnoPizza")
      fd.append("verification_status", "VERIFIED_REAL")
      const r = await fetch("/api/v1/admin/media/upload", {
        method: "POST",
        headers: authHeader(),
        body: fd,
      })
      if (!r.ok) {
        const err = await r.json().catch(() => ({}))
        throw new Error(err?.detail || "Tải ảnh thất bại")
      }
      return r.json()
    },
    onSuccess: () => {
      toast.success("Đã tải ảnh thực tế và cập nhật sản phẩm!")
      setFile(null)
      qc.invalidateQueries({ queryKey: ["admin-product-media"] })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await fetch(`/api/v1/admin/media/${id}`, {
        method: "DELETE",
        headers: authHeader(),
      })
    },
    onSuccess: () => {
      toast.success("Đã xóa bản ghi ảnh")
      qc.invalidateQueries({ queryKey: ["admin-product-media"] })
    },
  })

  const prodNameById = Object.fromEntries(
    (productsQuery.data?.data ?? []).map((p) => [p.id, p.name]),
  )
  const items = (mediaQuery.data?.data ?? []).filter(
    (m) => filterStatus === "ALL" || m.verification_status === filterStatus,
  )

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2 text-lg">
            <ImageIcon className="size-5 text-[#D9362B]" />
            Quản trị Hình ảnh &amp; Xác minh Ảnh Sản phẩm ({mediaQuery.data?.count ?? 0})
          </CardTitle>
          <CardDescription>
            Tải ảnh chụp thực tế từ cửa hàng UnoPizza, gắn đúng product_id và theo
            dõi các món đang gắn nhãn NEEDS_REAL_IMAGE.
          </CardDescription>
        </div>
        <select
          className="rounded-md border bg-background px-3 py-1.5 text-xs font-medium"
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
        >
          <option value="ALL">Tất cả trạng thái</option>
          <option value="NEEDS_REAL_IMAGE">NEEDS_REAL_IMAGE (Cần thay ảnh thật)</option>
          <option value="LICENSED_STOCK">LICENSED_STOCK (Ảnh stock tạm)</option>
          <option value="VERIFIED_REAL">VERIFIED_REAL (Ảnh thật đã duyệt)</option>
        </select>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid gap-3 rounded-xl border bg-muted/40 p-4 sm:grid-cols-4">
          <select
            className="rounded-md border bg-background px-2.5 py-2 text-xs"
            value={selectedProdId}
            onChange={(e) => setSelectedProdId(e.target.value)}
          >
            <option value="">-- Chọn sản phẩm cần thay ảnh --</option>
            {(productsQuery.data?.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <Input
            type="file"
            accept=".jpg,.jpeg,.png,.webp"
            className="h-9 text-xs"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
          <Input
            placeholder="Nguồn ảnh (vd: UnoPizza Studio)"
            className="h-9 text-xs"
            value={source}
            onChange={(e) => setSource(e.target.value)}
          />
          <Button
            type="button"
            size="sm"
            className="h-9 gap-1.5 bg-[#D9362B] text-xs text-white hover:bg-[#B4271D]"
            disabled={uploadMutation.isPending}
            onClick={() => uploadMutation.mutate()}
          >
            <Upload className="size-3.5" />
            Tải ảnh thật lên
          </Button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((m) => (
            <div key={m.id} className="space-y-2 rounded-xl border p-3 text-xs">
              <div className="flex items-start justify-between gap-2">
                <strong className="line-clamp-1">
                  {prodNameById[m.product_id] ?? m.product_id}
                </strong>
                <Badge
                  className={
                    m.verification_status === "VERIFIED_REAL"
                      ? "bg-emerald-600 text-white"
                      : m.verification_status === "NEEDS_REAL_IMAGE"
                        ? "bg-red-600 text-white"
                        : "bg-amber-500 text-stone-950"
                  }
                >
                  {m.verification_status === "VERIFIED_REAL" && (
                    <CheckCircle2 className="mr-1 size-3" />
                  )}
                  {m.verification_status}
                </Badge>
              </div>
              <img
                src={m.url}
                alt={prodNameById[m.product_id] ?? "media"}
                className="h-28 w-full rounded-lg border bg-stone-100 object-cover"
              />
              <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                <span>
                  {m.source} · {m.media_type}
                </span>
                <button
                  type="button"
                  onClick={() => deleteMutation.mutate(m.id)}
                  className="text-red-600 hover:underline"
                >
                  Xóa
                </button>
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  )
}
