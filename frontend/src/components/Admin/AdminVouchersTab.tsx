import { useMutation, useQueryClient } from "@tanstack/react-query"
import { AxiosError } from "axios"
import {
  CheckCircle2,
  Edit3,
  Eye,
  Gift,
  Search,
  Sparkles,
  TicketPercent,
  Trash2,
  Truck,
} from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"

import type { DiscountType, StorePublic, UserPublic, VoucherPublic } from "@/client"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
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
import { api } from "@/lib/api"
import { formatVnd } from "@/lib/format"

type ExtendedVoucher = VoucherPublic & {
  name?: string | null
  description?: string | null
  no_expiry?: boolean
  unlimited_usage?: boolean
  is_stackable?: boolean
  restore_on_cancel?: boolean
  target_audience?: string
  assigned_user_id?: string | null
  applicable_store_ids?: string[]
  applicable_product_ids?: string[]
  applicable_categories?: string[]
  applicable_delivery_modes?: string[]
  voucher_source?: string
}

interface AdminVouchersTabProps {
  vouchers: ExtendedVoucher[]
  stores?: StorePublic[]
  users?: UserPublic[]
  isUpdating?: boolean
  onToggleActive: (voucherId: string, isActive: boolean) => void
}

interface VoucherFormState {
  id?: string
  name: string
  code: string
  description: string
  discount_type: DiscountType
  discount_value: string
  min_order_amount: string
  no_min_order: boolean
  max_discount: string
  no_max_discount: boolean
  usage_limit: string
  unlimited_usage: boolean
  max_uses_per_user: string
  valid_from: string
  valid_to: string
  no_expiry: boolean
  is_stackable: boolean
  restore_on_cancel: boolean
  target_audience: "ALL" | "NEW_CUSTOMER" | "LOYAL" | "SPECIFIC_USER"
  assigned_user_id: string
  applicable_store_ids: string[]
  applicable_delivery_modes: string[]
  voucher_source: "CAMPAIGN" | "APOLOGY" | "APPRECIATION" | "LOYALTY"
}

const formatAxiosError = (err: unknown, fallback: string): string => {
  if (!(err instanceof AxiosError)) return fallback
  const detail = (err.response?.data as { detail?: unknown })?.detail
  if (typeof detail === "string" && detail.trim()) return detail
  if (Array.isArray(detail)) {
    const msgs = detail
      .map((item) =>
        item && typeof item === "object" && "msg" in item
          ? String((item as { msg?: unknown }).msg ?? "")
          : "",
      )
      .filter(Boolean)
    if (msgs.length > 0) return msgs.join("; ")
  }
  return fallback
}

const toLocalDatetimeInput = (d: Date) => {
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const createInitialForm = (): VoucherFormState => {
  const now = new Date()
  const end = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000)
  return {
    name: "",
    code: "",
    description: "",
    discount_type: "FIXED",
    discount_value: "30000",
    min_order_amount: "150000",
    no_min_order: false,
    max_discount: "50000",
    no_max_discount: false,
    usage_limit: "500",
    unlimited_usage: false,
    max_uses_per_user: "1",
    valid_from: toLocalDatetimeInput(now),
    valid_to: toLocalDatetimeInput(end),
    no_expiry: false,
    is_stackable: true,
    restore_on_cancel: true,
    target_audience: "ALL",
    assigned_user_id: "",
    applicable_store_ids: [],
    applicable_delivery_modes: [],
    voucher_source: "CAMPAIGN",
  }
}

const AUDIENCE_LABELS: Record<string, string> = {
  ALL: "Tất cả khách hàng",
  NEW_CUSTOMER: "Khách hàng mới (0 đơn)",
  LOYAL: "Khách hàng thân thiết",
  SPECIFIC_USER: "Khách hàng chỉ định (Cá nhân)",
}

