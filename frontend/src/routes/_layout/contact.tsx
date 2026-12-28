import { createFileRoute } from "@tanstack/react-router"
import { Clock, Mail, MapPin, Phone, Send } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

export const Route = createFileRoute("/_layout/contact")({
  component: ContactPage,
  head: () => ({
    meta: [{ title: "Liên hệ & Chi nhánh - UnoPizza" }],
  }),
})

function ContactPage() {
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [message, setMessage] = useState("")

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim() || !email.trim() || !message.trim()) {
      toast.warning("Vui lòng điền đầy đủ thông tin liên hệ")
      return
    }
    toast.success("Cảm ơn bạn! UnoPizza đã tiếp nhận tin nhắn và sẽ phản hồi sớm nhất.")
    setName("")
    setEmail("")
    setMessage("")
  }

  return (
    <div className="flex flex-col gap-8">
      <div>
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#C83E2B]">
          Hỗ trợ &amp; Chi nhánh
        </p>
        <h1 className="font-serif text-3xl font-bold text-[#2F1E16]">
          Liên hệ UnoPizza
        </h1>
        <p className="mt-1 text-sm text-[#7A5C48]">
          Cần đặt tiệc nhóm, góp ý chất lượng món ăn hoặc hợp tác gian hàng? Hãy
          nhắn ngay cho chúng tôi.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          {[
            {
              branch: "Chi nhánh Quận 1 — Napoli Woodfire",
              address: "88 Pasteur, Bến Nghé, Quận 1, TP.HCM",
              phone: "0936 019 096",
              hours: "09:00 – 23:00 hàng ngày",
            },
            {
              branch: "Chi nhánh Quận 3 — Saigon Craft & DIY",
              address: "45 Võ Văn Tần, Quận 3, TP.HCM",
              phone: "0936 019 096",
              hours: "09:00 – 23:00 hàng ngày",
            },
            {
              branch: "Chi nhánh TP. Thủ Đức — Rome Artisan",
              address: "12 Thảo Điền, TP. Thủ Đức, TP.HCM",
              phone: "0936 019 096",
              hours: "09:00 – 23:00 hàng ngày",
            },
          ].map((b) => (
            <Card key={b.branch} className="border-[#E6D8C5] bg-[#FFFDF9]">
              <CardHeader className="pb-2">
                <CardTitle className="font-serif text-lg text-[#2F1E16]">
                  {b.branch}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-1.5 text-xs text-[#6B4F3E]">
                <p className="flex items-center gap-2">
                  <MapPin className="size-3.5 text-[#C83E2B]" />
                  {b.address}
                </p>
                <p className="flex items-center gap-2">
                  <Phone className="size-3.5 text-[#C83E2B]" />
                  {b.phone}
                </p>
                <p className="flex items-center gap-2">
                  <Clock className="size-3.5 text-[#C83E2B]" />
                  {b.hours}
                </p>
              </CardContent>
            </Card>
          ))}

          <Card className="border-[#E6D8C5] bg-[#FCECE8]">
            <CardContent className="flex items-center gap-3 py-4 text-sm text-[#3B261D]">
              <Mail className="size-5 text-[#C83E2B]" />
              <div>
                <strong>Email chăm sóc khách hàng:</strong> hello@unopizza.vn ·
                Hotline: <strong>0936 019 096</strong>
              </div>
            </CardContent>
          </Card>
        </div>

        <Card className="border-[#E6D8C5] bg-[#FFFDF9]">
          <CardHeader>
            <CardTitle className="font-serif text-xl text-[#2F1E16]">
              Gửi lời nhắn cho UnoPizza
            </CardTitle>
            <CardDescription>
              Đội ngũ CSKH phản hồi trong vòng 15 phút trong giờ hoạt động.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="contact-name">Họ và tên</Label>
                <Input
                  id="contact-name"
                  placeholder="Nguyễn Văn A"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="contact-email">Email / Số điện thoại</Label>
                <Input
                  id="contact-email"
                  placeholder="email@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="contact-msg">Nội dung</Label>
                <textarea
                  id="contact-msg"
                  rows={4}
                  placeholder="Nhập câu hỏi, yêu cầu đặt tiệc hoặc góp ý của bạn..."
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className="w-full rounded-md border border-[#E6D8C5] bg-white p-3 text-sm outline-none focus:border-[#C83E2B]"
                />
              </div>
              <Button
                type="submit"
                className="w-full gap-2 bg-[#C83E2B] text-white hover:bg-[#A93120]"
              >
                <Send className="size-4" />
                Gửi tin nhắn
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
