import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  CheckCircle2,
  Edit3,
  MapPin,
  Phone,
  Plus,
  Star,
  Trash2,
  User,
} from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import { AddressesService, type UserAddressPublic } from "@/client"
import {
  AddAddressDialog,
  VN_PHONE_REGEX,
} from "@/components/Checkout/AddAddressDialog"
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

export function AccountAddressBook() {
  const queryClient = useQueryClient()
  const [showAddDialog, setShowAddDialog] = useState(false)
  const [editingAddress, setEditingAddress] =
    useState<UserAddressPublic | null>(null)
  const [editForm, setEditForm] = useState({
    recipient_name: "",
    phone: "",
    address_line: "",
    district: "",
    city: "TP.HCM",
    is_default: false,
  })

  const addressesQuery = useQuery({
    queryKey: ["my-addresses"],
    queryFn: async () => (await AddressesService.listMyAddresses()).data,
  })

  const createMutation = useMutation({
    mutationFn: (body: {
      recipient_name: string
      phone: string
      address_line: string
      district: string
      city: string
      is_default: boolean
    }) => AddressesService.createMyAddress({ body }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["my-addresses"] })
      setShowAddDialog(false)
      toast.success("Đã thêm địa chỉ giao hàng mới!")
    },
    onError: () => toast.error("Không thể thêm địa chỉ mới"),
  })

  const updateMutation = useMutation({
    mutationFn: ({
      addressId,
      body,
    }: {
      addressId: string
      body: {
        recipient_name?: string
        phone?: string
        address_line?: string
        district?: string
        city?: string
        is_default?: boolean
      }
    }) =>
      AddressesService.updateMyAddress({
        path: { address_id: addressId },
        body,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["my-addresses"] })
      setEditingAddress(null)
      toast.success("Đã cập nhật sổ địa chỉ!")
    },
    onError: () => toast.error("Không thể cập nhật địa chỉ"),
  })

  const deleteMutation = useMutation({
    mutationFn: (addressId: string) =>
      AddressesService.deleteMyAddress({ path: { address_id: addressId } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["my-addresses"] })
      toast.success("Đã xóa địa chỉ khỏi sổ địa chỉ!")
    },
    onError: () => toast.error("Không thể xóa địa chỉ"),
  })

  const openEdit = (addr: UserAddressPublic) => {
    setEditingAddress(addr)
    setEditForm({
      recipient_name: addr.recipient_name,
      phone: addr.phone,
      address_line: addr.address_line,
      district: addr.district,
      city: addr.city || "TP.HCM",
      is_default: Boolean(addr.is_default),
    })
  }

  const handleSaveEdit = () => {
    if (!editingAddress) return
    if (!editForm.recipient_name.trim()) {
      toast.error("Vui lòng nhập tên người nhận")
      return
    }
    if (!VN_PHONE_REGEX.test(editForm.phone.replace(/\s+/g, ""))) {
      toast.error("Số điện thoại Việt Nam không hợp lệ")
      return
    }
    if (!editForm.address_line.trim() || !editForm.district.trim()) {
      toast.error("Vui lòng nhập đầy đủ số nhà, tên đường và quận/huyện")
      return
    }
    updateMutation.mutate({
      addressId: editingAddress.id,
      body: {
        recipient_name: editForm.recipient_name.trim(),
        phone: editForm.phone.replace(/\s+/g, ""),
        address_line: editForm.address_line.trim(),
        district: editForm.district.trim(),
        city: editForm.city.trim() || "TP.HCM",
        is_default: editForm.is_default,
      },
    })
  }

  const addresses = addressesQuery.data?.data ?? []

  return (
    <Card className="border-[#E6D3BF] bg-white shadow-sm">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-[#F3E5D5] pb-4">
        <div className="flex items-center gap-2.5">
          <div className="flex size-10 items-center justify-center rounded-xl bg-[#FFF4E5] text-[#D9362B]">
            <MapPin className="size-5" />
          </div>
          <div>
            <CardTitle className="text-base font-bold text-[#29211D]">
              Sổ địa chỉ giao hàng ({addresses.length})
            </CardTitle>
            <CardDescription className="text-xs">
              Lưu sẵn địa chỉ nhà riêng hoặc văn phòng để đặt Pizza nhanh hơn
            </CardDescription>
          </div>
        </div>
        <Button
          type="button"
          size="sm"
          className="gap-1.5 bg-[#D9362B] font-bold text-white hover:bg-[#B4271D]"
          onClick={() => setShowAddDialog(true)}
        >
          <Plus className="size-4" />
          Thêm địa chỉ mới
        </Button>
      </CardHeader>

      <CardContent className="pt-5">
        {addressesQuery.isLoading ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {[1, 2].map((i) => (
              <div
                key={i}
                className="h-32 animate-pulse rounded-xl border bg-muted/40"
              />
            ))}
          </div>
        ) : addresses.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed border-[#E6D3BF] bg-[#FFFBF7] py-10 text-center">
            <MapPin className="size-9 text-[#D9362B]/60" />
            <p className="text-sm font-bold text-[#29211D]">
              Bạn chưa lưu địa chỉ giao hàng nào
            </p>
            <p className="max-w-sm text-xs text-muted-foreground">
              Thêm địa chỉ nhận hàng mặc định để tự động điền thông tin khi
              thanh toán đơn Pizza.
            </p>
            <Button
              type="button"
              size="sm"
              className="mt-1 gap-1.5 bg-[#D9362B] text-white hover:bg-[#B4271D]"
              onClick={() => setShowAddDialog(true)}
            >
              <Plus className="size-4" />
              Thêm địa chỉ đầu tiên
            </Button>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {addresses.map((addr) => (
              <div
                key={addr.id}
                className={`flex flex-col justify-between rounded-2xl border p-4 transition-all ${
                  addr.is_default
                    ? "border-[#D9362B] bg-[#FFF9F4] shadow-sm"
                    : "border-[#E6D3BF] bg-white hover:border-[#D9362B]/50"
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-bold text-[#29211D]">
                      <User className="size-4 text-[#D9362B]" />
                      <span>{addr.recipient_name}</span>
                    </div>
                    {addr.is_default && (
                      <Badge className="gap-1 bg-[#D9362B] text-[10px] font-bold text-white hover:bg-[#D9362B]">
                        <CheckCircle2 className="size-3" />
                        Mặc định
                      </Badge>
                    )}
                  </div>
                  <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                    <Phone className="size-3.5" />
                    {addr.phone}
                  </p>
                  <p className="text-xs leading-relaxed text-[#4A352A]">
                    {addr.address_line}, {addr.district}, {addr.city}
                  </p>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-end gap-1.5 border-t border-dashed pt-3">
                  {!addr.is_default && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 gap-1 text-xs"
                      disabled={updateMutation.isPending}
                      onClick={() =>
                        updateMutation.mutate({
                          addressId: addr.id,
                          body: { is_default: true },
                        })
                      }
                    >
                      <Star className="size-3 text-amber-500" />
                      Đặt mặc định
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 gap-1 text-xs"
                    onClick={() => openEdit(addr)}
                  >
                    <Edit3 className="size-3" />
                    Sửa
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 gap-1 text-xs text-destructive hover:bg-destructive/10"
                    disabled={deleteMutation.isPending}
                    onClick={() => deleteMutation.mutate(addr.id)}
                  >
                    <Trash2 className="size-3" />
                    Xóa
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>

      <AddAddressDialog
        open={showAddDialog}
        onOpenChange={setShowAddDialog}
        isPending={createMutation.isPending}
        onSubmit={(payload) => createMutation.mutate(payload)}
      />

      {/* Edit Address Dialog */}
      <Dialog
        open={Boolean(editingAddress)}
        onOpenChange={(open) => {
          if (!open) setEditingAddress(null)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Chỉnh sửa địa chỉ giao hàng</DialogTitle>
            <DialogDescription>
              Cập nhật thông tin người nhận và địa chỉ giao Pizza
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Tên người nhận *</Label>
              <Input
                value={editForm.recipient_name}
                onChange={(e) =>
                  setEditForm({ ...editForm, recipient_name: e.target.value })
                }
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Số điện thoại *</Label>
              <Input
                value={editForm.phone}
                onChange={(e) =>
                  setEditForm({ ...editForm, phone: e.target.value })
                }
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">
                Số nhà, tên đường *
              </Label>
              <Input
                value={editForm.address_line}
                onChange={(e) =>
                  setEditForm({ ...editForm, address_line: e.target.value })
                }
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Quận / Huyện *</Label>
                <Input
                  value={editForm.district}
                  onChange={(e) =>
                    setEditForm({ ...editForm, district: e.target.value })
                  }
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Tỉnh / TP</Label>
                <Input
                  value={editForm.city}
                  onChange={(e) =>
                    setEditForm({ ...editForm, city: e.target.value })
                  }
                />
              </div>
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium">
              <input
                type="checkbox"
                checked={editForm.is_default}
                onChange={(e) =>
                  setEditForm({ ...editForm, is_default: e.target.checked })
                }
              />
              Đặt làm địa chỉ giao hàng mặc định
            </label>
          </div>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditingAddress(null)}
            >
              Hủy
            </Button>
            <Button
              type="button"
              disabled={updateMutation.isPending}
              className="bg-[#D9362B] font-bold text-white hover:bg-[#B4271D]"
              onClick={handleSaveEdit}
            >
              {updateMutation.isPending ? "Đang lưu..." : "Lưu thay đổi"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
