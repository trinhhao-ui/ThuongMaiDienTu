import { XCircle } from "lucide-react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

const PRESET_CANCEL_REASONS = [
  "Đổi ý không muốn đặt nữa",
  "Muốn thay đổi món ăn / số lượng",
  "Muốn cập nhật địa chỉ giao hàng",
  "Thời gian giao dự kiến quá lâu",
]

interface CancelOrderDialogProps {
  open: boolean
  onClose: () => void
  isPending: boolean
  onConfirm: (reason: string) => void
}

export function CancelOrderDialog({
  open,
  onClose,
  isPending,
  onConfirm,
}: CancelOrderDialogProps) {
  const [selectedReason, setSelectedReason] = useState(PRESET_CANCEL_REASONS[0])
  const [customReason, setCustomReason] = useState("")

  const handleConfirm = () => {
    const finalReason = customReason.trim() || selectedReason
    onConfirm(finalReason)
    setCustomReason("")
    setSelectedReason(PRESET_CANCEL_REASONS[0])
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-destructive">
            <XCircle className="size-5" />
            Chọn lý do hủy đơn hàng
          </DialogTitle>
          <DialogDescription>
            Tồn kho và mã giảm giá (nếu có) sẽ tự động hoàn trả ngay sau khi
            hủy. Đơn đã thanh toán trực tuyến sẽ tự động tạo yêu cầu hoàn tiền.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-2">
            {PRESET_CANCEL_REASONS.map((reason) => (
              <label
                key={reason}
                className="flex cursor-pointer items-center gap-2 rounded-md border p-2.5 text-sm hover:bg-muted/50"
              >
                <input
                  type="radio"
                  name="cancelReason"
                  checked={selectedReason === reason}
                  onChange={() => setSelectedReason(reason)}
                />
                <span>{reason}</span>
              </label>
            ))}
          </div>
          <div>
            <Label>Hoặc nhập lý do khác (tùy chọn)</Label>
            <Input
              placeholder="Nhập chi tiết lý do hủy đơn..."
              value={customReason}
              onChange={(e) => setCustomReason(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={onClose}>
              Quay lại
            </Button>
            <Button
              variant="destructive"
              disabled={isPending}
              onClick={handleConfirm}
            >
              Xác nhận hủy đơn
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
