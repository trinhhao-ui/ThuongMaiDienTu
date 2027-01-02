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

import type { UserAddressPublic } from "@/client"
import { AddAddressDialog } from "@/components/Checkout/AddAddressDialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { useAddressBook } from "@/hooks/useAddressBook"

export function AccountAddressBook() {
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingAddress, setEditingAddress] =
    useState<UserAddressPublic | null>(null)

  const {
    addressesQuery,
    addresses,
    createAddressMutation,
    updateAddressMutation,
    setDefaultAddressMutation,
    deleteAddressMutation,
  } = useAddressBook({
    onCreated: () => setDialogOpen(false),
    onUpdated: () => {
      setDialogOpen(false)
      setEditingAddress(null)
    },
  })

  const openCreate = () => {
    setEditingAddress(null)
    setDialogOpen(true)
  }

  const openEdit = (addr: UserAddressPublic) => {
    setEditingAddress(addr)
    setDialogOpen(true)
  }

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
          onClick={openCreate}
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
              onClick={openCreate}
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
                      disabled={setDefaultAddressMutation.isPending}
                      onClick={() => setDefaultAddressMutation.mutate(addr.id)}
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
                    disabled={deleteAddressMutation.isPending}
                    onClick={() => deleteAddressMutation.mutate(addr.id)}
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
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open)
          if (!open) setEditingAddress(null)
        }}
        initialAddress={editingAddress}
        isPending={
          createAddressMutation.isPending || updateAddressMutation.isPending
        }
        onSubmit={(payload) => {
          if (editingAddress) {
            updateAddressMutation.mutate({
              addressId: editingAddress.id,
              body: payload,
            })
          } else {
            createAddressMutation.mutate(payload)
          }
        }}
      />
    </Card>
  )
}
