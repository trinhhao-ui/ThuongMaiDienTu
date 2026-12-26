import { Pencil, Plus, SlidersHorizontal, Trash2 } from "lucide-react"
import { useState } from "react"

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

  const [stockEdits, setStockEdits] = useState<Record<string, string>>({})
  const [editingProd, setEditingProd] = useState<ProductPublic | null>(null)
  const [editName, setEditName] = useState("")
  const [editPrice, setEditPrice] = useState("")
  const [editDesc, setEditDesc] = useState("")
  const [editWeight, setEditWeight] = useState("500")
  const [editImage, setEditImage] = useState("")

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
          <div className="flex items-end">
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
                  is_half_eligible: prodType === "INSTANT" ? prodHalf : false,
                })
                setProdName("")
                setProdDesc("")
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
                      {p.name}
                      {p.is_half_eligible && (
                        <Badge variant="secondary" className="ml-2 text-xs">
                          Half-and-Half
                        </Badge>
                      )}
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
              <Label>Đường dẫn ảnh (URL)</Label>
              <Input
                placeholder="/images/pizza-margherita.svg"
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
