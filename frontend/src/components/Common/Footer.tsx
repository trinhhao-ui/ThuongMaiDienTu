import { Link } from "@tanstack/react-router"
import { Clock, Mail, MapPin, Phone, ShieldCheck } from "lucide-react"
import { useState } from "react"

import { FreshlyBakedSeal } from "@/components/Common/BrandElements"
import { Logo } from "@/components/Common/Logo"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"

export function Footer() {
  const currentYear = new Date().getFullYear()
  const [legalOpen, setLegalOpen] = useState(false)

  return (
    <footer className="mt-16 border-t border-[#BB8050]/25 bg-[#29211D] text-[#FFF4E5]">
      <div className="mx-auto max-w-[1320px] px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid gap-10 md:grid-cols-2 lg:grid-cols-12">
          {/* Brand Column */}
          <div className="space-y-4 lg:col-span-4">
            <div className="flex items-center gap-3">
              <Logo variant="full" />
            </div>
            <p className="max-w-sm text-[14.5px] leading-relaxed text-[#E7D8C9]">
              UnoPizza — Thương hiệu pizza thủ công phong cách Ý hiện đại với
              công nghệ tùy chỉnh Pizza 3D trực quan, nướng mới mỗi ngày và giao
              tận nơi nóng hổi.
            </p>
            <div className="flex items-center gap-4 pt-1">
              <FreshlyBakedSeal className="size-16" variant="dark" />
              <div className="text-[13px] text-[#D7C3B0]">
                <p className="font-bold text-[#FFF4E5]">
                  Modern Italian Pizzeria
                </p>
                <p>Bột tươi ủ lạnh · Phô mai Mozzarella</p>
              </div>
            </div>
          </div>

          {/* Menu & Promos */}
          <div className="space-y-3 lg:col-span-2">
            <h3 className="text-[15px] font-extrabold tracking-wide text-[#F4C27F] uppercase">
              Thực đơn
            </h3>
            <ul className="space-y-2.5 text-[14.5px] text-[#E7D8C9]">
              <li>
                <Link to="/menu" className="transition hover:text-white">
                  Tất cả Pizza
                </Link>
              </li>
              <li>
                <Link
                  to="/menu"
                  search={{ category: "COMBO" } as never}
                  className="transition hover:text-white"
                >
                  Combo tiết kiệm
                </Link>
              </li>
              <li>
                <Link to="/promotions" className="transition hover:text-white">
                  Khuyến mãi &amp; Flash Sale
                </Link>
              </li>
              <li>
                <Link to="/booking" className="transition hover:text-white">
                  Đặt bàn &amp; Tiệc sinh nhật
                </Link>
              </li>
              <li>
                <Link to="/loyalty" className="transition hover:text-white">
                  Tích điểm thành viên
                </Link>
              </li>
            </ul>
          </div>

          {/* Customer Care */}
          <div className="space-y-3 lg:col-span-3">
            <h3 className="text-[15px] font-extrabold tracking-wide text-[#F4C27F] uppercase">
              Hỗ trợ khách hàng
            </h3>
            <ul className="space-y-2.5 text-[14.5px] text-[#E7D8C9]">
              <li>
                <Link to="/track" className="transition hover:text-white">
                  Theo dõi đơn hàng (Pizza Tracker)
                </Link>
              </li>
              <li>
                <Link to="/support" className="transition hover:text-white">
                  Trung tâm hỗ trợ &amp; Khiếu nại
                </Link>
              </li>
              <li>
                <Link to="/about" className="transition hover:text-white">
                  Câu chuyện thương hiệu &amp; Cửa hàng
                </Link>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => setLegalOpen(true)}
                  className="text-left transition hover:text-white hover:underline"
                >
                  Chính sách giao hàng, đổi trả &amp; bảo mật
                </button>
              </li>
            </ul>
          </div>

          {/* Contact & Hours */}
          <div className="space-y-3 lg:col-span-3">
            <h3 className="text-[15px] font-extrabold tracking-wide text-[#F4C27F] uppercase">
              Liên hệ UnoPizza
            </h3>
            <ul className="space-y-2.5 text-[14px] text-[#E7D8C9]">
              <li className="flex items-start gap-2.5">
                <Phone className="mt-0.5 size-4 shrink-0 text-[#D9362B]" />
                <span>
                  Hotline đặt bánh: <strong className="text-white">1900 6868</strong>
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <Mail className="mt-0.5 size-4 shrink-0 text-[#D9362B]" />
                <span>support@unopizza.vn</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Clock className="mt-0.5 size-4 shrink-0 text-[#D9362B]" />
                <span>Mở cửa: 09:00 – 22:30 (Thứ 2 – Chủ nhật)</span>
              </li>
              <li className="flex items-start gap-2.5">
                <MapPin className="mt-0.5 size-4 shrink-0 text-[#D9362B]" />
                <span>
                  Trụ sở chính: Số 01 Võ Văn Ngân, P. Linh Chiểu, TP. Thủ Đức,
                  TP. Hồ Chí Minh (Hệ thống chi nhánh UnoPizza)
                </span>
              </li>
              <li className="text-[12px] text-[#C8B6A6]">
                Đơn vị vận hành (mẫu học thuật): Công ty TNHH UnoPizza Việt Nam
                · MST/GPKD: 0310000000 (Sở KH&amp;ĐT TP.HCM cấp)
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom Legal Bar */}
        <div className="mt-10 flex flex-col items-center justify-between gap-3 border-t border-[#FFF4E5]/12 pt-6 text-center text-[13px] text-[#C8B6A6] sm:flex-row sm:text-left">
          <p>© {currentYear} UnoPizza — Modern Italian Pizzeria &amp; 3D Studio.</p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#74A671]/40 bg-[#74A671]/10 px-2.5 py-0.5 text-[12px] text-[#A8D5A3]">
              <ShieldCheck className="size-3.5 text-[#74A671]" />
              Mô phỏng Biểu trưng Thông báo Bộ Công Thương (NĐ 52/2013 &amp; NĐ 85/2021)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="size-4 text-[#74A671]" />
              Môi trường Sandbox học thuật — Không phát sinh giao dịch thật.
            </span>
            <Button
              type="button"
              variant="link"
              size="sm"
              className="h-auto p-0 text-[13px] text-[#F4C27F] underline"
              onClick={() => setLegalOpen(true)}
            >
              Điều khoản &amp; Bảo vệ Dữ liệu
            </Button>
          </div>
        </div>
      </div>

      <Dialog open={legalOpen} onOpenChange={setLegalOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>
              Điều khoản Giao dịch, Đổi trả &amp; Bảo vệ Dữ liệu Cá nhân
            </DialogTitle>
            <DialogDescription>
              Công khai thông tin theo Nghị định 52/2013/NĐ-CP (TMĐT) &amp; Nghị
              định 13/2023/NĐ-CP (Bảo vệ dữ liệu cá nhân).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 text-sm text-foreground">
            <section className="space-y-1">
              <h3 className="font-semibold">1. Chủ thể vận hành (Sandbox)</h3>
              <p className="text-muted-foreground">
                Nền tảng UnoPizza là hệ thống mô phỏng thương mại điện tử pizza
                chế biến nóng &amp; nguyên liệu DIY phục vụ mục đích học thuật,
                vận hành trong khu vực TP.HCM. Liên hệ: support@unopizza.vn.
              </p>
            </section>
            <section className="space-y-1">
              <h3 className="font-semibold">
                2. Chính sách Vận chuyển &amp; Thanh toán
              </h3>
              <p className="text-muted-foreground">
                Đơn <strong>Pizza Giao Ngay (INSTANT)</strong> giao nội thành
                TP.HCM. Đơn <strong>Nguyên Liệu &amp; DIY (STANDARD)</strong>{" "}
                giao theo từng gian hàng. Hỗ trợ COD và thanh toán trực tuyến
                VNPay Sandbox (tự động hủy nếu quá 15 phút chưa thanh toán).
              </p>
            </section>
            <section className="space-y-1">
              <h3 className="font-semibold">
                3. Chính sách Hủy đơn, Đổi trả &amp; Hoàn tiền
              </h3>
              <p className="text-muted-foreground">
                Khách hàng được tự hủy đơn khi trạng thái còn{" "}
                <strong>Chờ xác nhận (PENDING)</strong>. Thực phẩm chế biến
                nóng không áp dụng hoàn trả sau khi đã giao thành công trừ
                trường hợp lỗi chất lượng từ cửa hàng.
              </p>
            </section>
            <section className="space-y-1">
              <h3 className="font-semibold">
                4. Bảo vệ Dữ liệu Cá nhân (NĐ 13/2023/NĐ-CP)
              </h3>
              <p className="text-muted-foreground">
                Dữ liệu cá nhân chỉ được sử dụng để xử lý đơn hàng và giao vận.
                Bạn có quyền xóa tài khoản tại <strong>Cài đặt → Xóa tài khoản</strong>.
              </p>
            </section>
          </div>
        </DialogContent>
      </Dialog>
    </footer>
  )
}
