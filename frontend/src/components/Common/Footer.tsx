import { useState } from "react"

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
    <footer className="border-t py-4 px-6">
      <div className="flex flex-col items-center justify-between gap-2 text-center sm:flex-row sm:text-left">
        <p className="text-muted-foreground text-sm">
          Unopizza — Hybrid O2O &amp; E-Commerce Pizza Marketplace ©{" "}
          {currentYear}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 text-xs text-muted-foreground">
          <span>
            Môi trường học thuật &amp; Thanh toán Sandbox — Không phát sinh giao
            dịch thật.
          </span>
          <Button
            type="button"
            variant="link"
            size="sm"
            className="h-auto p-0 text-xs underline"
            onClick={() => setLegalOpen(true)}
          >
            Điều khoản, Đổi trả &amp; Bảo vệ Dữ liệu
          </Button>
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
                Nền tảng Unopizza là hệ thống mô phỏng thương mại điện tử đa
                gian hàng (Hybrid O2O &amp; DIY Pizza) phục vụ mục đích học
                thuật, vận hành trong khu vực TP.HCM. Liên hệ hỗ trợ:
                support@unopizza.local.
              </p>
            </section>
            <section className="space-y-1">
              <h3 className="font-semibold">
                2. Chính sách Vận chuyển &amp; Thanh toán
              </h3>
              <p className="text-muted-foreground">
                Đơn <strong>Pizza Giao Ngay (INSTANT)</strong> giao nội thành
                TP.HCM qua AhaMove (SGN-BIKE). Đơn{" "}
                <strong>Nguyên Liệu &amp; DIY (STANDARD)</strong> giao qua Giao
                Hàng Nhanh (GHN) và tự tách vận đơn theo từng gian hàng. Hỗ trợ
                COD và thanh toán trực tuyến VNPay Sandbox (tự động hủy nếu quá
                15 phút chưa thanh toán).
              </p>
            </section>
            <section className="space-y-1">
              <h3 className="font-semibold">
                3. Chính sách Hủy đơn, Đổi trả &amp; Hoàn tiền
              </h3>
              <p className="text-muted-foreground">
                Khách hàng được tự hủy đơn khi trạng thái còn{" "}
                <strong>Chờ xác nhận (PENDING)</strong>. Với đơn thanh toán
                online đã bị hủy một phần hoặc toàn bộ, hệ thống tự động lập
                phiếu hoàn tiền (RefundRecord) để Quản trị viên xử lý đối soát
                hoàn trả. Thực phẩm chế biến nóng (INSTANT) không áp dụng hoàn
                trả sau khi đã giao thành công trừ trường hợp lỗi chất lượng từ
                cửa hàng.
              </p>
            </section>
            <section className="space-y-1">
              <h3 className="font-semibold">
                4. Bảo vệ Dữ liệu Cá nhân (NĐ 13/2023/NĐ-CP)
              </h3>
              <p className="text-muted-foreground">
                Dữ liệu cá nhân (họ tên, email, số điện thoại, địa chỉ giao
                nhận) chỉ được thu thập khi có sự đồng ý rõ ràng của bạn nhằm xử
                lý đơn hàng và giao vận qua 3PL. Hệ thống ẩn danh PII trong log
                vận hành. Bạn có quyền xóa tài khoản tại{" "}
                <strong>Cài đặt → Xóa tài khoản</strong> để xóa toàn bộ sổ địa
                chỉ và ẩn danh thông tin cá nhân trên đơn hàng lịch sử.
              </p>
            </section>
          </div>
        </DialogContent>
      </Dialog>
    </footer>
  )
}
