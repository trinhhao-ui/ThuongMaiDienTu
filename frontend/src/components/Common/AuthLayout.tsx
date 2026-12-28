import { Flame } from "lucide-react"

import { Appearance } from "@/components/Common/Appearance"
import { Logo } from "@/components/Common/Logo"
import { Footer } from "./Footer"

interface AuthLayoutProps {
  children: React.ReactNode
}

export function AuthLayout({ children }: AuthLayoutProps) {
  return (
    <div className="grid min-h-svh lg:grid-cols-2">
      <div className="relative hidden overflow-hidden bg-[#24130B] lg:flex lg:flex-col lg:justify-between">
        <img
          src="/images/hero-pizza.jpg"
          alt="UnoPizza nướng củi 450°C nóng hổi phô mai kéo sợi"
          className="absolute inset-0 h-full w-full object-cover object-center transition-transform duration-700 hover:scale-105"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#1D0F08]/90 via-[#1D0F08]/30 to-[#1D0F08]/55" />

        <div className="relative z-10 p-8">
          <div className="inline-flex items-center rounded-2xl bg-black/40 px-4 py-2.5 backdrop-blur-md">
            <Logo variant="full" className="h-9" />
          </div>
        </div>

        <div className="relative z-10 space-y-3 p-10 text-white">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-[#C83E2B] px-3.5 py-1 text-xs font-bold tracking-wider text-white shadow-lg">
            <Flame className="size-3.5 fill-amber-300 text-amber-300" />
            LÒ CỦI 450°C · GIAO NÓNG 20–35 PHÚT
          </div>
          <h2 className="text-3xl font-extrabold leading-tight drop-shadow-md">
            Pizza thủ công nóng giòn,
            <br />
            tự tay sáng tạo theo gu của bạn.
          </h2>
          <p className="max-w-md text-sm leading-relaxed text-amber-100/90">
            Đăng nhập để lưu cấu hình Pizza Tự Tạo, theo dõi đơn giao hỏa tốc và
            nhận ngay ưu đãi <strong className="text-amber-300">GIẢM 30%</strong>{" "}
            với mã <strong className="font-mono text-amber-300">UNOPIZZA30</strong>.
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-4 p-6 md:p-10">
        <div className="flex justify-end">
          <Appearance />
        </div>
        <div className="flex flex-1 items-center justify-center">
          <div className="w-full max-w-xs">{children}</div>
        </div>
        <Footer />
      </div>
    </div>
  )
}
