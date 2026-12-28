import { Link } from "@tanstack/react-router"
import { PackagePlus, Pencil, Pizza } from "lucide-react"

import type { ProductPublic } from "@/client"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { formatVnd } from "@/lib/format"

export function InstantProductCard({
  product,
  storeOpen,
  onConfigure,
  isInternalRole = false,
  managePath = "/merchant",
}: {
  product: ProductPublic
  storeOpen: boolean
  onConfigure: (p: ProductPublic) => void
  isInternalRole?: boolean
  managePath?: "/admin" | "/merchant"
}) {
  return (
    <Card className="flex flex-col justify-between overflow-hidden pt-0">
      <div className="relative h-40 w-full overflow-hidden bg-muted/40">
        <img
          src={product.image_url || "/images/pizza-margherita.svg"}
          alt={product.name}
          className="h-full w-full object-cover transition-transform duration-300 hover:scale-105"
        />
        <Badge
          variant="outline"
          className="absolute top-2.5 left-2.5 border-orange-400 bg-background/90 text-orange-600 backdrop-blur"
        >
          AhaMove · Giao Ngay
        </Badge>
        {product.is_half_eligible && (
          <Badge
            variant="secondary"
            className="absolute top-2.5 right-2.5 bg-background/90 backdrop-blur"
          >
            Half-and-Half
          </Badge>
        )}
      </div>
      <CardHeader className="pb-3">
        <CardTitle className="text-lg">{product.name}</CardTitle>
        <CardDescription className="line-clamp-3">
          {product.description}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex items-center justify-between border-t pt-4">
        <span className="text-lg font-bold text-orange-600">
          {formatVnd(product.base_price)}
        </span>
        {isInternalRole ? (
          <Button
            size="sm"
            asChild
            className="gap-1.5 bg-[#3B261D] text-white hover:bg-[#2F1E16]"
          >
            <Link to={managePath}>
              <Pencil className="size-3.5" />
              Sửa / Đổi giá
            </Link>
          </Button>
        ) : (
          <Button
            size="sm"
            disabled={!storeOpen}
            className="gap-1.5 bg-orange-600 hover:bg-orange-700"
            onClick={() => onConfigure(product)}
          >
            <Pizza className="size-4" />
            {storeOpen ? "Tùy biến & Đặt" : "Bếp đóng cửa"}
          </Button>
        )}
      </CardContent>
    </Card>
  )
}

export function StandardProductCard({
  product,
  isAdding,
  onAdd,
  isInternalRole = false,
  managePath = "/merchant",
}: {
  product: ProductPublic
  isAdding: boolean
  onAdd: (id: string) => void
  isInternalRole?: boolean
  managePath?: "/admin" | "/merchant"
}) {
  const outOfStock = (product.stock_quantity ?? 0) <= 0
  return (
    <Card className="flex flex-col justify-between overflow-hidden pt-0">
      <div className="relative h-40 w-full overflow-hidden bg-muted/40">
        <img
          src={product.image_url || "/images/diy-kit.svg"}
          alt={product.name}
          className="h-full w-full object-cover transition-transform duration-300 hover:scale-105"
        />
        <Badge
          variant="outline"
          className="absolute top-2.5 left-2.5 border-blue-400 bg-background/90 text-blue-600 backdrop-blur"
        >
          GHN · DIY
        </Badge>
        <Badge
          variant={outOfStock ? "destructive" : "secondary"}
          className="absolute top-2.5 right-2.5 shadow-sm"
        >
          {outOfStock ? "Hết hàng" : `Kho: ${product.stock_quantity}`}
        </Badge>
      </div>
      <CardHeader className="pb-3">
        <CardTitle className="text-lg">{product.name}</CardTitle>
        <CardDescription className="line-clamp-3">
          {product.description}
        </CardDescription>
        <p className="text-xs text-muted-foreground">
          Khối lượng đóng gói: {product.weight_grams ?? 500}g
        </p>
      </CardHeader>
      <CardContent className="flex items-center justify-between border-t pt-4">
        <span className="text-lg font-bold text-blue-600">
          {formatVnd(product.base_price)}
        </span>
        {isInternalRole ? (
          <Button
            size="sm"
            asChild
            className="gap-1.5 bg-[#3B261D] text-white hover:bg-[#2F1E16]"
          >
            <Link to={managePath}>
              <Pencil className="size-3.5" />
              Sửa / Đổi giá
            </Link>
          </Button>
        ) : (
          <Button
            size="sm"
            variant="secondary"
            className="gap-1.5"
            disabled={outOfStock || isAdding}
            onClick={() => onAdd(product.id)}
          >
            <PackagePlus className="size-4" />
            Thêm Giỏ Nguyên Liệu
          </Button>
        )}
      </CardContent>
    </Card>
  )
}
