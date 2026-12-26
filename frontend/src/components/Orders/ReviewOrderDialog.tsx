import { CheckCircle2, Star } from "lucide-react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

interface ReviewOrderDialogProps {
  open: boolean
  onClose: () => void
  isPending: boolean
  onSubmit: (rating: number, comment: string | null) => void
}

const RATING_LABELS: Record<number, string> = {
  1: "Rất tệ",
  2: "Chưa hài lòng",
  3: "Bình thường",
  4: "Ngon, hài lòng",
  5: "Tuyệt vời!",
}

export function ReviewOrderDialog({
  open,
  onClose,
  isPending,
  onSubmit,
}: ReviewOrderDialogProps) {
  const [rating, setRating] = useState(5)
  const [comment, setComment] = useState("")

  const handleSubmit = () => {
    onSubmit(rating, comment.trim() || null)
    setRating(5)
    setComment("")
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CheckCircle2 className="size-5 text-emerald-600" />
            Đánh giá đơn hàng hoàn tất
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Mức độ hài lòng</Label>
            <div className="flex items-center gap-2">
              {[1, 2, 3, 4, 5].map((starVal) => (
                <button
                  key={starVal}
                  type="button"
                  aria-label={`Chọn ${starVal} sao`}
                  onClick={() => setRating(starVal)}
                  className="rounded p-1 transition hover:scale-110"
                >
                  <Star
                    className={`size-7 ${
                      starVal <= rating
                        ? "fill-amber-400 text-amber-500"
                        : "text-muted-foreground/40"
                    }`}
                  />
                </button>
              ))}
              <span className="ml-2 text-sm font-medium text-amber-600">
                {rating}/5 · {RATING_LABELS[rating]}
              </span>
            </div>
          </div>
          <div>
            <Label>Nhận xét của bạn</Label>
            <Input
              placeholder="Bánh nóng giòn, giao hàng nhanh..."
              value={comment}
              onChange={(e) => setComment(e.target.value)}
            />
          </div>
          <Button
            className="w-full bg-orange-600 hover:bg-orange-700"
            disabled={isPending}
            onClick={handleSubmit}
          >
            Gửi đánh giá
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
