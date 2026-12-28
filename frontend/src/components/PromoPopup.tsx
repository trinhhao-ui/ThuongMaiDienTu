import { useNavigate } from "@tanstack/react-router"
import { Check, Clock, Copy, Flame, Sparkles, X } from "lucide-react"
import { useEffect, useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"

const PROMO_STORAGE_KEY = "unopizza_promo_seen_v1"
const PROMO_CODE = "UNOPIZZA30"

export function PromoPopup() {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    const alreadySeen = sessionStorage.getItem(PROMO_STORAGE_KEY)
    if (!alreadySeen) {
      const timer = window.setTimeout(() => setOpen(true), 220)
      return () => window.clearTimeout(timer)
    }
  }, [])

  useEffect(() => {
    const onShowPromo = () => setOpen(true)
    window.addEventListener("unopizza:show-promo", onShowPromo)
    return () => window.removeEventListener("unopizza:show-promo", onShowPromo)
  }, [])

  const handleClose = () => {
    sessionStorage.setItem(PROMO_STORAGE_KEY, "1")
    setOpen(false)
  }

  const handleOrderNow = () => {
    sessionStorage.setItem(PROMO_STORAGE_KEY, "1")
    setOpen(false)
    navigate({ to: "/builder", search: { editItemId: undefined } })
  }

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(PROMO_CODE)
      setCopied(true)
      toast.success(`Đã sao chép mã ${PROMO_CODE} (Giảm 30%)!`)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.info(`Mã giảm giá: ${PROMO_CODE}`)
    }
  }

  if (!open) return null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Ưu đãi khuyến mãi UnoPizza giảm 30%"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-[3px] animate-in fade-in duration-300"
      onClick={handleClose}
    >
      <div
        className="relative flex w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-[#F0D9BF]/40 bg-[#FFFDF9] shadow-[0_30px_90px_rgba(0,0,0,0.45)] animate-in zoom-in-95 duration-300 md:flex-row"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top-right Close (X) button */}
        <button
          type="button"
          onClick={handleClose}
          aria-label="Đóng thông báo khuyến mãi"
          className="absolute top-3.5 right-3.5 z-20 flex size-9 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-sm transition hover:scale-105 hover:bg-[#C83E2B]"
        >
          <X className="size-5" />
        </button>

        {/* LEFT / TOP: 58% Large Photorealistic Pizza Area */}
        <div className="relative h-64 w-full shrink-0 overflow-hidden bg-[#2A1810] sm:h-72 md:h-auto md:w-[58%]">
          <img
            src="/images/promo-popup-pizza.jpg"
            alt="UnoPizza nướng củi phô mai kéo sợi nóng hổi"
            className="h-full w-full object-cover object-center transition-transform duration-700 hover:scale-105"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#24130B]/70 via-transparent to-black/20" />
          <div className="absolute top-4 left-4 flex items-center gap-1.5 rounded-full bg-[#C83E2B] px-3.5 py-1.5 text-xs font-bold tracking-wider text-white shadow-lg">
            <Flame className="size-3.5 fill-amber-300 text-amber-300" />
            HOT DEAL – PIZZA TIME!
          </div>
          <div className="absolute right-4 bottom-4 left-4 flex items-center justify-between text-white">
            <div>
              <p className="font-serif text-lg font-bold drop-shadow">
                UnoPizza Artisan 450°C
              </p>
              <p className="text-xs text-amber-100/90">
                Bột ủ lạnh 48h · Phô mai Mozzarella tươi Ý
              </p>
            </div>
            <span className="rounded-xl bg-amber-400 px-3 py-1 text-xs font-extrabold text-[#3B261D] shadow">
              -30%
            </span>
          </div>
        </div>

        {/* RIGHT / BOTTOM: 42% Promo Offer, Code & CTA */}
        <div className="flex flex-1 flex-col justify-between bg-gradient-to-b from-[#FFFDF9] to-[#FAF1E4] p-6 sm:p-7">
          <div className="pr-8">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#FCECE8] px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#C83E2B]">
              <Sparkles className="size-3.5" />
              Ưu đãi đặc biệt dành riêng cho bạn
            </div>

            <div className="mt-4">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#7A5C48]">
                Khuyến mãi khai trương
              </p>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="font-serif text-5xl font-extrabold tracking-tight text-[#C83E2B]">
                  GIẢM 30%
                </span>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-[#5C3D2E]">
                Áp dụng cho toàn bộ đơn <strong>Tự tạo Pizza</strong> &amp; Thực
                đơn nướng củi từ <strong>100.000đ</strong> (giảm tối đa{" "}
                <strong>100.000đ</strong>).
              </p>
            </div>

            {/* Promo Code Copy Box */}
            <div className="mt-4 flex items-center justify-between rounded-xl border-2 border-dashed border-[#E8922D] bg-white px-3.5 py-2.5">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-[#8C7362]">
                  Mã giảm giá
                </p>
                <p className="font-mono text-lg font-extrabold tracking-wider text-[#3B261D]">
                  {PROMO_CODE}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleCopyCode}
                className="gap-1.5 border-[#E8922D] text-[#B85E00] hover:bg-amber-50"
              >
                {copied ? (
                  <>
                    <Check className="size-3.5" />
                    Đã chép
                  </>
                ) : (
                  <>
                    <Copy className="size-3.5" />
                    Sao chép
                  </>
                )}
              </Button>
            </div>

            <div className="mt-3 flex items-center gap-1.5 text-xs text-[#7A5C48]">
              <Clock className="size-3.5 text-[#E8922D]" />
              <span>Thời hạn ưu đãi: Đến hết 31/12/2026</span>
            </div>
          </div>

          <div className="mt-6 flex flex-col gap-2">
            <Button
              type="button"
              size="lg"
              onClick={handleOrderNow}
              className="w-full rounded-xl bg-[#C83E2B] py-5 text-sm font-extrabold tracking-wide text-white shadow-lg transition hover:bg-[#A93120]"
            >
              ĐẶT PIZZA NGAY
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleClose}
              className="w-full text-xs text-[#7A5C48] hover:text-[#3B261D]"
            >
              Đóng và khám phá trang chủ
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
