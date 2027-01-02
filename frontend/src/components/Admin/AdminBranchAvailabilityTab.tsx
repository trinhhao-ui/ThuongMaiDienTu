import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  AlertTriangle,
  CheckCircle2,
  MapPin,
  Search,
  Store,
  XCircle,
} from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import { StoresService } from "@/client"
import { QueryErrorState } from "@/components/Common/QueryState"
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
import { formatVnd } from "@/lib/format"

interface BranchProductStatus {
  product_id: string
  product_name: string
  category: string
  base_price: number
  image_url?: string | null
  is_active_global: boolean
  store_id: string
  store_name: string
  is_available: boolean
  unavailable_reason?: string | null
  bom_shortage_reason?: string | null
  effective_available: boolean
  stock_override?: number | null
}

interface BranchProductStatusesResponse {
  store_id: string
  store_name: string
  data: BranchProductStatus[]
  count: number
}

const authHeader = () => ({
  Authorization: `Bearer ${localStorage.getItem("access_token") || ""}`,
})

export function AdminBranchAvailabilityTab({
  isAdmin,
}: {
  isAdmin: boolean
}) {
  const qc = useQueryClient()
  const [selectedStoreId, setSelectedStoreId] = useState("")
  const [search, setSearch] = useState("")
  const [reasonDrafts, setReasonDrafts] = useState<Record<string, string>>({})

  const storesQuery = useQuery({
    queryKey: ["admin-branch-avail-stores"],
    queryFn: async () => (await StoresService.listPublicStores()).data,
    enabled: isAdmin,
  })

  const availQuery = useQuery({
    queryKey: ["admin-branch-availability", selectedStoreId, search],
    queryFn: async (): Promise<BranchProductStatusesResponse> => {
      const params = new URLSearchParams()
      if (isAdmin && selectedStoreId) params.set("store_id", selectedStoreId)
      if (search.trim()) params.set("q", search.trim())
      const r = await fetch(
        `/api/v1/admin/branch-availability?${params.toString()}`,
        { headers: authHeader() },
      )
      if (!r.ok) {
        const err = await r.json().catch(() => ({}))
        throw new Error(err?.detail || "Không tải được trạng thái món chi nhánh")
      }
      return r.json()
    },
  })

  const toggleMutation = useMutation({
    mutationFn: async (vars: {
      productId: string
      storeId: string
      isAvailable: boolean
      reason?: string
    }) => {
      const r = await fetch(
        `/api/v1/admin/branch-availability/${vars.productId}`,
        {
          method: "PUT",
          headers: { ...authHeader(), "Content-Type": "application/json" },
          body: JSON.stringify({
            store_id: vars.storeId,
            is_available: vars.isAvailable,
            unavailable_reason: vars.isAvailable
              ? null
              : vars.reason?.trim() || "Tạm hết hàng tại chi nhánh",
          }),
        },
      )
      if (!r.ok) {
        const err = await r.json().catch(() => ({}))
        throw new Error(err?.detail || "Không thể cập nhật trạng thái món")
      }
      return r.json()
    },
    onSuccess: (_data, vars) => {
      toast.success(
        vars.isAvailable
          ? "Đã mở bán lại món tại chi nhánh!"
          : "Đã báo tạm hết hàng tại chi nhánh!",
      )
      qc.invalidateQueries({ queryKey: ["admin-branch-availability"] })
      qc.invalidateQueries({ queryKey: ["public-products"] })
      qc.invalidateQueries({ queryKey: ["product-detail"] })
      qc.invalidateQueries({ queryKey: ["cart"] })
    },
    onError: (e: Error) => toast.error(e.message),
  })

  const rows = availQuery.data?.data ?? []
  const outCount = rows.filter((r) => !r.effective_available).length

  return (
    <Card className="border-stone-200 bg-white shadow-sm">
      <CardHeader className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-lg text-[#241B18]">
              <Store className="size-5 text-[#8D2525]" />
              Trạng thái món theo Chi nhánh ({rows.length} món)
            </CardTitle>
            <CardDescription>
              Danh mục sản phẩm dùng chung toàn chuỗi UnoPizza. Quản lý chi nhánh
              có thể báo tạm hết hàng hoặc mở bán lại cho riêng chi nhánh mình mà
              không ảnh hưởng các chi nhánh khác.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {availQuery.data?.store_name && (
              <Badge className="gap-1 bg-[#241B18] text-[#F6EBDD]">
                <MapPin className="size-3 text-[#C99A56]" />
                {availQuery.data.store_name}
              </Badge>
            )}
            <Badge
              className={
                outCount > 0
                  ? "bg-red-600 text-white"
                  : "bg-emerald-600 text-white"
              }
            >
              Đang tạm hết: {outCount}
            </Badge>
          </div>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-stone-400" />
            <Input
              placeholder="Tìm tên món trong danh mục chung..."
              className="h-9 pl-9 text-xs"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {isAdmin && (
            <select
              className="h-9 rounded-md border bg-background px-3 text-xs font-medium"
              value={selectedStoreId}
              onChange={(e) => setSelectedStoreId(e.target.value)}
            >
              <option value="">-- Chi nhánh mặc định đầu tiên --</option>
              {(storesQuery.data?.data ?? []).map((st) => (
                <option key={st.id} value={st.id}>
                  {st.name} ({st.district})
                </option>
              ))}
            </select>
          )}
        </div>
      </CardHeader>
      <CardContent>
        {availQuery.isError ? (
          <QueryErrorState
            title="Không tải được trạng thái món của chi nhánh"
            onRetry={() => availQuery.refetch()}
          />
        ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((row) => {
            const draftReason =
              reasonDrafts[row.product_id] ??
              row.unavailable_reason ??
              "Hết nguyên liệu tại chi nhánh"
            return (
              <div
                key={row.product_id}
                className={`flex flex-col justify-between gap-2.5 rounded-xl border p-3 text-xs ${
                  row.effective_available
                    ? "border-stone-200 bg-white"
                    : "border-red-300 bg-red-50/60"
                }`}
              >
                <div className="flex gap-3">
                  <img
                    src={row.image_url || "/images/menu/pizza-margherita.jpg"}
                    alt={row.product_name}
                    className="size-14 shrink-0 rounded-lg border object-cover"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-start justify-between gap-1.5">
                      <strong className="line-clamp-1 text-[#241B18]">
                        {row.product_name}
                      </strong>
                      <Badge
                        className={
                          row.effective_available
                            ? "shrink-0 bg-emerald-600 text-[10px] text-white"
                            : "shrink-0 bg-red-600 text-[10px] text-white"
                        }
                      >
                        {row.effective_available ? (
                          <>
                            <CheckCircle2 className="mr-0.5 size-3" />
                            Đang bán
                          </>
                        ) : (
                          <>
                            <XCircle className="mr-0.5 size-3" />
                            Tạm hết
                          </>
                        )}
                      </Badge>
                    </div>
                    <p className="text-[11px] font-bold text-[#8D2525]">
                      {formatVnd(row.base_price)}
                    </p>
                    {row.bom_shortage_reason && (
                      <p className="flex items-center gap-1 text-[11px] font-medium text-amber-800">
                        <AlertTriangle className="size-3 shrink-0" />
                        {row.bom_shortage_reason}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 border-t pt-2">
                  <Input
                    placeholder="Lý do tạm hết (vd: Hết Pepperoni)"
                    className="h-7 flex-1 text-[11px]"
                    value={draftReason}
                    onChange={(e) =>
                      setReasonDrafts((prev) => ({
                        ...prev,
                        [row.product_id]: e.target.value,
                      }))
                    }
                  />
                  {row.is_available ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={toggleMutation.isPending}
                      className="h-7 shrink-0 border-red-400 px-2.5 text-[11px] font-bold text-red-700 hover:bg-red-600 hover:text-white"
                      onClick={() =>
                        toggleMutation.mutate({
                          productId: row.product_id,
                          storeId: row.store_id,
                          isAvailable: false,
                          reason: draftReason,
                        })
                      }
                    >
                      Báo hết hàng
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      disabled={toggleMutation.isPending}
                      className="h-7 shrink-0 bg-emerald-600 px-2.5 text-[11px] font-bold text-white hover:bg-emerald-700"
                      onClick={() =>
                        toggleMutation.mutate({
                          productId: row.product_id,
                          storeId: row.store_id,
                          isAvailable: true,
                        })
                      }
                    >
                      Mở bán lại
                    </Button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
        )}
      </CardContent>
    </Card>
  )
}
