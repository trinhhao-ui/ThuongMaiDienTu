import { Link } from "@tanstack/react-router"
import { Clock, Mail, MapPin, Phone, Pizza } from "lucide-react"

export function Footer() {
  return (
    <footer className="mt-12 border-t border-[#E6D8C5] bg-[#2F1E16] text-[#EFE4D6]">
      <div className="mx-auto grid max-w-7xl gap-8 px-6 py-10 md:grid-cols-4">
        <div className="space-y-3">
          <div className="flex items-center gap-2 font-serif text-xl font-extrabold text-white">
            <span className="flex size-8 items-center justify-center rounded-full bg-[#C83E2B]">
              <Pizza className="size-4 text-white" />
            </span>
            <span>
              Uno<span className="text-[#E8922D]">Pizza</span>
            </span>
          </div>
          <p className="text-xs leading-relaxed text-[#CDBBA8]">
            Nền tảng Thương mại Điện tử Pizza nướng củi thủ công 450°C — tự tay
            sáng tạo chiếc pizza theo khẩu vị riêng và giao nóng hỏa tốc trong
            20–35 phút.
          </p>
        </div>

        <div>
          <h4 className="mb-3 text-xs font-bold uppercase tracking-wider text-[#E8922D]">
            Khám phá
          </h4>
          <ul className="space-y-2 text-xs text-[#DFD0BF]">
            <li>
              <Link to="/" className="hover:text-white">
                Trang chủ
              </Link>
            </li>
            <li>
              <Link to="/menu" className="hover:text-white">
                Thực đơn Pizza
              </Link>
            </li>
            <li>
              <Link
                to="/builder"
                search={{ editItemId: undefined }}
                className="hover:text-white"
              >
                Tự tạo Pizza (Live Builder)
              </Link>
            </li>
            <li>
              <Link to="/promotions" className="hover:text-white">
                Khuyến mãi &amp; Mã giảm giá
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <h4 className="mb-3 text-xs font-bold uppercase tracking-wider text-[#E8922D]">
            Về UnoPizza
          </h4>
          <ul className="space-y-2 text-xs text-[#DFD0BF]">
            <li>
              <Link to="/about" className="hover:text-white">
                Câu chuyện thương hiệu
              </Link>
            </li>
            <li>
              <Link to="/contact" className="hover:text-white">
                Liên hệ &amp; Chi nhánh
              </Link>
            </li>
            <li>
              <Link to="/orders" className="hover:text-white">
                Theo dõi đơn hàng
              </Link>
            </li>
            <li>
              <Link to="/settings" className="hover:text-white">
                Tài khoản cá nhân
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <h4 className="mb-3 text-xs font-bold uppercase tracking-wider text-[#E8922D]">
            Thông tin cửa hàng
          </h4>
          <ul className="space-y-2 text-xs text-[#DFD0BF]">
            <li className="flex items-start gap-2">
              <MapPin className="mt-0.5 size-3.5 shrink-0 text-[#E8922D]" />
              <span>88 Pasteur, Bến Nghé, Quận 1, TP.HCM</span>
            </li>
            <li className="flex items-center gap-2">
              <Phone className="size-3.5 shrink-0 text-[#E8922D]" />
              <span>Hotline: 0936 019 096 (08:00 – 23:00)</span>
            </li>
            <li className="flex items-center gap-2">
              <Mail className="size-3.5 shrink-0 text-[#E8922D]" />
              <span>hello@unopizza.vn</span>
            </li>
            <li className="flex items-center gap-2">
              <Clock className="size-3.5 shrink-0 text-[#E8922D]" />
              <span>Mở cửa hàng ngày: 09:00 – 23:00</span>
            </li>
          </ul>
        </div>
      </div>

      <div className="border-t border-white/10 px-6 py-4 text-center text-[11px] text-[#A89480]">
        © {new Date().getFullYear()} UnoPizza Artisan E-Commerce. Đồ án Thương
        mại Điện tử — Giao hàng nóng hỏa tốc &amp; Tự tạo Pizza trực tuyến.
      </div>
    </footer>
  )
}
