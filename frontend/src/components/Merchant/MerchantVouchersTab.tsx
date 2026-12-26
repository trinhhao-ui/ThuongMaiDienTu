import { TicketPercent } from "lucide-react"
import { useState } from "react"

import type { DiscountType, VoucherCreate, VoucherPublic } from "@/client"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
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
import { formatVnd } from "@/lib/format"

interface MerchantVouchersTabProps {
  vouchers: VoucherPublic[]
  isCreating: boolean
  isUpdating: boolean
  onCreateVoucher: (body: VoucherCreate) => void
  onToggleActive: (voucherId: string, isActive: boolean) => void
}

export function MerchantVouchersTab({
  vouchers,
  isCreating,
  isUpdating,
  onCreateVoucher,
  onToggleActive,
}: MerchantVouchersTabProps) {
  const [vCode, setVCode] = useState("")
  const [vType, setVType] = useState<DiscountType>("FIXED")
  const [vValue, setVValue] = useState("20000")
  const [vMinOrder, setVMinOrder] = useState("100000")
  const [vMaxDiscount, setVMaxDiscount] = useState("50000")
  const [vUsageLimit, setVUsageLimit] = useState("100")
  const [vPerUser, setVPerUser] = useState("1")
  const [vDaysValid, setVDaysValid] = useState("30")

  const handleCreate = () => {
    const now = new Date()
    const days = Math.max(1, Number(vDaysValid) || 30)
    const end = new Date(now.getTime() + days * 24 * 60 * 60 * 1000)
    onCreateVoucher({
      code: vCode.trim().toUpperCase(),
      discount_type: vType,
      discount_value: Math.max(1, Number(vValue) || 1),
      min_order_amount: Math.max(0, Number(vMinOrder) || 0),
      max_discount:
        vType === "PERCENT"
          ? Math.max(1000, Number(vMaxDiscount) || 50000)
          : null,
      usage_limit: Math.max(1, Number(vUsageLimit) || 100),
      max_uses_per_user: Math.max(1, Number(vPerUser) || 1),
      valid_from: now.toISOString(),
      valid_to: end.toISOString(),
    })
    setVCode("")
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <TicketPercent className="size-4 text-orange-600" />
            Phát hành Voucher riêng của quán
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <Label>Mã voucher</Label>
            <Input
              placeholder="vd: QUAN25K"
              value={vCode}
              onChange={(e) => setVCode(e.target.value)}
            />
          </div>
          <div>
            <Label>Loại giảm giá</Label>
            <select
              className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              value={vType}
              onChange={(e) => setVType(e.target.value as DiscountType)}
            >
              <option value="FIXED">Giảm tiền (FIXED)</option>
              <option value="PERCENT">Phần trăm (%)</option>
              <option value="FREESHIP">Trợ giá ship quán (FREESHIP)</option>
            </select>
          </div>
          <div>
            <Label>
              {vType === "PERCENT" ? "Phần trăm (%)" : "Giá trị (VND)"}
            </Label>
            <Input
              type="number"
              min={1}
              value={vValue}
              onChange={(e) => setVValue(e.target.value)}
            />
          </div>
          <div>
            <Label>Đơn tối thiểu (VND)</Label>
            <Input
              type="number"
              min={0}
              value={vMinOrder}
              onChange={(e) => setVMinOrder(e.target.value)}
            />
          </div>
          {vType === "PERCENT" && (
            <div>
              <Label>Giảm tối đa (VND)</Label>
              <Input
                type="number"
                min={1000}
                value={vMaxDiscount}
                onChange={(e) => setVMaxDiscount(e.target.value)}
              />
            </div>
          )}
          <div>
            <Label>Tổng lượt dùng</Label>
            <Input
              type="number"
              min={1}
              value={vUsageLimit}
              onChange={(e) => setVUsageLimit(e.target.value)}
            />
          </div>
          <div>
            <Label>Lượt / khách</Label>
            <Input
              type="number"
              min={1}
              value={vPerUser}
              onChange={(e) => setVPerUser(e.target.value)}
            />
          </div>
          <div>
            <Label>Hiệu lực (ngày)</Label>
            <Input
              type="number"
              min={1}
              value={vDaysValid}
              onChange={(e) => setVDaysValid(e.target.value)}
            />
          </div>
          <div className="flex items-end">
            <Button
              className="w-full bg-orange-600 hover:bg-orange-700"
              disabled={!vCode.trim() || isCreating}
              onClick={handleCreate}
            >
              Phát hành Voucher Quán
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className="w-full min-w-0">
        <CardContent className="w-full min-w-0 overflow-x-auto pt-6">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Mã</TableHead>
                <TableHead>Loại</TableHead>
                <TableHead>Giá trị</TableHead>
                <TableHead>Đơn tối thiểu</TableHead>
                <TableHead>Lượt dùng</TableHead>
                <TableHead>Trạng thái</TableHead>
                <TableHead className="text-right">Thao tác</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {vouchers.map((v) => (
                <TableRow key={v.id}>
                  <TableCell className="font-mono font-semibold">
                    {v.code}
                  </TableCell>
                  <TableCell>{v.discount_type}</TableCell>
                  <TableCell>
                    {v.discount_type === "PERCENT"
                      ? `${v.discount_value}%`
                      : formatVnd(v.discount_value)}
                  </TableCell>
                  <TableCell>{formatVnd(v.min_order_amount)}</TableCell>
                  <TableCell>
                    {v.used_count} / {v.usage_limit} (tối đa{" "}
                    {v.max_uses_per_user ?? 1}/khách)
                  </TableCell>
                  <TableCell>
                    <Badge variant={v.is_active ? "default" : "secondary"}>
                      {v.is_active ? "Đang bật" : "Đã tắt"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isUpdating}
                      onClick={() => onToggleActive(v.id, !v.is_active)}
                    >
                      {v.is_active ? "Tạm tắt" : "Bật lại"}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}
