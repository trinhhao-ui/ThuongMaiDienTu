import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Trash2 } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import { CatalogService, type ProductPublic } from "@/client"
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
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { formatVnd } from "@/lib/format"

interface ModifierManagerDialogProps {
  product: ProductPublic | null
  onClose: () => void
}

export function ModifierManagerDialog({
  product,
  onClose,
}: ModifierManagerDialogProps) {
  const queryClient = useQueryClient()
  const [newGroupName, setNewGroupName] = useState("")
  const [newGroupRequired, setNewGroupRequired] = useState(false)
  const [newGroupMax, setNewGroupMax] = useState("1")
  const [modInputs, setModInputs] = useState<
    Record<string, { name: string; price: string }>
  >({})

  const detailQuery = useQuery({
    queryKey: ["merchant-product-detail", product?.id],
    queryFn: async () =>
      (
        await CatalogService.merchantGetProductDetail({
          path: { product_id: product!.id },
        })
      ).data,
    enabled: Boolean(product?.id),
  })

  const refresh = () =>
    queryClient.invalidateQueries({
      queryKey: ["merchant-product-detail", product?.id],
    })

  const createGroupMutation = useMutation({
    mutationFn: () =>
      CatalogService.merchantCreateModifierGroup({
        path: { product_id: product!.id },
        body: {
          name: newGroupName.trim(),
          is_required: newGroupRequired,
          min_select: newGroupRequired ? 1 : 0,
          max_select: Math.max(1, Number(newGroupMax) || 1),
        },
      }),
    onSuccess: () => {
      setNewGroupName("")
      refresh()
      toast.success("Đã thêm nhóm tùy chọn!")
    },
    onError: () => toast.error("Không thể tạo nhóm tùy chọn"),
  })

  const deleteGroupMutation = useMutation({
    mutationFn: (groupId: string) =>
      CatalogService.merchantDeleteModifierGroup({
        path: { group_id: groupId },
      }),
    onSuccess: () => {
      refresh()
      toast.success("Đã xóa nhóm tùy chọn!")
    },
    onError: () => toast.error("Không thể xóa nhóm tùy chọn"),
  })

  const createModifierMutation = useMutation({
    mutationFn: ({
      groupId,
      name,
      priceDelta,
    }: {
      groupId: string
      name: string
      priceDelta: number
    }) =>
      CatalogService.merchantCreateModifier({
        path: { group_id: groupId },
        body: {
          name: name.trim(),
          price_delta: Math.max(0, priceDelta),
          is_available: true,
        },
      }),
    onSuccess: (_, vars) => {
      setModInputs((prev) => ({
        ...prev,
        [vars.groupId]: { name: "", price: "0" },
      }))
      refresh()
      toast.success("Đã thêm tùy chọn!")
    },
    onError: () => toast.error("Không thể thêm tùy chọn"),
  })

  const toggleModifierMutation = useMutation({
    mutationFn: ({
      modifierId,
      isAvailable,
    }: {
      modifierId: string
      isAvailable: boolean
    }) =>
      CatalogService.merchantUpdateModifier({
        path: { modifier_id: modifierId },
        body: { is_available: isAvailable },
      }),
    onSuccess: () => {
      refresh()
      toast.success("Đã cập nhật trạng thái tùy chọn!")
    },
  })

  const deleteModifierMutation = useMutation({
    mutationFn: (modifierId: string) =>
      CatalogService.merchantDeleteModifier({
        path: { modifier_id: modifierId },
      }),
    onSuccess: () => {
      refresh()
      toast.success("Đã xóa tùy chọn!")
    },
    onError: () => toast.error("Không thể xóa tùy chọn"),
  })

  return (
    <Dialog open={Boolean(product)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Quản lý Tùy chọn (Modifiers)</DialogTitle>
          <DialogDescription>
            {product?.name} — Thêm/xóa nhóm Size / Đế / Viền / Topping cho bánh
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2 rounded-lg border p-3">
            <p className="text-sm font-semibold">Tạo nhóm tùy chọn mới</p>
            <div className="grid gap-2 sm:grid-cols-3">
              <Input
                className="sm:col-span-2"
                placeholder="vd: Chọn Xốt Chấm"
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
              />
              <Input
                type="number"
                min={1}
                placeholder="Max chọn"
                value={newGroupMax}
                onChange={(e) => setNewGroupMax(e.target.value)}
              />
            </div>
            <div className="flex items-center justify-between">
              <Label className="flex items-center gap-2 text-xs">
                <Checkbox
                  checked={newGroupRequired}
                  onCheckedChange={(v) => setNewGroupRequired(Boolean(v))}
                />
                Nhóm bắt buộc chọn
              </Label>
              <Button
                size="sm"
                disabled={!newGroupName.trim() || createGroupMutation.isPending}
                onClick={() => createGroupMutation.mutate()}
              >
                Thêm nhóm
              </Button>
            </div>
          </div>

          {(detailQuery.data?.modifier_groups ?? []).map((grp) => {
            const draft = modInputs[grp.id] ?? { name: "", price: "0" }
            return (
              <div key={grp.id} className="space-y-2 rounded-lg border p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">{grp.name}</span>
                  <div className="flex items-center gap-1.5">
                    <Badge variant="outline">
                      {grp.is_required ? "Bắt buộc" : "Tùy chọn"} · Max{" "}
                      {grp.max_select}
                    </Badge>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Xóa nhóm ${grp.name}`}
                      className="size-7 text-destructive"
                      disabled={deleteGroupMutation.isPending}
                      onClick={() => deleteGroupMutation.mutate(grp.id)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>
                <div className="space-y-1.5">
                  {(grp.modifiers ?? []).map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between rounded border px-2.5 py-1.5 text-xs"
                    >
                      <span
                        className={
                          !m.is_available
                            ? "text-muted-foreground line-through"
                            : ""
                        }
                      >
                        {m.name} (+{formatVnd(m.price_delta)})
                      </span>
                      <div className="flex items-center gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-6 text-xs"
                          onClick={() =>
                            toggleModifierMutation.mutate({
                              modifierId: m.id,
                              isAvailable: !m.is_available,
                            })
                          }
                        >
                          {m.is_available ? "Tạm hết" : "Mở lại"}
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`Xóa ${m.name}`}
                          className="size-6 text-destructive"
                          disabled={deleteModifierMutation.isPending}
                          onClick={() => deleteModifierMutation.mutate(m.id)}
                        >
                          <Trash2 className="size-3" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex gap-2 pt-1">
                  <Input
                    className="h-8 text-xs"
                    placeholder="Tên lựa chọn mới..."
                    value={draft.name}
                    onChange={(e) =>
                      setModInputs((prev) => ({
                        ...prev,
                        [grp.id]: { ...draft, name: e.target.value },
                      }))
                    }
                  />
                  <Input
                    className="h-8 w-28 text-xs"
                    type="number"
                    min={0}
                    placeholder="+VND"
                    value={draft.price}
                    onChange={(e) =>
                      setModInputs((prev) => ({
                        ...prev,
                        [grp.id]: { ...draft, price: e.target.value },
                      }))
                    }
                  />
                  <Button
                    size="sm"
                    className="h-8"
                    disabled={
                      !draft.name.trim() || createModifierMutation.isPending
                    }
                    onClick={() =>
                      createModifierMutation.mutate({
                        groupId: grp.id,
                        name: draft.name,
                        priceDelta: Number(draft.price) || 0,
                      })
                    }
                  >
                    +
                  </Button>
                </div>
              </div>
            )
          })}
        </div>
      </DialogContent>
    </Dialog>
  )
}
