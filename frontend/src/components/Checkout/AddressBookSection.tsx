import { MapPin, Plus, Star, Trash2 } from "lucide-react"

import type { UserAddressPublic } from "@/client"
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
import { Label } from "@/components/ui/label"

export interface ShippingAddressDraft {
  recipientName: string
  phone: string
  addressLine: string
  district: string
  wardCode?: string
  city: string
}

interface AddressBookSectionProps {
  savedAddresses: UserAddressPublic[]
  selectedAddressId: string | null
  draft: ShippingAddressDraft
  validationError: string | null
  onChangeDraft: (patch: Partial<ShippingAddressDraft>) => void
  onSelectAddress: (addr: UserAddressPublic) => void
  onOpenAddDialog: () => void
  onSetDefault: (id: string) => void
  onDelete: (id: string) => void
  isUpdatingDefault: boolean
  isDeleting: boolean
}

export function AddressBookSection({
  savedAddresses,
  selectedAddressId,
  draft,
  validationError,
  onChangeDraft,
  onSelectAddress,
  onOpenAddDialog,
  onSetDefault,
  onDelete,
  isUpdatingDefault,
  isDeleting,
}: AddressBookSectionProps) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-lg">
              <MapPin className="size-5 text-orange-600" />
              Sổ địa chỉ giao hàng
            </CardTitle>
            <CardDescription>
              Chọn nhanh địa chỉ đã lưu hoặc thêm mới — phí ship 3PL sẽ tự động
              tính lại theo quận
            </CardDescription>
          </div>
          <Button
            size="sm"
            variant="outline"
            className="gap-1.5"
            onClick={onOpenAddDialog}
          >
            <Plus className="size-4" />
            Thêm địa chỉ mới
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {savedAddresses.length > 0 && (
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {savedAddresses.map((addr) => {
              const isSelected = selectedAddressId === addr.id
              return (
                <div
                  key={addr.id}
                  className={`flex flex-col justify-between rounded-lg border p-3 text-xs transition ${
                    isSelected
                      ? "border-orange-500 bg-orange-50/50 dark:bg-orange-950/20"
                      : "hover:border-muted-foreground/40"
                  }`}
                >
                  <button
                    type="button"
                    className="text-left"
                    onClick={() => onSelectAddress(addr)}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-sm font-semibold">
                        {addr.recipient_name}
                      </span>
                      {addr.is_default && (
                        <Badge className="bg-emerald-600 text-[10px] text-white">
                          Mặc định
                        </Badge>
                      )}
                    </div>
                    <p className="mt-0.5 text-muted-foreground">{addr.phone}</p>
                    <p className="mt-1 text-foreground">
                      {addr.address_line}, {addr.district}, {addr.city}
                    </p>
                  </button>
                  <div className="mt-2 flex items-center justify-end gap-1 border-t pt-2">
                    {!addr.is_default && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-6 gap-1 px-2 text-[11px]"
                        disabled={isUpdatingDefault}
                        onClick={() => onSetDefault(addr.id)}
                      >
                        <Star className="size-3" />
                        Đặt mặc định
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 gap-1 px-2 text-[11px] text-destructive"
                      disabled={isDeleting}
                      onClick={() => onDelete(addr.id)}
                    >
                      <Trash2 className="size-3" />
                      Xóa
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>
        )}

        <div className="grid gap-3 border-t pt-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="checkout-recipient">Người nhận</Label>
            <Input
              id="checkout-recipient"
              placeholder="Họ và tên người nhận"
              value={draft.recipientName}
              onChange={(e) => onChangeDraft({ recipientName: e.target.value })}
            />
          </div>
          <div>
            <Label htmlFor="checkout-phone">Số điện thoại</Label>
            <Input
              id="checkout-phone"
              placeholder="vd: 0909123456"
              value={draft.phone}
              onChange={(e) => onChangeDraft({ phone: e.target.value })}
            />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="checkout-address">Địa chỉ cụ thể</Label>
            <Input
              id="checkout-address"
              placeholder="Số nhà, tên đường, phường..."
              value={draft.addressLine}
              onChange={(e) => onChangeDraft({ addressLine: e.target.value })}
            />
          </div>
          <div>
            <Label htmlFor="checkout-district">Quận / Huyện</Label>
            <Input
              id="checkout-district"
              placeholder="vd: Quận 1"
              value={draft.district}
              onChange={(e) => onChangeDraft({ district: e.target.value })}
            />
          </div>
          <div>
            <Label htmlFor="checkout-city">Tỉnh / Thành phố</Label>
            <Input
              id="checkout-city"
              placeholder="TP.HCM"
              value={draft.city}
              onChange={(e) => onChangeDraft({ city: e.target.value })}
            />
          </div>
        </div>
        {validationError && (
          <p className="text-xs font-medium text-destructive">
            {validationError}
          </p>
        )}
      </CardContent>
    </Card>
  )
}
