import { createFileRoute } from "@tanstack/react-router"
import { Award, Clock, Flame, Phone, ShieldCheck, Truck } from "lucide-react"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"

export const Route = createFileRoute("/_layout/about")({
  component: AboutPoliciesPage,
  head: () => ({
    meta: [{ title: "Giới thiệu & Chính sách - Unopizza" }],
  }),
})

function AboutPoliciesPage() {
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <div className="rounded-3xl bg-stone-950 p-8 text-white shadow-lg">
        <p className="text-xs font-bold uppercase tracking-widest text-amber-400">
          Về thương hiệu UnoPizza
        </p>
        <h1 className="mt-2 text-3xl font-black">
          Pizza Nướng Củi Thủ Công &amp; Hệ Sinh Thái TMĐT Hiện Đại
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-stone-300">
          UnoPizza kết hợp nghệ thuật làm bánh Napoli truyền thống (bột mì Tipo
          00 ủ lạnh 48 giờ, xốt cà chua San Marzano, nướng lò 400°C) cùng trải
          nghiệm đặt hàng số hóa toàn diện: tùy chỉnh Pizza 3D, Flash Sale, tích
          điểm thành viên và theo dõi Pizza Tracker 8 bước.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Truck className="size-4 text-red-600" />
              Chính sách Giao hàng Thực phẩm Nóng
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs leading-relaxed text-muted-foreground">
            <p>
              • <strong>Giao nóng hỏa tốc (INSTANT):</strong> Thời gian dự kiến
              20–35 phút tùy khoảng cách chi nhánh và tải bếp thực tế, bảo quản
              trong túi giữ nhiệt chuyên dụng.
            </p>
            <p>
              • <strong>Đến quán lấy (PICKUP):</strong> Miễn 100% phí vận chuyển,
              ưu tiên ra lò đúng khung giờ khách hẹn.
            </p>
            <p>
              • <strong>Nguyên liệu DIY (STANDARD):</strong> Đóng gói bảo ôn, tự
              động tách đơn theo từng chi nhánh.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Clock className="size-4 text-red-600" />
              Chính sách Hủy đơn &amp; Khiếu nại Thực phẩm Tươi
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs leading-relaxed text-muted-foreground">
            <p>
              • Khách hàng được tự hủy miễn phí khi đơn ở trạng thái{" "}
              <strong>Chờ xác nhận</strong>. Khi bếp đã nhào bột/nướng bánh, vui
              lòng liên hệ CSKH vì thực phẩm tươi chế biến theo yêu cầu.
            </p>
            <p>
              • Nếu bánh bị sai món, thiếu món hoặc biến dạng trong quá trình
              vận chuyển, gửi ảnh qua mục <strong>Hỗ trợ &amp; Khiếu nại</strong>{" "}
              trong vòng 2 giờ để được đổi bánh mới hoặc hoàn tiền.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="size-4 text-red-600" />
              Thanh toán &amp; Bảo mật Thông tin
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs leading-relaxed text-muted-foreground">
            <p>
              • Hỗ trợ thanh toán COD và VNPay Sandbox (môi trường học thuật,
              không thu thập số thẻ ngân hàng trực tiếp trên hệ thống).
            </p>
            <p>
              • Tuân thủ Nghị định 13/2023/NĐ-CP về bảo vệ dữ liệu cá nhân: ẩn
              PII trong log vận hành và hỗ trợ xóa/ẩn danh tài khoản.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Phone className="size-4 text-red-600" />
              Thông tin Liên hệ &amp; Giờ phục vụ
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs leading-relaxed text-muted-foreground">
            <p className="flex items-center gap-1.5">
              <Flame className="size-3.5 text-orange-500" />
              <strong>Chi nhánh Quận 1:</strong> 88 Pasteur, Bến Nghé · 0901 110
              001
            </p>
            <p className="flex items-center gap-1.5">
              <Flame className="size-3.5 text-orange-500" />
              <strong>Chi nhánh Quận 3:</strong> 45 Võ Văn Tần · 0901 110 002
            </p>
            <p className="flex items-center gap-1.5">
              <Award className="size-3.5 text-amber-500" />
              <strong>Chi nhánh TP. Thủ Đức:</strong> 12 Thảo Điền · 0901 110
              003
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
