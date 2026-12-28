import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Eye, EyeOff, Flame, Search, Sparkles } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import { CatalogService, type ProductUpdate } from "@/client"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { getCategoryLabel, PRODUCT_CATEGORIES } from "@/lib/categories"
import { formatVnd } from "@/lib/format"

export function AdminProductsTab() {
  const queryClient = useQueryClient()
  const [searchText, setSearchText] = useState("")
  const [category, setCategory] = useState("")

  const productsQuery = useQuery({
    queryKey: ["admin-products", searchText, category],
    queryFn: async () =>
      (
        await CatalogService.adminListProducts({
          query: {
            q: searchText.trim() || undefined,
            category: category || undefined,
            limit: 200,
          },
        })
      ).data,
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: ProductUpdate }) =>
      CatalogService.adminUpdateProduct({
        path: { product_id: id },
        body,
      }),
    onSuccess: () => {
      toast.success("Đã cập nhật sản phẩm!")
      queryClient.invalidateQueries({ queryKey: ["admin-products"] })
      queryClient.invalidateQueries({ queryKey: ["public-products"] })
    },
    onError: () => toast.error("Không thể cập nhật sản phẩm"),
  })

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
          <Input
            className="pl-9"
            placeholder="Tìm sản phẩm theo tên..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />
        </div>
        <select
          className="rounded-md border bg-background px-3 py-2 text-sm"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          <option value="">Tất cả danh mục</option>
          {PRODUCT_CATEGORIES.map((c) => (
            <option key={c.key} value={c.key}>
              {c.label}
            </option>
          ))}
        </select>
      </div>

      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-muted/40 text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Sản phẩm</th>
                  <th className="px-4 py-3">Danh mục</th>
                  <th className="px-4 py-3">Cửa hàng</th>
                  <th className="px-4 py-3 text-right">Giá bán</th>
                  <th className="px-4 py-3 text-right">Đã bán</th>
                  <th className="px-4 py-3 text-right">Hành động</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {(productsQuery.data?.data ?? []).map((p) => (
                  <tr key={p.id} className="hover:bg-muted/20">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <img
                          src={p.image_url || "/images/pizza-margherita.svg"}
                          alt={p.name}
                          className="size-10 rounded-md object-cover"
                        />
                        <div>
                          <p className="font-semibold">{p.name}</p>
                          <div className="mt-0.5 flex gap-1">
                            {!p.is_active && (
                              <Badge variant="destructive" className="text-[10px]">
                                Đang ẩn
                              </Badge>
                            )}
                            {p.is_featured && (
                              <Badge className="bg-orange-500 text-[10px] text-white">
                                Nổi bật
                              </Badge>
                            )}
                            {p.is_new && (
                              <Badge className="bg-amber-400 text-[10px] text-stone-950">
                                Mới
                              </Badge>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {getCategoryLabel(p.category)}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      {p.store_name}
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-red-600">
                      {formatVnd(p.base_price)}
                    </td>
                    <td className="px-4 py-3 text-right text-xs">
                      {p.sold_count ?? 0}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-1">
                        <Button
                          size="sm"
                          variant={p.is_featured ? "default" : "outline"}
                          className="h-7 px-2 text-xs"
                          title="Đánh dấu nổi bật"
                          onClick={() =>
                            updateMutation.mutate({
                              id: p.id,
                              body: { is_featured: !p.is_featured },
                            })
                          }
                        >
                          <Flame className="size-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant={p.is_new ? "default" : "outline"}
                          className="h-7 px-2 text-xs"
                          title="Đánh dấu món mới"
                          onClick={() =>
                            updateMutation.mutate({
                              id: p.id,
                              body: { is_new: !p.is_new },
                            })
                          }
                        >
                          <Sparkles className="size-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-xs"
                          title={p.is_active ? "Ẩn sản phẩm" : "Hiện sản phẩm"}
                          onClick={() =>
                            updateMutation.mutate({
                              id: p.id,
                              body: { is_active: !p.is_active },
                            })
                          }
                        >
                          {p.is_active ? (
                            <Eye className="size-3.5 text-emerald-600" />
                          ) : (
                            <EyeOff className="size-3.5 text-destructive" />
                          )}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
