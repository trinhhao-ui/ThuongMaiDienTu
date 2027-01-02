import { MapPin } from "lucide-react"
import { useEffect, useState } from "react"

import type { UserAddressPublic } from "@/client"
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
import type { AddressPayload } from "@/hooks/useAddressBook"
import { VN_PHONE_REGEX } from "@/lib/format"

export { VN_PHONE_REGEX }

interface AddAddressDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  isPending: boolean
  initialAddress?: UserAddressPublic | null
  onSubmit: (payload: AddressPayload) => void
}

export function AddAddressDialog({
  open,
  onOpenChange,
  isPending,
  initialAddress = null,
  onSubmit,
}: AddAddressDialogProps) {
  const isEditing = Boolean(initialAddress)
  const [recipient, setRecipient] = useState("")
  const [phone, setPhone] = useState("")
  const [line, setLine] = useState("")
  const [district, setDistrict] = useState("Quận 3")
  const [city, setCity] = useState("TP.HCM")
  const [isDefault, setIsDefault] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) {
      setError(null)
      return
    }
    if (initialAddress) {
      setRecipient(initialAddress.recipient_name)
      setPhone(initialAddress.phone)
      setLine(initialAddress.address_line)
      setDistrict(initialAddress.district)
      setCity(initialAddress.city || "TP.HCM")
      setIsDefault(Boolean(initialAddress.is_default))
    } else {
      setRecipient("")
      setPhone("")
      setLine("")
      setDistrict("Quận 3")
      setCity("TP.HCM")
      setIsDefault(false)
    }
    setError(null)
  }, [open, initialAddress])

  const handleSave = () => {
    const cleanPhone = phone.replace(/\s+/g, "")
    if (!VN_PHONE_REGEX.test(cleanPhone)) {
      setError("Số điện thoại VN không hợp lệ (vd: 0909123456)")
      return
    }
    setError(null)
    onSubmit({
      recipient_name: recipient.trim(),
      phone: cleanPhone,
      address_line: line.trim(),
      district: district.trim(),
      city: city.trim() || "TP.HCM",
      is_default: isDefault,
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <MapPin className="size-5 text-orange-600" />
            {isEditing
              ? "Chỉnh sửa địa chỉ giao hàng"
              : "Thêm địa chỉ giao hàng mới"}
          </DialogTitle>
          <DialogDescription>
            {isEditing
              ? "Cập nhật thông tin người nhận và địa chỉ giao Pizza."
              : "Lưu địa chỉ vào sổ địa chỉ để tự động tính phí ship 3PL cho các lần đặt sau."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label>Người nhận</Label>
            <Input
              placeholder="vd: Trần Gia Bảo"
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
            />
          </div>
          <div>
            <Label>Số điện thoại</Label>
            <Input
              placeholder="vd: 0909123456"
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value)
                setError(null)
              }}
            />
          </div>
          <div>
            <Label>Địa chỉ cụ thể</Label>
            <Input
              placeholder="vd: 45 Võ Văn Tần"
              value={line}
              onChange={(e) => setLine(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Quận / Huyện</Label>
              <Input
                placeholder="vd: Quận 3"
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
              />
            </div>
            <div>
              <Label>Tỉnh / Thành phố</Label>
              <Input value={city} onChange={(e) => setCity(e.target.value)} />
            </div>
          </div>
          <Label className="flex cursor-pointer items-center gap-2 text-sm">
            <Checkbox
              checked={isDefault}
              onCheckedChange={(v) => setIsDefault(Boolean(v))}
            />
            Đặt làm địa chỉ mặc định
          </Label>
          {error && (
            <p className="text-xs font-medium text-destructive">{error}</p>
          )}
          <Button
            className="w-full bg-orange-600 hover:bg-orange-700"
            disabled={
              !recipient.trim() ||
              !phone.trim() ||
              !line.trim() ||
              !district.trim() ||
              isPending
            }
            onClick={handleSave}
          >
            {isPending
              ? "Đang lưu..."
              : isEditing
                ? "Lưu thay đổi"
                : "Lưu địa chỉ"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
