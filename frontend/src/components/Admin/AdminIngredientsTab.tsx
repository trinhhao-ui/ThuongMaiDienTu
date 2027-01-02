import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { AxiosError } from "axios"
import {
  CheckCircle2,
  Eye,
  ImagePlus,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  Upload,
} from "lucide-react"
import { useRef, useState } from "react"
import { toast } from "sonner"

import {
  IngredientThumb,
  LivePizzaCanvas,
} from "@/components/PizzaBuilder/LivePizzaCanvas"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { formatVnd } from "@/lib/format"
import {
  createIngredient,
  deleteIngredient,
  fetchIngredients,
  type IngredientCategory,
  type IngredientItem,
  updateIngredient,
  uploadIngredientImage,
} from "@/lib/pizzaBuilderApi"

type GroupFilter = "ALL" | "CRUST" | "SAUCE" | "CHEESE" | "TOPPING"

const CATEGORY_LABELS: Record<IngredientCategory, string> = {
  CRUST: "A. Đế bánh",
  SAUCE: "B. Nước sốt",
  CHEESE: "C. Phô mai",
  MEAT: "D. Topping Thịt",
  VEGGIE: "D. Topping Rau củ",
}

const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"])
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024

export function AdminIngredientsTab() {
  const queryClient = useQueryClient()
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const [groupFilter, setGroupFilter] = useState<GroupFilter>("ALL")
  const [editingId, setEditingId] = useState<string | null>(null)

  const [name, setName] = useState("")
  const [category, setCategory] = useState<IngredientCategory>("MEAT")
  const [price, setPrice] = useState("25000")
  const [imageUrl, setImageUrl] = useState("")
  const [layerImageUrl, setLayerImageUrl] = useState("")
  const [description, setDescription] = useState("")
  const [isAvailable, setIsAvailable] = useState(true)
  const [removeBg, setRemoveBg] = useState(true)
  const [uploadMeta, setUploadMeta] = useState<string | null>(null)

  const ingredientsQuery = useQuery({
    queryKey: ["admin-builder-ingredients"],
    queryFn: () => fetchIngredients(true),
  })

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ["admin-builder-ingredients"] })
    queryClient.invalidateQueries({ queryKey: ["ingredients"] })
  }

  const uploadMutation = useMutation({
    mutationFn: (file: File) => uploadIngredientImage(file, category, removeBg),
    onSuccess: (res) => {
      setImageUrl(res.image_url)
      setLayerImageUrl(res.layer_image_url)
      setUploadMeta(
        `${res.format} · ${res.width}×${res.height}px · ${(res.size_bytes / 1024).toFixed(0)} KB`,
      )
      toast.success(
        "Tải ảnh & tạo lớp PNG trong suốt thành công! Xem trước trên bánh rồi bấm Lưu.",
      )
    },
    onError: (err) => {
      const detail =
        err instanceof AxiosError
          ? (err.response?.data as { detail?: string })?.detail
          : undefined
      toast.error(detail || "Tải ảnh thất bại. Vui lòng kiểm tra định dạng & dung lượng.")
    },
  })

  const createMutation = useMutation({
    mutationFn: () => {
      const slug =
        name
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/[^a-z0-9]+/g, "_")
          .replace(/^_|_$/g, "")
          .slice(0, 48) || "custom_topping"
      return createIngredient({
        name: name.trim(),
        category,
        price: Math.max(0, Number(price) || 0),
        visual_key: slug,
        color_hex: "#C84B2E",
        image_url: imageUrl.trim() || null,
        layer_image_url: layerImageUrl.trim() || null,
        description: description.trim() || null,
        is_available: isAvailable,
        sort_order: 100,
      })
    },
    onSuccess: () => {
      invalidateAll()
      toast.success(
        "Đã lưu nguyên liệu & hình ảnh mới — tự động hiển thị trên Pizza Builder!",
      )
      resetForm()
    },
    onError: () => toast.error("Không thể lưu nguyên liệu mới"),
  })

  const updateMutation = useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string
      payload: Partial<{
        name: string
        category: IngredientCategory
        price: number
        image_url: string | null
        layer_image_url: string | null
        description: string | null
        is_available: boolean
      }>
    }) => updateIngredient(id, payload),
    onSuccess: () => {
      invalidateAll()
      toast.success("Đã cập nhật hình ảnh & nguyên liệu — đồng bộ sang Pizza Builder!")
      resetForm()
    },
    onError: () => toast.error("Không thể cập nhật nguyên liệu"),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteIngredient(id),
    onSuccess: () => {
      invalidateAll()
      toast.success("Đã xóa nguyên liệu & hình ảnh khỏi danh sách")
    },
    onError: () => toast.error("Không thể xóa nguyên liệu"),
  })

  const resetForm = () => {
    setEditingId(null)
    setName("")
    setCategory("MEAT")
    setPrice("25000")
    setImageUrl("")
    setLayerImageUrl("")
    setDescription("")
    setIsAvailable(true)
    setUploadMeta(null)
    if (fileInputRef.current) {
      fileInputRef.current.value = ""
    }
  }

  const startEdit = (ing: IngredientItem) => {
    setEditingId(ing.id)
    setName(ing.name)
    setCategory(ing.category)
    setPrice(String(ing.price))
    setImageUrl(ing.image_url || "")
    setLayerImageUrl(ing.layer_image_url || "")
    setDescription(ing.description || "")
    setIsAvailable(ing.is_available)
    setUploadMeta(null)
    window.scrollTo({ top: 0, behavior: "smooth" })
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    if (!ALLOWED_TYPES.has(file.type)) {
      toast.error(
        "Định dạng không hợp lệ! Chỉ chấp nhận ảnh JPG, JPEG, PNG hoặc WebP.",
      )
      e.target.value = ""
      return
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      toast.error("Ảnh vượt quá dung lượng tối đa 5 MB. Vui lòng chọn ảnh nhẹ hơn.")
      e.target.value = ""
      return
    }
    uploadMutation.mutate(file)
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) {
      toast.warning("Vui lòng nhập tên hình ảnh / nguyên liệu")
      return
    }
    if (editingId) {
      updateMutation.mutate({
        id: editingId,
        payload: {
          name: name.trim(),
          category,
          price: Math.max(0, Number(price) || 0),
          image_url: imageUrl.trim() || null,
          layer_image_url: layerImageUrl.trim() || null,
          description: description.trim() || null,
          is_available: isAvailable,
        },
      })
    } else {
      createMutation.mutate()
    }
  }

  const allRows = ingredientsQuery.data?.data ?? []
  const filteredRows = allRows.filter((r) => {
    if (groupFilter === "ALL") return true
    if (groupFilter === "TOPPING") {
      return r.category === "MEAT" || r.category === "VEGGIE"
    }
    return r.category === groupFilter
  })

  // Live preview props so Admin/Staff can inspect the uploaded image directly on the pizza BEFORE saving!
  const previewToppings =
    (category === "MEAT" || category === "VEGGIE") && (layerImageUrl || imageUrl)
      ? [
          {
            id: "preview-item",
            name: name || "Topping mới",
            category,
            price: Number(price) || 0,
            visual_key: "custom_preview",
            color_hex: "#C84B2E",
            image_url: imageUrl || null,
            layer_image_url: layerImageUrl || imageUrl || null,
          },
        ]
      : []

  return (
    <div className="space-y-6">
      {/* UPLOAD & LIVE PREVIEW STUDIO */}
      <Card className="border-[#E6D8C5] bg-[#FFFDF9]">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 font-serif text-xl text-[#2F1E16]">
                <ImagePlus className="size-5 text-[#C84B2E]" />
                {editingId
                  ? "Chỉnh sửa & Thay thế Hình ảnh Pizza"
                  : "Quản lý Hình ảnh Pizza — Tải ảnh Đế, Sốt, Phô mai & Topping"}
              </CardTitle>
              <CardDescription className="mt-1">
                Chỉ Admin &amp; Nhân viên được quyền tải, thay thế hoặc tắt hình ảnh.
                Ảnh hợp lệ (JPG, JPEG, PNG, WebP ≤ 5 MB) sẽ tự động tạo thumbnail &amp;
                lớp PNG trong suốt và đồng bộ tức thì sang Pizza Builder.
              </CardDescription>
            </div>
            {editingId && (
              <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100">
                Đang sửa nguyên liệu
              </Badge>
            )}
          </div>
        </CardHeader>

        <CardContent>
          <div className="grid gap-6 lg:grid-cols-[1.25fr_0.75fr]">
            {/* Left: Upload + Metadata Form */}
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label className="text-xs font-semibold">
                    Tên hình ảnh / nguyên liệu *
                  </Label>
                  <Input
                    placeholder="vd: Cà chua bi hữu cơ, Đế phô mai đặc biệt..."
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="mt-1 bg-white"
                  />
                </div>

                <div>
                  <Label className="text-xs font-semibold">
                    Phân loại tài nguyên
                  </Label>
                  <select
                    className="mt-1 h-9 w-full rounded-md border border-[#E6D8C5] bg-white px-2.5 text-sm"
                    value={category}
                    onChange={(e) =>
                      setCategory(e.target.value as IngredientCategory)
                    }
                  >
                    <option value="CRUST">A. Đế bánh (Crust)</option>
                    <option value="SAUCE">B. Nước sốt (Sauce)</option>
                    <option value="CHEESE">C. Phô mai (Cheese)</option>
                    <option value="MEAT">D. Topping Thịt &amp; Hải sản</option>
                    <option value="VEGGIE">D. Topping Rau củ &amp; Thảo mộc</option>
                  </select>
                </div>

                <div>
                  <Label className="text-xs font-semibold">
                    Giá phụ thu (VND)
                  </Label>
                  <Input
                    type="number"
                    min={0}
                    step={1000}
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    className="mt-1 bg-white"
                  />
                </div>

                <div>
                  <Label className="text-xs font-semibold">Mô tả ngắn</Label>
                  <Input
                    placeholder="Mô tả hương vị hiển thị cho khách..."
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="mt-1 bg-white"
                  />
                </div>
              </div>

              {/* Upload Box */}
              <div className="rounded-xl border-2 border-dashed border-[#DEC9AE] bg-[#FAF4EA] p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-[#2F1E16]">
                      Tải ảnh chụp thật lên hệ thống
                    </p>
                    <p className="text-xs text-[#7A5C48]">
                      Hỗ trợ JPG, JPEG, PNG, WebP (tối đa 5 MB, ảnh chụp từ trên
                      xuống cho kết quả đẹp nhất).
                    </p>
                  </div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    disabled={uploadMutation.isPending}
                    onClick={() => fileInputRef.current?.click()}
                    className="gap-1.5 border-[#C84B2E] bg-white text-[#C84B2E] hover:bg-[#FFF4F0]"
                  >
                    {uploadMutation.isPending ? (
                      <>
                        <Loader2 className="size-4 animate-spin" />
                        Đang xử lý ảnh...
                      </>
                    ) : (
                      <>
                        <Upload className="size-4" />
                        {imageUrl ? "Thay thế ảnh khác" : "Chọn file ảnh"}
                      </>
                    )}
                  </Button>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-4 text-xs">
                  <Label className="flex cursor-pointer items-center gap-2 font-normal text-[#5C3D2E]">
                    <Checkbox
                      checked={removeBg}
                      onCheckedChange={(v) => setRemoveBg(Boolean(v))}
                    />
                    Tự động tách nền &amp; tạo lớp PNG trong suốt
                  </Label>

                  <Label className="flex cursor-pointer items-center gap-2 font-normal text-[#5C3D2E]">
                    <Checkbox
                      checked={isAvailable}
                      onCheckedChange={(v) => setIsAvailable(Boolean(v))}
                    />
                    Đang sử dụng (hiển thị ngay trên Pizza Builder)
                  </Label>
                </div>

                {uploadMeta && (
                  <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                    <CheckCircle2 className="size-3.5" />
                    Ảnh hợp lệ: {uploadMeta}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="submit"
                  disabled={
                    createMutation.isPending ||
                    updateMutation.isPending ||
                    uploadMutation.isPending
                  }
                  className="gap-1.5 bg-[#C84B2E] text-white hover:bg-[#AA3920]"
                >
                  <Plus className="size-4" />
                  {editingId ? "Lưu thay đổi hình ảnh" : "Lưu & Thêm vào Pizza Builder"}
                </Button>
                {editingId && (
                  <Button type="button" variant="outline" onClick={resetForm}>
                    Hủy chỉnh sửa
                  </Button>
                )}
              </div>
            </form>

            {/* Right: Live Preview BEFORE Saving */}
            <div className="flex flex-col items-center justify-center rounded-xl border border-[#E6D8C5] bg-[#FAF4EA] p-4 text-center">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#9A5B36]">
                <Eye className="size-3.5" />
                Xem trước trực tiếp trên Pizza
              </div>
              <div className="w-full max-w-[230px]">
                <LivePizzaCanvas
                  size="M"
                  crustKey="original_crust"
                  crustLayerUrl={
                    category === "CRUST" && (layerImageUrl || imageUrl)
                      ? layerImageUrl || imageUrl
                      : null
                  }
                  sauceKey={category === "CRUST" ? null : "tomato_sauce"}
                  sauceLayerUrl={
                    category === "SAUCE" && (layerImageUrl || imageUrl)
                      ? layerImageUrl || imageUrl
                      : null
                  }
                  cheeseKey={category === "CRUST" ? null : "mozzarella"}
                  cheeseLayerUrl={
                    category === "CHEESE" && (layerImageUrl || imageUrl)
                      ? layerImageUrl || imageUrl
                      : null
                  }
                  toppings={previewToppings}
                  compact
                />
              </div>
              <p className="mt-2 text-[11px] text-[#7A5C48]">
                {imageUrl
                  ? "Hình ảnh đã sẵn sàng ghép lên mặt bánh. Nhấn Lưu để áp dụng ngay."
                  : "Chọn ảnh để xem trước vị trí hiển thị trực tiếp trên mặt bánh."}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 4-GROUP FILTER BAR (A. Đế bánh | B. Nước sốt | C. Phô mai | D. Topping) */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            ["ALL", `Tất cả (${allRows.length})`],
            [
              "CRUST",
              `A. Đế bánh (${allRows.filter((r) => r.category === "CRUST").length})`,
            ],
            [
              "SAUCE",
              `B. Nước sốt (${allRows.filter((r) => r.category === "SAUCE").length})`,
            ],
            [
              "CHEESE",
              `C. Phô mai (${allRows.filter((r) => r.category === "CHEESE").length})`,
            ],
            [
              "TOPPING",
              `D. Topping (${allRows.filter((r) => r.category === "MEAT" || r.category === "VEGGIE").length})`,
            ],
          ] as [GroupFilter, string][]
        ).map(([key, label]) => (
          <Button
            key={key}
            size="sm"
            variant={groupFilter === key ? "default" : "outline"}
            onClick={() => setGroupFilter(key)}
            className={
              groupFilter === key ? "bg-[#C84B2E] text-white" : "bg-white"
            }
          >
            {label}
          </Button>
        ))}
      </div>

      {/* ASSET LIBRARY GRID */}
      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        {filteredRows.map((ing) => (
          <Card
            key={ing.id}
            className="flex items-center justify-between border-[#E6D8C5] bg-white p-4"
          >
            <div className="flex min-w-0 items-center gap-3">
              <IngredientThumb
                visualKey={ing.visual_key}
                imageUrl={ing.image_url}
                name={ing.name}
              />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-[#2F1E16]">
                  {ing.name}
                </p>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                  <Badge variant="outline" className="text-[10px]">
                    {CATEGORY_LABELS[ing.category]}
                  </Badge>
                  <span className="text-xs font-bold text-[#C84B2E]">
                    {ing.price > 0 ? `+${formatVnd(ing.price)}` : "Miễn phí"}
                  </span>
                  <Badge
                    variant={ing.is_available ? "default" : "secondary"}
                    className={
                      ing.is_available
                        ? "bg-emerald-600 text-[10px] text-white"
                        : "text-[10px]"
                    }
                  >
                    {ing.is_available ? "Đang dùng" : "Ngừng dùng"}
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
                  updateMutation.mutate({
                    id: ing.id,
                    payload: { is_available: !ing.is_available },
                  })
                }
              >
                {ing.is_available ? "Tắt" : "Bật"}
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className="size-7"
                aria-label={`Sửa & thay ảnh ${ing.name}`}
                onClick={() => startEdit(ing)}
              >
                <Pencil className="size-3.5" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className="size-7 text-muted-foreground hover:text-destructive"
                aria-label={`Xóa ${ing.name}`}
                onClick={() => deleteMutation.mutate(ing.id)}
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