const SOURCE_LABELS: Record<string, string> = {
  CAMPAIGN: "Chiến dịch khuyến mãi",
  APOLOGY: "Voucher xin lỗi (CSKH)",
  APPRECIATION: "Voucher tri ân",
  LOYALTY: "Đổi điểm tích lũy",
}

export function AdminVouchersTab({
  vouchers,
  stores = [],
  users = [],
  isUpdating = false,
  onToggleActive,
}: AdminVouchersTabProps) {
  const queryClient = useQueryClient()
  const [form, setForm] = useState<VoucherFormState>(createInitialForm)
  const [isEditing, setIsEditing] = useState(false)
  const [showPreview, setShowPreview] = useState(false)
  const [searchQuery, setSearchQuery] = useState("")
  const [typeFilter, setTypeFilter] = useState<string>("ALL")

  const customerUsers = useMemo(
    () => users.filter((u) => u.role === "CUSTOMER" || !u.is_superuser),
    [users],
  )

  const saveVoucherMutation = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      if (isEditing && form.id) {
        return (await api.patch(`/admin/vouchers/${form.id}`, payload)).data
      }
      return (await api.post("/admin/vouchers", payload)).data
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-vouchers"] })
      queryClient.invalidateQueries({ queryKey: ["active-vouchers"] })
      queryClient.invalidateQueries({ queryKey: ["voucher-wallet"] })
      toast.success(
        isEditing
          ? "Đã cập nhật voucher thành công!"
          : "Đã phát hành voucher mới thành công!",
      )
      setShowPreview(false)
      setIsEditing(false)
      setForm(createInitialForm())
    },
    onError: (err) => {
      toast.error(
        formatAxiosError(err, "Không thể lưu voucher. Vui lòng kiểm tra lại."),
      )
    },
  })

  const deleteVoucherMutation = useMutation({
    mutationFn: async (voucherId: string) =>
      (await api.delete(`/admin/vouchers/${voucherId}`)).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-vouchers"] })
      queryClient.invalidateQueries({ queryKey: ["active-vouchers"] })
      queryClient.invalidateQueries({ queryKey: ["voucher-wallet"] })
      toast.success("Đã xóa voucher!")
    },
    onError: (err) => {
      toast.error(
        formatAxiosError(err, "Không thể xóa voucher đã phát sinh lượt dùng"),
      )
    },
  })

  const validateAndBuildPayload = (): Record<string, unknown> | null => {
    const code = form.code.trim().toUpperCase()
    if (!code || code.length < 3) {
      toast.error("Vui lòng nhập mã voucher (tối thiểu 3 ký tự)")
      return null
    }
    const discountValue = Number(form.discount_value)
    if (!Number.isFinite(discountValue) || discountValue <= 0) {
      toast.error("Giá trị giảm phải lớn hơn 0")
      return null
    }
    if (form.discount_type === "PERCENT" && discountValue > 100) {
      toast.error("Phần trăm giảm không được vượt quá 100%")
      return null
    }

    // Enforce explicit confirmation for unlimited fields
    if (!form.no_min_order && form.min_order_amount.trim() === "") {
      toast.error(
        "Vui lòng nhập Đơn tối thiểu hoặc tick chọn 'Không giới hạn đơn tối thiểu'",
      )
      return null
    }
    if (
      form.discount_type === "PERCENT" &&
      !form.no_max_discount &&
      form.max_discount.trim() === ""
    ) {
      toast.error(
        "Vui lòng nhập Mức giảm tối đa hoặc tick chọn 'Không giới hạn mức giảm tối đa'",
      )
      return null
    }
    if (!form.unlimited_usage && form.usage_limit.trim() === "") {
      toast.error(
        "Vui lòng nhập Tổng lượt dùng hoặc tick chọn 'Không giới hạn lượt sử dụng'",
      )
      return null
    }
    if (!form.no_expiry && (!form.valid_from || !form.valid_to)) {
      toast.error(
        "Vui lòng chọn Ngày bắt đầu & Ngày kết thúc hoặc tick 'Không giới hạn thời gian'",
      )
      return null
    }
    if (
      !form.no_expiry &&
      new Date(form.valid_to) <= new Date(form.valid_from)
    ) {
      toast.error("Thời gian kết thúc phải sau thời gian bắt đầu")
      return null
    }
    if (form.target_audience === "SPECIFIC_USER" && !form.assigned_user_id) {
      toast.error("Vui lòng chọn khách hàng nhận voucher cá nhân")
      return null
    }

    const validFromIso = form.valid_from
      ? new Date(form.valid_from).toISOString()
      : new Date().toISOString()
    const validToIso = form.no_expiry
      ? new Date("2099-12-31T23:59:59Z").toISOString()
      : new Date(form.valid_to).toISOString()

    return {
      code,
      name: form.name.trim() || code,
      description: form.description.trim() || null,
      discount_type: form.discount_type,
      discount_value: Math.round(discountValue),
      min_order_amount: form.no_min_order
        ? 0
        : Math.max(0, Math.round(Number(form.min_order_amount) || 0)),
      max_discount:
        form.discount_type !== "PERCENT" || form.no_max_discount
          ? null
          : Math.max(1000, Math.round(Number(form.max_discount) || 0)),
      usage_limit: form.unlimited_usage
        ? 999999
        : Math.max(1, Math.round(Number(form.usage_limit) || 1)),
      unlimited_usage: form.unlimited_usage,
      max_uses_per_user: Math.max(
        1,
        Math.round(Number(form.max_uses_per_user) || 1),
      ),
      valid_from: validFromIso,
      valid_to: validToIso,
      no_expiry: form.no_expiry,
      is_stackable: form.is_stackable,
      restore_on_cancel: form.restore_on_cancel,
      target_audience: form.target_audience,
      assigned_user_id:
        form.target_audience === "SPECIFIC_USER"
          ? form.assigned_user_id
          : null,
      applicable_store_ids: form.applicable_store_ids,
      applicable_delivery_modes: form.applicable_delivery_modes,
      voucher_source: form.voucher_source,
    }
  }

  const handleOpenPreview = () => {
    const payload = validateAndBuildPayload()
    if (!payload) return
    setShowPreview(true)
  }

  const handleConfirmSave = () => {
    const payload = validateAndBuildPayload()
    if (!payload) return
    saveVoucherMutation.mutate(payload)
  }

  const handleStartEdit = (v: ExtendedVoucher) => {
    setIsEditing(true)
    setForm({
      id: v.id,
      name: v.name ?? v.code,
      code: v.code,
      description: v.description ?? "",
      discount_type: v.discount_type,
      discount_value: String(v.discount_value),
      min_order_amount: String(v.min_order_amount ?? 0),
      no_min_order: (v.min_order_amount ?? 0) === 0,
      max_discount: v.max_discount ? String(v.max_discount) : "",
      no_max_discount: !v.max_discount,
      usage_limit: String(v.usage_limit ?? 100),
      unlimited_usage: Boolean(v.unlimited_usage),
      max_uses_per_user: String(v.max_uses_per_user ?? 1),
      valid_from: v.valid_from
        ? toLocalDatetimeInput(new Date(v.valid_from))
        : toLocalDatetimeInput(new Date()),
      valid_to: v.valid_to
        ? toLocalDatetimeInput(new Date(v.valid_to))
        : toLocalDatetimeInput(new Date(Date.now() + 30 * 86400 * 1000)),
      no_expiry: Boolean(v.no_expiry),
      is_stackable: v.is_stackable !== false,
      restore_on_cancel: v.restore_on_cancel !== false,
      target_audience:
        (v.target_audience as VoucherFormState["target_audience"]) ?? "ALL",
      assigned_user_id: v.assigned_user_id ?? "",
      applicable_store_ids: v.applicable_store_ids ?? [],
      applicable_delivery_modes: v.applicable_delivery_modes ?? [],
      voucher_source:
        (v.voucher_source as VoucherFormState["voucher_source"]) ?? "CAMPAIGN",
    })
    window.scrollTo({ top: 0, behavior: "smooth" })
  }

  const toggleStoreId = (storeId: string) => {
    setForm((prev) => ({
      ...prev,
      applicable_store_ids: prev.applicable_store_ids.includes(storeId)
        ? prev.applicable_store_ids.filter((id) => id !== storeId)
        : [...prev.applicable_store_ids, storeId],
    }))
  }

  const toggleDeliveryMode = (mode: string) => {
    setForm((prev) => ({
      ...prev,
      applicable_delivery_modes: prev.applicable_delivery_modes.includes(mode)
        ? prev.applicable_delivery_modes.filter((m) => m !== mode)
        : [...prev.applicable_delivery_modes, mode],
    }))
  }

  const filteredVouchers = useMemo(() => {
    return vouchers.filter((v) => {
      if (typeFilter !== "ALL" && v.discount_type !== typeFilter) return false
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase()
        const inCode = v.code.toLowerCase().includes(q)
        const inName = (v.name ?? "").toLowerCase().includes(q)
        if (!inCode && !inName) return false
      }
      return true
    })
  }, [vouchers, typeFilter, searchQuery])

  return (
    <div className="space-y-6">
      {/* Create / Edit Voucher Form */}
      <Card className="border-[#E6D3BF]">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <TicketPercent className="size-5 text-[#C83226]" />
                {isEditing
                  ? `Chỉnh sửa Voucher: ${form.code}`
                  : "Tạo & Phát hành Voucher Mới"}
              </CardTitle>
              <CardDescription className="text-xs">
                Hỗ trợ kết hợp Voucher Giảm giá + Freeship, chọn chi nhánh, tặng
                voucher cá nhân / xin lỗi / tri ân và màn hình xem trước trước khi
                lưu.
              </CardDescription>
            </div>
            {isEditing && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setIsEditing(false)
                  setForm(createInitialForm())
                }}
              >
                Hủy chỉnh sửa
              </Button>
            )}
          </div>
        </CardHeader>

        <CardContent className="space-y-5">
          {/* Row 1: Basic Info */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Tên chương trình *</Label>
              <Input
                placeholder="Vd: Giảm 50K Pizza Cuối Tuần"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Mã voucher duy nhất *</Label>
              <Input
                placeholder="UNO50K"
                value={form.code}
                disabled={isEditing}
                onChange={(e) =>
                  setForm({ ...form, code: e.target.value.toUpperCase() })
                }
                className="font-mono uppercase"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Loại voucher</Label>
              <select
                className="w-full rounded-md border bg-background px-3 py-2 text-sm disabled:opacity-60"
                value={form.discount_type}
                disabled={isEditing}
                onChange={(e) =>
                  setForm({
                    ...form,
                    discount_type: e.target.value as DiscountType,
                  })
                }
              >
                <option value="FIXED">Giảm tiền trực tiếp (VND)</option>
                <option value="PERCENT">Giảm theo phần trăm (%)</option>
                <option value="FREESHIP">Freeship / Giảm phí giao hàng</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">
                {form.discount_type === "PERCENT"
                  ? "Mức giảm (%) *"
                  : form.discount_type === "FREESHIP"
                    ? "Hỗ trợ tối đa phí ship (VND) *"
                    : "Giá trị giảm (VND) *"}
              </Label>
              <Input
                type="number"
                min={1}
                value={form.discount_value}
                onChange={(e) =>
                  setForm({ ...form, discount_value: e.target.value })
                }
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label className="text-xs font-semibold">Mô tả ngắn cho khách hàng</Label>
            <Input
              placeholder="Vd: Áp dụng cho tất cả Pizza nướng củi & Combo tại mọi chi nhánh UnoPizza..."
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </div>

          {/* Row 2: Explicit Limit Controls */}
          <div className="grid gap-3 rounded-lg border bg-[#FFFBF5] p-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Đơn tối thiểu (VND)</Label>
              <Input
                type="number"
                min={0}
                disabled={form.no_min_order}
                value={form.no_min_order ? "0" : form.min_order_amount}
                onChange={(e) =>
                  setForm({ ...form, min_order_amount: e.target.value })
                }
              />
              <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground">
                <input
                  type="checkbox"
                  checked={form.no_min_order}
                  onChange={(e) =>
                    setForm({ ...form, no_min_order: e.target.checked })
                  }
                />
                Không giới hạn đơn tối thiểu
              </label>
            </div>

            {form.discount_type === "PERCENT" && (
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Giảm tối đa (VND)</Label>
                <Input
                  type="number"
                  min={1000}
                  disabled={form.no_max_discount}
                  value={form.no_max_discount ? "" : form.max_discount}
                  placeholder={form.no_max_discount ? "Không giới hạn" : "50000"}
                  onChange={(e) =>
                    setForm({ ...form, max_discount: e.target.value })
                  }
                />
                <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={form.no_max_discount}
                    onChange={(e) =>
                      setForm({ ...form, no_max_discount: e.target.checked })
                    }
                  />
                  Không giới hạn mức giảm tối đa
                </label>
              </div>
            )}

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Tổng lượt sử dụng</Label>
              <Input
                type="number"
                min={1}
                disabled={form.unlimited_usage}
                value={form.unlimited_usage ? "" : form.usage_limit}
                placeholder={form.unlimited_usage ? "Không giới hạn" : "500"}
                onChange={(e) =>
                  setForm({ ...form, usage_limit: e.target.value })
                }
              />
              <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground">
                <input
                  type="checkbox"
                  checked={form.unlimited_usage}
                  onChange={(e) =>
                    setForm({ ...form, unlimited_usage: e.target.checked })
                  }
                />
                Không giới hạn lượt sử dụng
              </label>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Lượt tối đa / tài khoản</Label>
              <Input
                type="number"
                min={1}
                value={form.max_uses_per_user}
                onChange={(e) =>
                  setForm({ ...form, max_uses_per_user: e.target.value })
                }
              />
            </div>
          </div>

          {/* Row 3: Schedule & Audience */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Ngày giờ bắt đầu</Label>
              <Input
                type="datetime-local"
                disabled={form.no_expiry}
                value={form.valid_from}
                onChange={(e) =>
                  setForm({ ...form, valid_from: e.target.value })
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Ngày giờ kết thúc</Label>
              <Input
                type="datetime-local"
                disabled={form.no_expiry}
                value={form.valid_to}
                onChange={(e) => setForm({ ...form, valid_to: e.target.value })}
              />
              <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground">
                <input
                  type="checkbox"
                  checked={form.no_expiry}
                  onChange={(e) =>
                    setForm({ ...form, no_expiry: e.target.checked })
                  }
                />
                Không giới hạn thời gian
              </label>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold">Đối tượng khách hàng</Label>
              <select
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                value={form.target_audience}
                onChange={(e) =>
                  setForm({
                    ...form,
                    target_audience: e.target
                      .value as VoucherFormState["target_audience"],
                  })
                }
              >
                <option value="ALL">Tất cả khách hàng</option>
                <option value="NEW_CUSTOMER">Khách hàng mới (0 đơn)</option>
                <option value="LOYAL">Khách hàng thân thiết</option>
                <option value="SPECIFIC_USER">
                  Chỉ định 1 khách hàng (Voucher cá nhân)
                </option>
              </select>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold">Nguồn phát hành</Label>
              <select
                className="w-full rounded-md border bg-background px-3 py-2 text-sm disabled:opacity-60"
                value={form.voucher_source}
                disabled={isEditing}
                onChange={(e) =>
                  setForm({
                    ...form,
                    voucher_source: e.target
                      .value as VoucherFormState["voucher_source"],
                  })
                }
              >
                <option value="CAMPAIGN">Chiến dịch khuyến mãi</option>
                <option value="APOLOGY">Voucher xin lỗi CSKH</option>
                <option value="APPRECIATION">Voucher tri ân</option>
                <option value="LOYALTY">Đổi điểm tích lũy</option>
              </select>
            </div>
          </div>

          {/* Personal User Picker */}
          {form.target_audience === "SPECIFIC_USER" && (
            <div className="rounded-lg border border-amber-300 bg-amber-50/70 p-3">
              <Label className="text-xs font-semibold text-amber-900">
                Chọn khách hàng nhận voucher cá nhân (Hệ thống sẽ tự gửi thông báo)
              </Label>
              <select
                className="mt-1.5 w-full rounded-md border bg-white px-3 py-2 text-sm"
                value={form.assigned_user_id}
                onChange={(e) =>
                  setForm({ ...form, assigned_user_id: e.target.value })
                }
              >
                <option value="">-- Chọn tài khoản khách hàng --</option>
                {customerUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.full_name || "(Chưa có tên)"} — {u.email}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Stacking, Delivery Modes & Branches */}
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2 rounded-lg border p-3">
              <p className="text-xs font-semibold">
                Quy tắc kết hợp & Phương thức nhận hàng
              </p>
              <div className="flex flex-wrap gap-4 text-xs">
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={form.is_stackable}
                    onChange={(e) =>
                      setForm({ ...form, is_stackable: e.target.checked })
                    }
                  />
                  Cho phép kết hợp (Giảm giá + Freeship)
                </label>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={form.restore_on_cancel}
                    onChange={(e) =>
                      setForm({ ...form, restore_on_cancel: e.target.checked })
                    }
                  />
                  Hoàn lượt khi hủy đơn
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
                <span className="text-muted-foreground">
                  Áp dụng giao nhận (bỏ trống = tất cả):
                </span>
                {[
                  { id: "DELIVERY", label: "Giao tận nơi" },
                  { id: "PICKUP", label: "Đến quán lấy" },
                ].map((m) => (
                  <label
                    key={m.id}
                    className="flex cursor-pointer items-center gap-1"
                  >
                    <input
                      type="checkbox"
                      checked={form.applicable_delivery_modes.includes(m.id)}
                      onChange={() => toggleDeliveryMode(m.id)}
                    />
                    {m.label}
                  </label>
                ))}
              </div>
            </div>

            {stores.length > 0 && (
              <div className="space-y-2 rounded-lg border p-3">
                <p className="text-xs font-semibold">
                  Chi nhánh áp dụng (bỏ trống = Toàn hệ thống UnoPizza)
                </p>
                <div className="flex flex-wrap gap-2">
                  {stores.map((s) => {
                    const checked = form.applicable_store_ids.includes(s.id)
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => toggleStoreId(s.id)}
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          checked
                            ? "border-[#C83226] bg-[#C83226] text-white"
                            : "border-border bg-background hover:bg-muted"
                        }`}
                      >
                        {s.name}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Submit Preview Button */}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              className="gap-1.5 bg-[#C83226] text-white hover:bg-[#A8271D]"
              disabled={saveVoucherMutation.isPending}
              onClick={handleOpenPreview}
            >
              <Eye className="size-4" />
              {isEditing
                ? "Xem trước & Lưu thay đổi"
                : "Xem trước & Phát hành Voucher"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Voucher List Table */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle className="text-base">
              Danh sách Voucher ({filteredVouchers.length})
            </CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute top-2.5 left-2.5 size-3.5 text-muted-foreground" />
                <Input
                  placeholder="Tìm mã hoặc tên..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="h-8 w-48 pl-8 text-xs"
                />
              </div>
              <select
                className="h-8 rounded-md border bg-background px-2.5 text-xs"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
              >
                <option value="ALL">Tất cả loại</option>
                <option value="FIXED">Giảm tiền (FIXED)</option>
                <option value="PERCENT">Phần trăm (%)</option>
                <option value="FREESHIP">Freeship</option>
              </select>
            </div>
          </div>
        </CardHeader>

        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Mã & Tên chương trình</TableHead>
                <TableHead>Loại & Giá trị</TableHead>
                <TableHead>Điều kiện & Phạm vi</TableHead>
                <TableHead>Lượt sử dụng</TableHead>
                <TableHead>Trạng thái</TableHead>
                <TableHead className="text-right">Thao tác</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredVouchers.map((v) => {
                const isExpired =
                  !v.no_expiry && new Date(v.valid_to) < new Date()
                return (
                  <TableRow key={v.id}>
                    <TableCell>
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-xs font-bold text-[#C83226]">
                            {v.code}
                          </span>
                          {v.is_stackable === false && (
                            <Badge variant="outline" className="text-[10px]">
                              Không gộp
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs font-medium text-foreground">
                          {v.name || v.code}
                        </p>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="space-y-0.5 text-xs">
                        <Badge
                          variant="outline"
                          className={
                            v.discount_type === "FREESHIP"
                              ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                              : "border-orange-300 bg-orange-50 text-orange-700"
                          }
                        >
                          {v.discount_type === "PERCENT"
                            ? `Giảm ${v.discount_value}%`
                            : v.discount_type === "FREESHIP"
                              ? `Freeship ${formatVnd(v.discount_value)}`
                              : `Giảm ${formatVnd(v.discount_value)}`}
                        </Badge>
                        {v.max_discount ? (
                          <p className="text-[11px] text-muted-foreground">
                            Tối đa {formatVnd(v.max_discount)}
                          </p>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="text-xs">
                      <p>
                        Đơn tối thiểu:{" "}
                        <strong>
                          {v.min_order_amount > 0
                            ? formatVnd(v.min_order_amount)
                            : "0đ"}
                        </strong>
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {AUDIENCE_LABELS[v.target_audience ?? "ALL"] ??
                          v.target_audience}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {v.no_expiry
                          ? "Không giới hạn HSD"
                          : `HSD: ${new Date(v.valid_to).toLocaleDateString("vi-VN")}`}
                      </p>
                    </TableCell>
                    <TableCell className="text-xs">
                      <p className="font-semibold">
                        {v.used_count} /{" "}
                        {v.unlimited_usage ? "∞" : v.usage_limit}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {v.max_uses_per_user ?? 1} lượt/khách
                      </p>
                    </TableCell>
                    <TableCell>
                      {isExpired ? (
                        <Badge variant="destructive" className="text-[10px]">
                          Hết hạn
                        </Badge>
                      ) : (
                        <Badge
                          variant={v.is_active ? "default" : "secondary"}
                          className="text-[10px]"
                        >
                          {v.is_active ? "Đang bật" : "Đã tắt"}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-xs"
                          onClick={() => handleStartEdit(v)}
                        >
                          <Edit3 className="size-3" />
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-xs"
                          disabled={isUpdating}
                          onClick={() => onToggleActive(v.id, !v.is_active)}
                        >
                          {v.is_active ? "Tắt" : "Bật"}
                        </Button>
                        {v.used_count === 0 && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-xs text-destructive hover:bg-destructive/10"
                            disabled={deleteVoucherMutation.isPending}
                            onClick={() => deleteVoucherMutation.mutate(v.id)}
                          >
                            <Trash2 className="size-3" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Preview Confirmation Modal */}
      <Dialog open={showPreview} onOpenChange={setShowPreview}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-[#2A1914]">
              <Sparkles className="size-5 text-[#C83226]" />
              Xem trước Voucher trước khi lưu
            </DialogTitle>
            <DialogDescription>
              Kiểm tra kỹ giá trị ưu đãi, điều kiện áp dụng và thời hạn hiển thị
              với khách hàng trước khi xác nhận.
            </DialogDescription>
          </DialogHeader>

          {/* Customer-facing ticket preview */}
          <div className="flex overflow-hidden rounded-xl border border-[#E6D3BF] bg-white shadow-sm">
            <div
              className={`flex w-28 shrink-0 flex-col items-center justify-center gap-1 p-3 text-center text-white ${
                form.discount_type === "FREESHIP"
                  ? "bg-emerald-600"
                  : "bg-[#C83226]"
              }`}
            >
              {form.discount_type === "FREESHIP" ? (
                <Truck className="size-5" />
              ) : (
                <Gift className="size-5" />
              )}
              <span className="text-lg font-extrabold">
                {form.discount_type === "PERCENT"
                  ? `${form.discount_value}%`
                  : `${Math.round((Number(form.discount_value) || 0) / 1000)}K`}
              </span>
              <span className="text-[10px] font-semibold uppercase">
                {form.discount_type === "FREESHIP" ? "FREESHIP" : "GIẢM GIÁ"}
              </span>
            </div>
            <div className="flex-1 space-y-1 p-3 text-xs">
              <p className="font-bold text-[#2A1914]">
                {form.name.trim() || form.code.trim().toUpperCase()}
              </p>
              <p className="font-mono font-semibold text-[#C83226]">
                {form.code.trim().toUpperCase()}
              </p>
              <p className="text-muted-foreground">
                Đơn tối thiểu:{" "}
                <strong>
                  {form.no_min_order
                    ? "Không giới hạn (0đ)"
                    : formatVnd(Number(form.min_order_amount) || 0)}
                </strong>
                {form.discount_type === "PERCENT" && (
                  <>
                    {" · "}Giảm tối đa:{" "}
                    <strong>
                      {form.no_max_discount
                        ? "Không giới hạn"
                        : formatVnd(Number(form.max_discount) || 0)}
                    </strong>
                  </>
                )}
              </p>
              <p className="text-muted-foreground">
                Thời hạn:{" "}
                {form.no_expiry
                  ? "Không giới hạn thời gian"
                  : `${new Date(form.valid_from).toLocaleString("vi-VN")} → ${new Date(form.valid_to).toLocaleString("vi-VN")}`}
              </p>
            </div>
          </div>

          <div className="space-y-1 rounded-lg border bg-muted/30 p-3 text-xs">
            <p>
              <strong>Tổng lượt dùng:</strong>{" "}
              {form.unlimited_usage
                ? "Không giới hạn"
                : `${form.usage_limit} lượt`}{" "}
              ({form.max_uses_per_user} lượt / tài khoản)
            </p>
            <p>
              <strong>Đối tượng:</strong>{" "}
              {AUDIENCE_LABELS[form.target_audience]}
            </p>
            <p>
              <strong>Nguồn:</strong> {SOURCE_LABELS[form.voucher_source]}
            </p>
            <p>
              <strong>Chi nhánh áp dụng:</strong>{" "}
              {form.applicable_store_ids.length === 0
                ? "Tất cả chi nhánh UnoPizza"
                : `${form.applicable_store_ids.length} chi nhánh được chọn`}
            </p>
            <p>
              <strong>Kết hợp voucher khác:</strong>{" "}
              {form.is_stackable ? "Có (Giảm giá + Freeship)" : "Không kết hợp"}
              {" · "}
              <strong>Hoàn lượt khi hủy:</strong>{" "}
              {form.restore_on_cancel ? "Có" : "Không"}
            </p>
          </div>

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowPreview(false)}
            >
              Quay lại chỉnh sửa
            </Button>
            <Button
              type="button"
              className="gap-1.5 bg-[#C83226] text-white hover:bg-[#A8271D]"
              disabled={saveVoucherMutation.isPending}
              onClick={handleConfirmSave}
            >
              <CheckCircle2 className="size-4" />
              {saveVoucherMutation.isPending
                ? "Đang lưu..."
                : isEditing
                  ? "Xác nhận cập nhật"
                  : "Xác nhận phát hành"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
