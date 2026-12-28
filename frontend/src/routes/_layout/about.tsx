import { createFileRoute, Link } from "@tanstack/react-router"
import { Award, Flame, Heart, Pizza, Truck } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"

export const Route = createFileRoute("/_layout/about")({
  component: AboutPage,
  head: () => ({
    meta: [{ title: "Giới thiệu thương hiệu - UnoPizza" }],
  }),
})

function AboutPage() {
  return (
    <div className="flex flex-col gap-10">
      <section className="grid items-center gap-8 rounded-3xl border border-[#E6D8C5] bg-[#FFFDF9] p-6 sm:p-10 lg:grid-cols-2">
        <div className="space-y-4">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#C83E2B]">
            Câu chuyện UnoPizza
          </p>
          <h1 className="font-serif text-3xl font-extrabold text-[#2F1E16] sm:text-4xl">
            Nghệ thuật Pizza thủ công Ý kết hợp công nghệ cá nhân hóa trực tuyến
          </h1>
          <p className="text-sm leading-relaxed text-[#6B4F3E]">
            <strong>UnoPizza</strong> ra đời với niềm tin rằng mỗi thực khách
            đều xứng đáng được thưởng thức chiếc pizza đúng gu nhất của chính
            mình — từ độ giòn của đế bánh ủ lạnh 48 giờ, lớp sốt cà chua San
            Marzano chín mọng cho đến từng lát pepperoni, nấm mỡ và lá húng quế
            tươi.
          </p>
          <p className="text-sm leading-relaxed text-[#6B4F3E]">
            Không chỉ giao pizza nóng hỏa tốc trong 20–35 phút, UnoPizza còn
            cung cấp nguyên liệu nhập khẩu và Bộ DIY Pizza Kit giúp cả gia đình
            cùng nhau nướng bánh ngay tại gian bếp nhà mình.
          </p>
          <Button
            asChild
            className="gap-2 bg-[#C83E2B] text-white hover:bg-[#A93120]"
          >
            <Link to="/builder" search={{ editItemId: undefined }}>
              <Pizza className="size-4" />
              Trải nghiệm Tự tạo Pizza ngay
            </Link>
          </Button>
        </div>
        <div className="overflow-hidden rounded-2xl border-4 border-[#EFE3D3] shadow-lg">
          <img
            src="/images/hero-pizza.jpg"
            alt="Pizza nướng củi UnoPizza"
            className="aspect-4/3 w-full object-cover"
          />
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        {[
          {
            icon: Flame,
            title: "Lò củi 450°C trong 90 giây",
            desc: "Nhiệt độ cao tạo lớp viền bánh phồng xốp, xém cạnh thơm lừng mà vẫn giữ trọn độ ẩm của nhân.",
          },
          {
            icon: Heart,
            title: "Nguyên liệu tươi mỗi sáng",
            desc: "Phô mai Mozzarella tươi, cà chua San Marzano Ý và rau củ thu hoạch sạch chuẩn VietGAP.",
          },
          {
            icon: Truck,
            title: "Giao nóng hỏa tốc 20–35 phút",
            desc: "Tối ưu tuyến giao hàng 1 cửa hàng / 1 đơn để chiếc pizza đến tay bạn luôn nóng giòn kéo sợi.",
          },
        ].map((item) => (
          <Card key={item.title} className="border-[#E6D8C5] bg-[#FFFDF9]">
            <CardContent className="space-y-2.5 pt-6">
              <div className="flex size-10 items-center justify-center rounded-xl bg-[#FCECE8] text-[#C83E2B]">
                <item.icon className="size-5" />
              </div>
              <h3 className="font-serif text-lg font-bold text-[#2F1E16]">
                {item.title}
              </h3>
              <p className="text-xs leading-relaxed text-[#7A5C48]">
                {item.desc}
              </p>
            </CardContent>
          </Card>
        ))}
      </section>

      <Card className="border-[#E6D8C5] bg-[#2F1E16] text-white">
        <CardContent className="flex flex-wrap items-center justify-between gap-4 py-8">
          <div className="flex items-center gap-3">
            <Award className="size-8 text-[#E8922D]" />
            <div>
              <h3 className="font-serif text-xl font-bold">
                Sẵn sàng sáng tạo chiếc Pizza mang dấu ấn của riêng bạn?
              </h3>
              <p className="text-xs text-[#DFD0BF]">
                Hơn 29 nguyên liệu cao cấp đang chờ bạn kết hợp trong Live Pizza
                Builder.
              </p>
            </div>
          </div>
          <Button
            asChild
            className="bg-[#E8922D] font-bold text-[#2F1E16] hover:bg-amber-400"
          >
            <Link to="/builder" search={{ editItemId: undefined }}>
              Bắt đầu tạo bánh →
            </Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
