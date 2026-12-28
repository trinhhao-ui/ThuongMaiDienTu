import { useMutation } from "@tanstack/react-query"
import axios, { AxiosError } from "axios"
import {
  Loader2,
  Pencil,
  Plus,
  SlidersHorizontal,
  Trash2,
  Upload,
} from "lucide-react"
import { useRef, useState } from "react"
import { toast } from "sonner"

const apiBase = import.meta.env.VITE_API_URL || ""
function authHeaders() {
  const token = localStorage.getItem("access_token")
  return token ? { Authorization: `Bearer ${token}` } : {}
}

import type {
  FulfillmentType,
  ProductCreate,
  ProductPublic,
  ProductUpdate,
} from "@/client"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { formatVnd } from "@/lib/format"

interface MerchantMenuTabProps {
  products: ProductPublic[]
  isCreating: boolean
  pendingProductId: string | null
  onCreateProduct: (body: ProductCreate) => void
  onUpdateProduct: (productId: string, body: ProductUpdate) => void
  onDeleteProduct: (productId: string) => void
  onOpenModifiers: (product: ProductPublic) => void
}

export function MerchantMenuTab({
  products,
  isCreating,
  pendingProductId,
  onCreateProduct,
  onUpdateProduct,
  onDeleteProduct,
  onOpenModifiers,
}: MerchantMenuTabProps) {
  const [prodName, setProdName] = useState("")
  const [prodDesc, setProdDesc] = useState("")
  const [prodType, setProdType] = useState<FulfillmentType>("INSTANT")
  const [prodPrice, setProdPrice] = useState("180000")
  const [prodStock, setProdStock] = useState("20")
  const [prodWeight, setProdWeight] = useState("500")
  const [prodHalf, setProdHalf] = useState(true)
  const [prodImage, setProdImage] = useState("")
  const addFileRef = useRef<HTMLInputElement | null>(null)
  const editFileRef = useRef<HTMLInputElement | null>(null)

  const [stockEdits, setStockEdits] = useState<Record<string, string>>({})
  const [editingProd, setEditingProd] = useState<ProductPublic | null>(null)
  const [editName, setEditName] = useState("")
  const [editPrice, setEditPrice] = useState("")
  const [editDesc, setEditDesc] = useState("")
  const [editWeight, setEditWeight] = useState("500")
  const [editImage, setEditImage] = useState("")

  const uploadPhotoMutation = useMutation({
    mutationFn: async ({
      file,
      target,
    }: {
      file: File
      target: "add" | "edit"
    }) => {
      const form = new FormData()
      form.append("file", file)
      const res = await axios.post<{ image_url: string }>(
        `${apiBase}/api/v1/catalog/upload-product-image`,
        form,
        {
          headers: { ...authHeaders(), "Content-Type": "multipart/form-data" },
        },
      )
      return { image_url: res.data.image_url, target }
    },
    onSuccess: ({ image_url, target }) => {
      if (target === "add") {
        setProdImage(image_url)
      } else {
        setEditImage(image_url)
      }
      toast.success("Đã tải ảnh món ăn lên thành công!")
    },
    onError: (err) => {
      const detail =
        err instanceof AxiosError
          ? (err.response?.data as { detail?: string })?.detail
          : undefined
      toast.error(
        detail || "Không thể tải ảnh món ăn (chỉ hỗ trợ JPG/PNG/WebP ≤ 5MB)",
      )
    },
  })

  const openEditDialog = (p: ProductPublic) => {
    setEditingProd(p)
    setEditName(p.name)
    setEditPrice(String(p.base_price))
    setEditDesc(p.description ?? "")
    setEditWeight(String(p.weight_grams ?? 500))
    setEditImage(p.image_url ?? "")
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Plus className="size-4" />
            Thêm sản phẩm mới
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          <div>
            <Label>Tên món</Label>
            <Input
              placeholder="vd: Pizza Phô Mai Salami"
              value={prodName}
              onChange={(e) => setProdName(e.target.value)}
            />
          </div>
          <div>
            <Label>Mô tả (hỗ trợ tìm kiếm AI)</Label>
            <Input
              placeholder="Mô tả hương vị, độ cay, nguyên liệu..."
              value={prodDesc}
              onChange={(e) => setProdDesc(e.target.value)}
            />
          </div>
          <div>
            <Label>Loại giao hàng</Label>
            <select
              className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              value={prodType}
              onChange={(e) => setProdType(e.target.value as FulfillmentType)}
            >
              <option value="INSTANT">Pizza Tươi (INSTANT)</option>
              <option value="STANDARD">Nguyên Liệu / DIY (STANDARD)</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Giá bán (VND)</Label>
              <Input
                type="number"
                min={1000}
                value={prodPrice}
                onChange={(e) => setProdPrice(e.target.value)}
              />
            </div>
            <div>
              <Label>Khối lượng (g)</Label>
              <Input
                type="number"
                min={50}
                value={prodWeight}
                onChange={(e) => setProdWeight(e.target.value)}
              />
            </div>
          </div>
          {prodType === "STANDARD" ? (
            <div>
              <Label>Tồn kho ban đầu</Label>
              <Input
                type="number"
                min={0}
                value={prodStock}
                onChange={(e) => setProdStock(e.target.value)}
              />
            </div>
          ) : (
            <Label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={prodHalf}
                onCheckedChange={(v) => setProdHalf(Boolean(v))}
              />
              Cho phép ghép Half-and-Half
            </Label>
          )}
          <div className="md:col-span-2">
            <Label>Ảnh món ăn (tải từ máy tính)</Label>
            <div className="mt-1 flex flex-wrap items-center gap-3">
              <input
                ref={addFileRef}
                type="file"
                accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) {
                    uploadPhotoMutation.mutate({ file, target: "add" })
                  }
                  e.target.value = ""
                }}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5"
                disabled={uploadPhotoMutation.isPending}
                onClick={() => addFileRef.current?.click()}
              >
                {uploadPhotoMutation.isPending ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Upload className="size-4" />
                )}
                {prodImage ? "Thay ảnh khác" : "Tải ảnh món ăn lên"}
              </Button>
              {prodImage && (
                <img
                  src={prodImage}
                  alt="Xem trước ảnh món"
                  className="h-11 w-16 rounded-md border object-cover"
                />
              )}
              <Input
                className="min-w-[200px] flex-1"
                placeholder="Hoặc dán đường dẫn ảnh..."
                value={prodImage}
                onChange={(e) => setProdImage(e.target.value)}
              />
            </div>
          </div>
          <div className="flex items-end md:col-span-2">
            <Button
              className="w-full bg-orange-600 hover:bg-orange-700"
              disabled={!prodName.trim() || isCreating}
              onClick={() => {
                onCreateProduct({
                  name: prodName.trim(),
                  description: prodDesc.trim() || null,
                  fulfillment_type: prodType,
                  base_price: Math.max(1000, Number(prodPrice) || 1000),
                  weight_grams: Math.max(50, Number(prodWeight) || 500),
                  stock_quantity:
                    prodType === "STANDARD"
                      ? Math.max(0, Number(prodStock) || 0)
                      : null,
                  image_url: prodImage.trim() || null,
                  is_half_eligible: prodType === "INSTANT" ? prodHalf : false,
                })
                setProdName("")
                setProdDesc("")
                setProdImage("")
              }}
            >
              Lưu sản phẩm
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className="w-full min-w-0">
        <CardContent className="w-full min-w-0 overflow-x-auto pt-6">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Tên sản phẩm</TableHead>
                <TableHead>Loại</TableHead>
                <TableHead>Giá gốc</TableHead>
                <TableHead>Tồn kho</TableHead>
                <TableHead>Trạng thái</TableHead>
                <TableHead className="text-right">Quản lý</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {products.map((p) => {
                const stockVal =
                  stockEdits[p.id] ?? String(p.stock_quantity ?? 0)
                const rowBusy = pendingProductId === p.id
                return (
                  <TableRow key={p.id}>
                    <TableCell className="font-medium">
                      <div className="flex items-center gap-2.5">
                        <img
                          src={p.image_url || "/images/hero-pizza.jpg"}
                          alt={p.name}
                          className="h-10 w-14 shrink-0 rounded-md border object-cover"
                        />
                        <div>
                          <div>{p.name}</div>
                          {p.is_half_eligible && (
                            <Badge variant="secondary" className="mt-0.5 text-[10px]">
                              Half-and-Half
                            </Badge>
                          )}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{p.fulfillment_type}</Badge>
                    </TableCell>
                    <TableCell>{formatVnd(p.base_price)}</TableCell>
                    <TableCell>
                      {p.fulfillment_type === "STANDARD" ? (
                        <div className="flex items-center gap-1.5">
                          <Input
                            type="number"
                            min={0}
                            className="h-8 w-20"
                            value={stockVal}
                            onChange={(e) =>
                              setStockEdits((prev) => ({
                                ...prev,
                                [p.id]: e.target.value,
                              }))
                            }
                          />
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-8"
                            disabled={rowBusy}
                            onClick={() =>
                              onUpdateProduct(p.id, {
                                stock_quantity: Math.max(
                                  0,
                                  Number(stockVal) || 0,
                                ),
                              })
                            }
                          >
                            Lưu
                          </Button>
                        </div>
                      ) : (
                        "N/A (Tươi)"
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant={p.is_active ? "default" : "secondary"}>
                        {p.is_active ? "Đang bán" : "Tạm ẩn"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          className="gap-1"
                          onClick={() => openEditDialog(p)}
                        >
                          <Pencil className="size-3.5" />
                          Sửa
                        </Button>
                        {p.fulfillment_type === "INSTANT" && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="gap-1"
                            onClick={() => onOpenModifiers(p)}
                          >
                            <SlidersHorizontal className="size-3.5" />
                            Modifiers
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={rowBusy}
                          onClick={() =>
                            onUpdateProduct(p.id, { is_active: !p.is_active })
                          }
                        >
                          {p.is_active ? "Ẩn món" : "Mở bán"}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Xóa ${p.name}`}
                          className="text-destructive hover:text-destructive"
                          disabled={rowBusy}
                          onClick={() => {
                            if (
                              window.confirm(
                                `Xác nhận xóa sản phẩm "${p.name}"?`,
                              )
                            ) {
                              onDeleteProduct(p.id)
                            }
                          }}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog
        open={Boolean(editingProd)}
        onOpenChange={(o) => !o && setEditingProd(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Chỉnh sửa sản phẩm</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Tên sản phẩm</Label>
              <Input
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Giá bán (VND)</Label>
                <Input
                  type="number"
                  min={1000}
                  value={editPrice}
                  onChange={(e) => setEditPrice(e.target.value)}
                />
              </div>
              <div>
                <Label>Khối lượng (g)</Label>
                <Input
                  type="number"
                  min={50}
                  value={editWeight}
                  onChange={(e) => setEditWeight(e.target.value)}
                />
              </div>
            </div>
            <div>
              <Label>Mô tả</Label>
              <Input
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
              />
            </div>
            <div>
              <Label>Ảnh món ăn</Label>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <input
                  ref={editFileRef}
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (file) {
                      uploadPhotoMutation.mutate({ file, target: "edit" })
                    }
                    e.target.value = ""
                  }}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="gap-1.5"
                  disabled={uploadPhotoMutation.isPending}
                  onClick={() => editFileRef.current?.click()}
                >
                  {uploadPhotoMutation.isPending ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Upload className="size-3.5" />
                  )}
                  Tải ảnh mới từ máy
                </Button>
                {editImage && (
                  <img
                    src={editImage}
                    alt="Xem trước"
                    className="h-10 w-14 rounded border object-cover"
                  />
                )}
              </div>
              <Input
                className="mt-2"
                placeholder="/images/menu/pepperoni.jpg"
                value={editImage}
                onChange={(e) => setEditImage(e.target.value)}
              />
            </div>
            <Button
              className="w-full bg-orange-600 hover:bg-orange-700"
              disabled={
                !editName.trim() || pendingProductId === editingProd?.id
              }
              onClick={() => {
                if (!editingProd) return
                onUpdateProduct(editingProd.id, {
                  name: editName.trim(),
                  base_price: Math.max(1000, Number(editPrice) || 1000),
                  description: editDesc.trim() || null,
                  weight_grams: Math.max(50, Number(editWeight) || 500),
                  image_url: editImage.trim() || null,
                })
                setEditingProd(null)
              }}
            >
              Lưu thay đổi
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
