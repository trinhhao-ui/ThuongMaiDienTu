import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { AxiosError } from "axios"
import { PackagePlus, Pizza, Sparkles } from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { toast } from "sonner"

import {
  AiSearchService,
  CartsService,
  CatalogService,
  type ProductPublic,
} from "@/client"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { formatVnd } from "@/lib/format"

interface PizzaConfiguratorModalProps {
  product: ProductPublic | null
  halfCandidates: ProductPublic[]
  onClose: () => void
}

export function PizzaConfiguratorModal({
  product,
  halfCandidates,
  onClose,
}: PizzaConfiguratorModalProps) {
  const queryClient = useQueryClient()
  const [isHalfMode, setIsHalfMode] = useState(false)
  const [secondHalfId, setSecondHalfId] = useState<string>("")
  const [selectedModifiers, setSelectedModifiers] = useState<
    Record<string, string[]>
  >({})
  const [quantity, setQuantity] = useState(1)
  const [storeConflictMsg, setStoreConflictMsg] = useState<string | null>(null)

  const detailQuery = useQuery({
    queryKey: ["product-detail", product?.id],
    queryFn: async () =>
      (
        await CatalogService.getProductDetail({
          path: { product_id: product!.id },
        })
      ).data,
    enabled: Boolean(product?.id),
  })

  const crossSellQuery = useQuery({
    queryKey: ["cross-sell", product?.id],
    queryFn: async () =>
      (
        await AiSearchService.searchProductCrossSell({
          path: { product_id: product!.id },
          query: { limit: 3 },
        })
      ).data,
    enabled: Boolean(product?.id),
  })

  // Initialize default required selections once detail loads
  useEffect(() => {
    if (!detailQuery.data) return
    const defaults: Record<string, string[]> = {}
    for (const grp of detailQuery.data.modifier_groups ?? []) {
      if (grp.is_required && grp.modifiers && grp.modifiers.length > 0) {
        const firstAvail = grp.modifiers.find((m) => m.is_available)
        if (firstAvail) defaults[grp.id] = [firstAvail.id]
      } else {
        defaults[grp.id] = []
      }
    }
    setSelectedModifiers(defaults)
    setIsHalfMode(false)
    setSecondHalfId("")
    setQuantity(1)
    setStoreConflictMsg(null)
  }, [detailQuery.data])

  const eligibleSecondHalves = useMemo(
    () =>
      halfCandidates.filter(
        (p) =>
          p.id !== product?.id &&
          p.fulfillment_type === "INSTANT" &&
          p.is_half_eligible,
      ),
    [halfCandidates, product?.id],
  )

  const selectedSecondHalf = eligibleSecondHalves.find(
    (p) => p.id === secondHalfId,
  )

  const allSelectedModifierIds = useMemo(
    () => Object.values(selectedModifiers).flat(),
    [selectedModifiers],
  )

  const liveUnitPrice = useMemo(() => {
    if (!product) return 0
    const base =
      isHalfMode && selectedSecondHalf
        ? Math.max(product.base_price, selectedSecondHalf.base_price)
        : product.base_price
    let modSum = 0
    for (const grp of detailQuery.data?.modifier_groups ?? []) {
      const picked = selectedModifiers[grp.id] ?? []
      for (const m of grp.modifiers ?? []) {
        if (picked.includes(m.id)) {
          modSum += m.price_delta
        }
      }
    }
    return base + modSum
  }, [
    product,
    isHalfMode,
    selectedSecondHalf,
    detailQuery.data,
    selectedModifiers,
  ])

  const addMutation = useMutation({
    mutationFn: (replaceCart: boolean) =>
      CartsService.addCartItem({
        body: {
          product_id: product!.id,
          second_half_product_id:
            isHalfMode && secondHalfId ? secondHalfId : null,
          quantity,
          selected_modifier_ids: allSelectedModifierIds,
          replace_cart: replaceCart,
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cart"] })
      toast.success("Đã thêm vào Giỏ Giao Ngay!")
      setStoreConflictMsg(null)
      onClose()
    },
    onError: (err) => {
      if (err instanceof AxiosError && err.response?.status === 400) {
        const detail = String(
          (err.response.data as { detail?: string })?.detail ??
            "Lỗi cấu hình bánh",
        )
        if (detail.includes("replace_cart")) {
          setStoreConflictMsg(detail)
          return
        }
        toast.error(detail)
      } else {
        toast.error("Không thể thêm vào giỏ hàng")
      }
    },
  })

  const addCrossSellMutation = useMutation({
    mutationFn: (standardProductId: string) =>
      CartsService.addCartItem({
        body: {
          product_id: standardProductId,
          quantity: 1,
          selected_modifier_ids: [],
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cart"] })
      toast.success("Đã thêm vào Giỏ Nguyên Liệu & DIY (STANDARD)!")
    },
    onError: () => toast.error("Không thể thêm sản phẩm gợi ý"),
  })

  const toggleModifier = (
    groupId: string,
    modifierId: string,
    maxSelect: number,
    isRequired: boolean,
  ) => {
    setSelectedModifiers((prev) => {
      const current = prev[groupId] ?? []
      if (maxSelect === 1) {
        if (!isRequired && current.includes(modifierId)) {
          return { ...prev, [groupId]: [] }
        }
        return { ...prev, [groupId]: [modifierId] }
      }
      if (current.includes(modifierId)) {
        return { ...prev, [groupId]: current.filter((id) => id !== modifierId) }
      }
      if (current.length >= maxSelect) {
        toast.info(`Nhóm này chỉ chọn tối đa ${maxSelect} mục`)
        return prev
      }
      return { ...prev, [groupId]: [...current, modifierId] }
    })
  }

  return (
    <Dialog open={Boolean(product)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        {product && (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Pizza className="size-5 text-orange-600" />
                {product.name}
              </DialogTitle>
              <DialogDescription>
                {product.description ||
                  "Tùy biến kích cỡ, đế bánh, topping và ghép Half-and-Half"}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-5 py-2">
              {/* Half-and-Half Section */}
              {product.is_half_eligible && eligibleSecondHalves.length > 0 && (
                <div className="rounded-lg border border-orange-200 bg-orange-50/50 p-3 dark:border-orange-900/50 dark:bg-orange-950/20">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="font-semibold text-sm">
                        Ghép Half-and-Half (2 nửa vị)
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Giá nền = max(nửa 1, nửa 2) + tổng giá tùy chọn
                      </p>
                    </div>
                    <Checkbox
                      checked={isHalfMode}
                      onCheckedChange={(v) => {
                        setIsHalfMode(Boolean(v))
                        if (!v) setSecondHalfId("")
                      }}
                    />
                  </div>
                  {isHalfMode && (
                    <div className="mt-3">
                      <Label className="text-xs">Chọn vị nửa bánh thứ 2</Label>
                      <select
                        className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-sm"
                        value={secondHalfId}
                        onChange={(e) => setSecondHalfId(e.target.value)}
                      >
                        <option value="">-- Chọn vị ghép --</option>
                        {eligibleSecondHalves.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({formatVnd(p.base_price)})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}

              {/* Modifier Groups */}
              {(detailQuery.data?.modifier_groups ?? []).map((grp) => (
                <div key={grp.id} className="space-y-2 rounded-lg border p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-sm">{grp.name}</span>
                    <Badge variant={grp.is_required ? "default" : "secondary"}>
                      {grp.is_required
                        ? `Bắt buộc (${grp.min_select}-${grp.max_select})`
                        : `Tối đa ${grp.max_select}`}
                    </Badge>
                  </div>
                  <div className="space-y-2">
                    {(grp.modifiers ?? []).map((mod) => {
                      const checked = (
                        selectedModifiers[grp.id] ?? []
                      ).includes(mod.id)
                      return (
                        <label
                          key={mod.id}
                          className="flex cursor-pointer items-center justify-between rounded-md border px-3 py-2 text-sm hover:bg-muted/50"
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type={
                                grp.max_select === 1 && grp.is_required
                                  ? "radio"
                                  : "checkbox"
                              }
                              name={grp.id}
                              disabled={!mod.is_available}
                              checked={checked}
                              onChange={() =>
                                toggleModifier(
                                  grp.id,
                                  mod.id,
                                  grp.max_select ?? 1,
                                  Boolean(grp.is_required),
                                )
                              }
                            />
                            <span
                              className={
                                !mod.is_available
                                  ? "line-through text-muted-foreground"
                                  : ""
                              }
                            >
                              {mod.name}
                            </span>
                          </div>
                          <span className="text-xs font-medium text-muted-foreground">
                            {mod.price_delta > 0
                              ? `+${formatVnd(mod.price_delta)}`
                              : "Miễn phí"}
                          </span>
                        </label>
                      )
                    })}
                  </div>
                </div>
              ))}

              {/* Store conflict warning */}
              {storeConflictMsg && (
                <div className="rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                  <p>{storeConflictMsg}</p>
                  <Button
                    size="sm"
                    variant="destructive"
                    className="mt-2"
                    onClick={() => addMutation.mutate(true)}
                  >
                    Xóa giỏ quán cũ & thêm bánh này
                  </Button>
                </div>
              )}

              {/* Quantity & Add to INSTANT Cart */}
              <div className="flex items-center justify-between gap-4 border-t pt-4">
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  >
                    -
                  </Button>
                  <span className="w-8 text-center font-semibold">
                    {quantity}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setQuantity((q) => q + 1)}
                  >
                    +
                  </Button>
                </div>
                <Button
                  className="flex-1 bg-orange-600 hover:bg-orange-700"
                  disabled={
                    addMutation.isPending || (isHalfMode && !secondHalfId)
                  }
                  onClick={() => addMutation.mutate(false)}
                >
                  {isHalfMode && !secondHalfId
                    ? "Vui lòng chọn vị nửa thứ 2"
                    : `Thêm vào Giỏ Giao Ngay · ${formatVnd(liveUnitPrice * quantity)}`}
                </Button>
              </div>

              {/* AI Cross-sell widget (STANDARD items -> pushes into STANDARD cart) */}
              {crossSellQuery.data && crossSellQuery.data.data.length > 0 && (
                <div className="rounded-lg border border-blue-200 bg-blue-50/40 p-3 dark:border-blue-900/50 dark:bg-blue-950/20">
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-blue-700 dark:text-blue-300">
                    <Sparkles className="size-3.5" />
                    Mua kèm Nguyên Liệu & Xốt từ quán này (vào Giỏ Nguyên Liệu)
                  </div>
                  <div className="space-y-2">
                    {crossSellQuery.data.data.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 rounded-md border bg-background p-2 text-xs"
                      >
                        <div>
                          <p className="font-medium">{item.name}</p>
                          <p className="text-muted-foreground">
                            {formatVnd(item.base_price)} · Còn{" "}
                            {item.stock_quantity}
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="secondary"
                          className="gap-1"
                          disabled={addCrossSellMutation.isPending}
                          onClick={() => addCrossSellMutation.mutate(item.id)}
                        >
                          <PackagePlus className="size-3.5" />
                          Giỏ Nguyên Liệu
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
