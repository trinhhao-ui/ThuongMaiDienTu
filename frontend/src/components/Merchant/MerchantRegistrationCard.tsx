import { Store as StoreIcon } from "lucide-react"
import { useState } from "react"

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

interface MerchantRegistrationCardProps {
  isPending: boolean
  onRegister: (payload: {
    name: string
    address: string
    district: string
    phone: string | null
    description: string | null
  }) => void
}

export function MerchantRegistrationCard({
  isPending,
  onRegister,
}: MerchantRegistrationCardProps) {
  const [storeName, setStoreName] = useState("")
  const [storeAddress, setStoreAddress] = useState("")
  const [storeDistrict, setStoreDistrict] = useState("Quận 1")
  const [storePhone, setStorePhone] = useState("")
  const [storeDesc, setStoreDesc] = useState("")

  return (
    <Card className="mx-auto max-w-xl">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <StoreIcon className="size-5 text-orange-600" />
          Đăng ký Gian hàng Merchant trên Unopizza
        </CardTitle>
        <CardDescription>
          Sau khi gửi đăng ký, gian hàng sẽ ở trạng thái Chờ duyệt cho tới khi
          Admin phê duyệt.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div>
          <Label>Tên quán Pizza / Thương hiệu</Label>
          <Input
            placeholder="vd: Venezia Woodfire Pizza"
            value={storeName}
            onChange={(e) => setStoreName(e.target.value)}
          />
        </div>
        <div>
          <Label>Số điện thoại liên hệ lấy hàng (3PL)</Label>
          <Input
            placeholder="vd: 0901234567"
            value={storePhone}
            onChange={(e) => setStorePhone(e.target.value)}
          />
        </div>
        <div>
          <Label>Địa chỉ</Label>
          <Input
            placeholder="vd: 22 Lê Lợi"
            value={storeAddress}
            onChange={(e) => setStoreAddress(e.target.value)}
          />
        </div>
        <div>
          <Label>Quận / Huyện</Label>
          <Input
            value={storeDistrict}
            onChange={(e) => setStoreDistrict(e.target.value)}
          />
        </div>
        <div>
          <Label>Mô tả ngắn</Label>
          <Input
            placeholder="Chuyên Pizza nướng củi & nguyên liệu thủ công"
            value={storeDesc}
            onChange={(e) => setStoreDesc(e.target.value)}
          />
        </div>
        <Button
          className="w-full bg-orange-600 hover:bg-orange-700"
          disabled={!storeName.trim() || !storeAddress.trim() || isPending}
          onClick={() =>
            onRegister({
              name: storeName.trim(),
              address: storeAddress.trim(),
              district: storeDistrict.trim(),
              phone: storePhone.trim() || null,
              description: storeDesc.trim() || null,
            })
          }
        >
          Gửi đăng ký gian hàng
        </Button>
      </CardContent>
    </Card>
  )
}
