import { Save, Store as StoreIcon } from "lucide-react"
import { useEffect, useState } from "react"

import type { StorePublic, StoreUpdate } from "@/client"
import { VN_PHONE_REGEX } from "@/components/Checkout/AddAddressDialog"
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

interface MerchantSettingsTabProps {
  store: StorePublic
  isSaving: boolean
  onSave: (body: StoreUpdate) => void
}

function toTimeInput(value?: string | null): string {
  if (!value) return "09:00"
  return value.slice(0, 5)
}

export function MerchantSettingsTab({
  store,
  isSaving,
  onSave,
}: MerchantSettingsTabProps) {
  const [name, setName] = useState(store.name)
  const [description, setDescription] = useState(store.description ?? "")
  const [phone, setPhone] = useState(store.phone ?? "")
  const [address, setAddress] = useState(store.address)
  const [district, setDistrict] = useState(store.district)
  const [openTime, setOpenTime] = useState(toTimeInput(store.open_time))
  const [closeTime, setCloseTime] = useState(toTimeInput(store.close_time))
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setName(store.name)
    setDescription(store.description ?? "")
    setPhone(store.phone ?? "")
    setAddress(store.address)
    setDistrict(store.district)
    setOpenTime(toTimeInput(store.open_time))
    setCloseTime(toTimeInput(store.close_time))
  }, [store])

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const cleanPhone = phone.replace(/\s+/g, "")
    if (cleanPhone && !VN_PHONE_REGEX.test(cleanPhone)) {
      setError("Số điện thoại quán không hợp lệ (vd: 0909123456)")
      return
    }
    if (!name.trim() || !address.trim() || !district.trim()) {
      setError("Vui lòng nhập đầy đủ tên quán, địa chỉ và quận/huyện")
      return
    }
    setError(null)
    onSave({
      name: name.trim(),
      description: description.trim() || null,
      phone: cleanPhone || null,
      address: address.trim(),
      district: district.trim(),
      open_time: `${openTime}:00`,
      close_time: `${closeTime}:00`,
    })
  }

  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <StoreIcon className="size-5 text-orange-600" />
          Cài đặt thông tin gian hàng
        </CardTitle>
        <CardDescription>
          Cập nhật tên quán, địa chỉ lấy hàng 3PL, số điện thoại liên hệ và
          khung giờ hoạt động.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="store-name">Tên cửa hàng *</Label>
              <Input
                id="store-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="store-phone">Số điện thoại quán</Label>
              <Input
                id="store-phone"
                placeholder="vd: 0909123456"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value)
                  setError(null)
                }}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="store-desc">Mô tả cửa hàng</Label>
            <Input
              id="store-desc"
              placeholder="Giới thiệu phong cách pizza hoặc thế mạnh của quán..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="store-address">Địa chỉ cụ thể *</Label>
              <Input
                id="store-address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="store-district">Quận / Huyện (TP.HCM) *</Label>
              <Input
                id="store-district"
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="store-open">Giờ mở cửa</Label>
              <Input
                id="store-open"
                type="time"
                value={openTime}
                onChange={(e) => setOpenTime(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="store-close">Giờ đóng cửa</Label>
              <Input
                id="store-close"
                type="time"
                value={closeTime}
                onChange={(e) => setCloseTime(e.target.value)}
              />
            </div>
          </div>

          {error && (
            <p className="text-xs font-medium text-destructive">{error}</p>
          )}

          <div className="flex justify-end pt-2">
            <Button
              type="submit"
              className="gap-1.5 bg-orange-600 hover:bg-orange-700"
              disabled={isSaving}
            >
              <Save className="size-4" />
              {isSaving ? "Đang lưu..." : "Lưu cài đặt quán"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
