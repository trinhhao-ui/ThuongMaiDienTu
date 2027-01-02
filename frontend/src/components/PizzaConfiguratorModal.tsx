import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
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
import { QueryErrorState } from "@/components/Common/QueryState"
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
import { Skeleton } from "@/components/ui/skeleton"
import { useBranch } from "@/contexts/BranchContext"
import { isLoggedIn } from "@/hooks/useAuth"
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
  const navigate = useNavigate()
  const { selectedBranch } = useBranch()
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

  // Reset modal state whenever product changes or detail loads
  useEffect(() => {
    setIsHalfMode(false)
    setSecondHalfId("")
    setQuantity(1)
    setStoreConflictMsg(null)
    if (!detailQuery.data) {
      setSelectedModifiers({})
      return
    }
    const defaults: Record<string, string[]> = {}
    for (const grp of detailQuery.data.modifier_groups ?? []) {
      if (grp.is_required && grp.modifiers && grp.modifiers.length > 0) {
        const minNeed = Math.max(1, grp.min_select ?? 1)
        const availIds = grp.modifiers
          .filter((m) => m.is_available)
          .slice(0, minNeed)
          .map((m) => m.id)
        defaults[grp.id] = availIds
      } else {
        defaults[grp.id] = []
      }
    }
    setSelectedModifiers(defaults)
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

  const missingRequiredGroup = useMemo(() => {
    for (const grp of detailQuery.data?.modifier_groups ?? []) {
      const minNeed = grp.is_required ? Math.max(1, grp.min_select ?? 1) : 0
      const pickedCount = (selectedModifiers[grp.id] ?? []).length
      if (pickedCount < minNeed) {
        return grp.name
      }
    }
    return null
  }, [detailQuery.data, selectedModifiers])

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

  const requireLoginOrRun = (fn: () => void) => {
    if (!isLoggedIn()) {
      toast.info("Vui lòng đăng nhập để thêm sản phẩm vào giỏ hàng")
      onClose()
      const next = `${window.location.pathname}${window.location.search}`
      navigate({ to: "/login", search: { redirect: next } })
      return
    }
    fn()
  }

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
          store_id: selectedBranch?.id ?? product!.store_id,
        } as never,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cart"] })
      toast.success("Đã thêm vào Giỏ Giao Ngay!")
      setStoreConflictMsg(null)
      onClose()
    },
    onError: (err) => {
      if (
        err instanceof AxiosError &&
        (err.response?.status === 400 || err.response?.status === 409)
      ) {
        const detail = String(
          (err.response.data as { detail?: string })?.detail ??
            "Lỗi cấu hình bánh",
        )
        if (err.response.status === 409 || detail.includes("replace_cart")) {
          setStoreConflictMsg(
            "Giỏ Pizza Giao Ngay hiện đang có món của một chi nhánh khác. Bạn có muốn xóa giỏ cũ để đặt bánh từ chi nhánh này không?",
          )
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
          store_id: selectedBranch?.id ?? product!.store_id,
        } as never,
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

  const submitDisabled =
    detailQuery.isLoading ||
    detailQuery.isError ||
    addMutation.isPending ||
    (isHalfMode && !secondHalfId) ||
    Boolean(missingRequiredGroup)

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
                      <p className="text-sm font-semibold">
                        Ghép Half-and-Half (2 nửa vị)
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Tính theo giá vị cao hơn giữa 2 nửa + tùy chọn thêm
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

              {/* Modifier Groups with Loading & Error States */}
              {detailQuery.isLoading ? (
                <div className="space-y-3">
                  <Skeleton className="h-20 w-full" />
                  <Skeleton className="h-20 w-full" />
                </div>
              ) : detailQuery.isError ? (
                <QueryErrorState
                  title="Không tải được tùy chọn bánh"
                  onRetry={() => detailQuery.refetch()}
                />
              ) : (
                (detailQuery.data?.modifier_groups ?? []).map((grp) => (
                  <div key={grp.id} className="space-y-2 rounded-lg border p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold">{grp.name}</span>
                      <Badge
                        variant={grp.is_required ? "default" : "secondary"}
                      >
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
                                    ? "text-muted-foreground line-through"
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
                ))
              )}

              {/* Store conflict warning */}
              {storeConflictMsg && (
                <div className="rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                  <p>{storeConflictMsg}</p>
                  <Button
                    size="sm"
                    variant="destructive"
                    className="mt-2"
                    disabled={addMutation.isPending}
                    onClick={() => addMutation.mutate(true)}
                  >
                    Xóa giỏ quán cũ &amp; thêm bánh này
                  </Button>
                </div>
              )}

              {/* Quantity & Add to INSTANT Cart */}
              <div className="sticky bottom-0 z-10 -mx-6 flex items-center justify-between gap-4 border-t bg-background px-6 pt-3 pb-1">
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label="Giảm số lượng"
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
                    aria-label="Tăng số lượng"
                    onClick={() => setQuantity((q) => q + 1)}
                  >
                    +
                  </Button>
                </div>
                <Button
                  className="flex-1 bg-orange-600 hover:bg-orange-700"
                  disabled={submitDisabled}
                  onClick={() =>
                    requireLoginOrRun(() => addMutation.mutate(false))
                  }
                >
                  {detailQuery.isLoading
                    ? "Đang tải tùy chọn..."
                    : isHalfMode && !secondHalfId
                      ? "Vui lòng chọn vị nửa thứ 2"
                      : missingRequiredGroup
                        ? `Vui lòng chọn ${missingRequiredGroup}`
                        : `Thêm vào Giỏ Giao Ngay · ${formatVnd(liveUnitPrice * quantity)}`}
                </Button>
              </div>

              {/* AI Cross-sell widget (STANDARD items -> pushes into STANDARD cart) */}
              {crossSellQuery.data && crossSellQuery.data.data.length > 0 && (
                <div className="rounded-lg border border-blue-200 bg-blue-50/40 p-3 dark:border-blue-900/50 dark:bg-blue-950/20">
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-blue-700 dark:text-blue-300">
                    <Sparkles className="size-3.5" />
                    Mua kèm Nguyên Liệu &amp; Xốt từ quán này (vào Giỏ Nguyên
                    Liệu)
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
                          onClick={() =>
                            requireLoginOrRun(() =>
                              addCrossSellMutation.mutate(item.id),
                            )
                          }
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
