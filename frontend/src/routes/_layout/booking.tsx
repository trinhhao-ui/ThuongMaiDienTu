import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
import {
  Briefcase,
  Cake,
  Calendar,
  CalendarCheck2,
  Check,
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  PartyPopper,
  Search,
  Sparkles,
  Users,
  UtensilsCrossed,
  XCircle,
} from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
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
import { isLoggedIn } from "@/hooks/useAuth"
import { formatDateTime, formatVnd } from "@/lib/format"

export const Route = createFileRoute("/_layout/booking")({
  component: BookingPage,
  head: () => ({
    meta: [{ title: "Đặt Bàn & Tổ Chức Tiệc Sinh Nhật - UnoPizza" }],
  }),
})

type BookingType =
  | "TABLE"
  | "BIRTHDAY"
  | "FAMILY_PARTY"
  | "CORPORATE"
  | "KIDS_PARTY"

type SeatingArea = "INDOOR" | "WINDOW" | "PRIVATE_ROOM" | "OUTDOOR"

interface PartyPackage {
  code: string
  name: string
  booking_type: BookingType
  tagline: string
  price_vnd: number
  min_guests: number
  max_guests: number
  badge: string
  includes: string[]
  default_decor: string
}

interface TableBookingItem {
  id: string
  booking_code: string
  branch_name: string
  booking_type: BookingType
  package_code?: string | null
  guest_name: string
  guest_phone: string
  guest_email?: string | null
  guest_count: number
  booking_date: string
  booking_time: string
  seating_area: SeatingArea
  decor_request?: string | null
  special_notes?: string | null
  estimated_budget: number
  status: "PENDING" | "CONFIRMED" | "ARRIVED" | "COMPLETED" | "CANCELLED"
  staff_note?: string | null
  created_at: string
}

const BOOKING_TYPES: Array<{
  key: BookingType
  label: string
  desc: string
  icon: typeof UtensilsCrossed
}> = [
  {
    key: "TABLE",
    label: "Đặt bàn ăn tại tiệm",
    desc: "Giữ bàn nhanh cho 1–12 khách",
    icon: UtensilsCrossed,
  },
  {
    key: "BIRTHDAY",
    label: "Tiệc sinh nhật",
    desc: "Trang trí bóng bay, nến & bánh kem",
    icon: Cake,
  },
  {
    key: "FAMILY_PARTY",
    label: "Tiệc gia đình / Kỷ niệm",
    desc: "Bàn dài ấm cúng, combo tiết kiệm",
    icon: PartyPopper,
  },
  {
    key: "KIDS_PARTY",
    label: "Tiệc thiếu nhi làm Pizza",
    desc: "Bé tự nhào bột & nướng bánh cùng Chef",
    icon: Sparkles,
  },
  {
    key: "CORPORATE",
    label: "Tiệc công ty / Liên hoan",
    desc: "Khu vực riêng 15–50 khách, hỗ trợ VAT",
    icon: Briefcase,
  },
]

const SEATING_AREAS: Array<{ key: SeatingArea; label: string }> = [
  { key: "INDOOR", label: "Trong nhà máy lạnh" },
  { key: "WINDOW", label: "Bàn gần cửa sổ / view phố" },
  { key: "PRIVATE_ROOM", label: "Phòng riêng / Khu vực tiệc" },
  { key: "OUTDOOR", label: "Sân vườn / Không gian mở" },
]

const DECOR_PRESETS = [
  "Bóng bay Happy Birthday tone đỏ - vàng",
  "Bảng tên chúc mừng sinh nhật",
  "Nến & hỗ trợ giữ bánh kem lạnh",
  "Hoa tươi bàn tiệc kỷ niệm",
  "Ghế cao trẻ em (Baby chair)",
  "Hỗ trợ xuất hóa đơn VAT công ty",
]

const BOOKING_TYPE_LABELS: Record<string, string> = {
  TABLE: "Đặt bàn ăn tại tiệm",
  BIRTHDAY: "Tiệc sinh nhật",
  FAMILY_PARTY: "Tiệc gia đình",
  KIDS_PARTY: "Tiệc thiếu nhi làm Pizza",
  CORPORATE: "Tiệc công ty / Liên hoan",
}

const SEATING_LABELS: Record<string, string> = {
  INDOOR: "Trong nhà máy lạnh",
  WINDOW: "Gần cửa sổ",
  PRIVATE_ROOM: "Phòng riêng / Khu vực tiệc",
  OUTDOOR: "Sân vườn / Ngoài trời",
}

const STATUS_META: Record<string, { label: string; className: string }> = {
  PENDING: {
    label: "Chờ xác nhận",
    className: "bg-amber-500 text-stone-950",
  },
  CONFIRMED: {
    label: "Đã xác nhận giữ bàn",
    className: "bg-emerald-600 text-white",
  },
  ARRIVED: {
    label: "Khách đã đến",
    className: "bg-blue-600 text-white",
  },
  COMPLETED: {
    label: "Hoàn thành",
    className: "bg-stone-700 text-white",
  },
  CANCELLED: {
    label: "Đã hủy",
    className: "bg-red-600 text-white",
  },
}

interface BookingSlotAvail {
  time: string
  is_past: boolean
  is_outside_hours: boolean
  booked_guests: number
  seating_capacity: number
  remaining_seats: number
  is_available: boolean
}

interface BookingAvailResponse {
  store_id: string
  store_name: string
  store_address: string
  open_time: string
  close_time: string
  seating_capacity: number
  booking_date: string
  server_now_vn: string
  slots: BookingSlotAvail[]
}

function getVnDateIso(offsetDays = 0): string {
  const now = new Date()
  const vnMs = now.getTime() + (7 * 60 + now.getTimezoneOffset()) * 60_000 + offsetDays * 86_400_000
  const vn = new Date(vnMs)
  const y = vn.getFullYear()
  const m = String(vn.getMonth() + 1).padStart(2, "0")
  const d = String(vn.getDate()).padStart(2, "0")
  return `${y}-${m}-${d}`
}

function makeIdempotencyKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? `bk-${crypto.randomUUID()}`
    : `bk-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function BookingPage() {
  const loggedIn = isLoggedIn()
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  const [bookingType, setBookingType] = useState<BookingType>("BIRTHDAY")
  const [selectedPackageCode, setSelectedPackageCode] = useState<string | null>(
    null,
  )
  const [branchName, setBranchName] = useState("")
  const [bookingDate, setBookingDate] = useState(() => getVnDateIso(0))
  const [bookingTime, setBookingTime] = useState("")
  const [autoAdvancedTomorrow, setAutoAdvancedTomorrow] = useState(false)
  const [guestCount, setGuestCount] = useState(6)
  const [seatingArea, setSeatingArea] = useState<SeatingArea>("INDOOR")
  const [guestName, setGuestName] = useState("")
  const [guestPhone, setGuestPhone] = useState("")
  const [guestEmail, setGuestEmail] = useState("")
  const [selectedDecors, setSelectedDecors] = useState<string[]>([])
  const [customDecor, setCustomDecor] = useState("")
  const [specialNotes, setSpecialNotes] = useState("")
  const idempotencyKeyRef = useRef<string>(makeIdempotencyKey())

  const [confirmedBooking, setConfirmedBooking] =
    useState<TableBookingItem | null>(null)
  const [lookupCode, setLookupCode] = useState("")
  const [lookupPhone, setLookupPhone] = useState("")
  const [activeLookup, setActiveLookup] = useState<{
    phone?: string
    code?: string
  }>({})
  const [sessionBookings, setSessionBookings] = useState<TableBookingItem[]>([])

  const storesQuery = useQuery({
    queryKey: ["public-stores-booking"],
    queryFn: async (): Promise<{
      data: Array<{ id: string; name: string; address?: string }>
    }> => {
      const res = await fetch("/api/v1/stores")
      if (!res.ok) return { data: [] }
      return res.json()
    },
  })

  const packagesQuery = useQuery({
    queryKey: ["party-packages"],
    queryFn: async (): Promise<PartyPackage[]> => {
      const res = await fetch("/api/v1/bookings/packages")
      if (!res.ok) return []
      return res.json()
    },
  })

  const myBookingsQuery = useQuery({
    queryKey: ["my-table-bookings"],
    queryFn: async (): Promise<{ data: TableBookingItem[]; count: number }> => {
      const token = localStorage.getItem("access_token")
      const res = await fetch("/api/v1/bookings/me", {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      if (!res.ok) return { data: [], count: 0 }
      return res.json()
    },
    enabled: loggedIn,
  })

  const lookupQuery = useQuery({
    queryKey: ["lookup-table-bookings", activeLookup.phone, activeLookup.code],
    queryFn: async (): Promise<{ data: TableBookingItem[]; count: number }> => {
      const params = new URLSearchParams()
      if (activeLookup.phone) params.set("phone", activeLookup.phone)
      if (activeLookup.code) params.set("code", activeLookup.code)
      const res = await fetch(`/api/v1/bookings/lookup?${params.toString()}`)
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(
          typeof err?.detail === "string"
            ? err.detail
            : "Không tìm thấy lịch đặt bàn phù hợp.",
        )
      }
      return res.json()
    },
    enabled: Boolean(activeLookup.phone && activeLookup.code),
    retry: false,
  })

  const stores = storesQuery.data?.data ?? []
  const packages = packagesQuery.data ?? []

  const activeStore = useMemo(
    () => stores.find((s) => s.name === branchName) ?? stores[0] ?? null,
    [stores, branchName],
  )

  const availabilityQuery = useQuery({
    queryKey: [
      "booking-availability",
      activeStore?.id ?? "",
      bookingDate,
      guestCount,
    ],
    queryFn: async (): Promise<BookingAvailResponse> => {
      const params = new URLSearchParams({
        store_id: activeStore!.id,
        booking_date: bookingDate,
        guest_count: String(guestCount),
      })
      const res = await fetch(`/api/v1/bookings/availability?${params.toString()}`)
      if (!res.ok) throw new Error("Không kiểm tra được khung giờ trống")
      return res.json()
    },
    enabled: Boolean(activeStore?.id && bookingDate),
  })

  const liveSlots = availabilityQuery.data?.slots ?? []
  const availableSlots = useMemo(
    () => liveSlots.filter((s) => s.is_available),
    [liveSlots],
  )

  // If today has no future slots left (e.g. late evening), automatically jump to tomorrow once
  useEffect(() => {
    if (
      !autoAdvancedTomorrow &&
      bookingDate === getVnDateIso(0) &&
      liveSlots.length > 0 &&
      availableSlots.length === 0
    ) {
      setAutoAdvancedTomorrow(true)
      setBookingDate(getVnDateIso(1))
    }
  }, [autoAdvancedTomorrow, bookingDate, liveSlots.length, availableSlots.length])

  // Always keep bookingTime synced to an actually available slot
  useEffect(() => {
    if (liveSlots.length === 0) return
    const currentValid = availableSlots.some((s) => s.time === bookingTime)
    if (!currentValid) {
      setBookingTime(availableSlots[0]?.time ?? "")
    }
  }, [liveSlots, availableSlots, bookingTime])

  // Regenerate idempotency key when user intentionally changes slot/date/branch
  const bookingDraftSig = `${activeStore?.id ?? ""}|${bookingDate}|${bookingTime}|${guestCount}|${guestPhone}`
  const lastDraftSigRef = useRef(bookingDraftSig)
  useEffect(() => {
    if (lastDraftSigRef.current !== bookingDraftSig) {
      lastDraftSigRef.current = bookingDraftSig
      idempotencyKeyRef.current = makeIdempotencyKey()
    }
  }, [bookingDraftSig])

  const selectedPackage = useMemo(
    () => packages.find((p) => p.code === selectedPackageCode) ?? null,
    [packages, selectedPackageCode],
  )

  const handleSelectPackage = (pkg: PartyPackage) => {
    if (selectedPackageCode === pkg.code) {
      setSelectedPackageCode(null)
      return
    }
    setSelectedPackageCode(pkg.code)
    setBookingType(pkg.booking_type)
    if (guestCount < pkg.min_guests) {
      setGuestCount(pkg.min_guests)
    }
    if (pkg.booking_type === "CORPORATE" || pkg.code === "BIRTHDAY_VIP") {
      setSeatingArea("PRIVATE_ROOM")
    }
    setCustomDecor(pkg.default_decor)
    toast.success(`Đã chọn ${pkg.name}`)
  }

  const toggleDecorPreset = (item: string) => {
    setSelectedDecors((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item],
    )
  }

  const createMutation = useMutation({
    mutationFn: async (): Promise<TableBookingItem> => {
      const chosenBranch = branchName || stores[0]?.name || ""
      if (!chosenBranch) {
        throw new Error("Vui lòng chọn chi nhánh UnoPizza bạn muốn đến.")
      }
      const matchedStore = stores.find((s) => s.name === chosenBranch)
      const decorParts = [...selectedDecors]
      if (customDecor.trim()) decorParts.push(customDecor.trim())

      if (!bookingTime) {
        throw new Error(
          "Không có khung giờ khả dụng trong ngày đã chọn. Vui lòng chọn ngày khác.",
        )
      }
      const token = localStorage.getItem("access_token")
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKeyRef.current,
      }
      if (token) headers.Authorization = `Bearer ${token}`

      const res = await fetch("/api/v1/bookings", {
        method: "POST",
        headers,
        body: JSON.stringify({
          store_id: matchedStore?.id,
          branch_name: chosenBranch,
          booking_type: bookingType,
          package_code: selectedPackageCode || "NONE",
          guest_name: guestName.trim(),
          guest_phone: guestPhone.trim(),
          guest_email: guestEmail.trim() || undefined,
          guest_count: guestCount,
          booking_date: bookingDate,
          booking_time: bookingTime,
          seating_area: seatingArea,
          decor_request: decorParts.join("; ") || undefined,
          special_notes: specialNotes.trim() || undefined,
        }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(
          typeof err?.detail === "string"
            ? err.detail
            : "Vui lòng kiểm tra lại thông tin đặt bàn.",
        )
      }
      return res.json()
    },
    onSuccess: (created) => {
      // Generate a fresh key so any later booking is distinct, and redirect IMMEDIATELY
      idempotencyKeyRef.current = makeIdempotencyKey()
      setConfirmedBooking(created)
      setSessionBookings((prev) => [created, ...prev])
      toast.success(
        `Đặt bàn thành công! Mã lịch hẹn: ${created.booking_code}`,
      )
      queryClient.invalidateQueries({ queryKey: ["my-table-bookings"] })
      queryClient.invalidateQueries({ queryKey: ["booking-availability"] })
      queryClient.invalidateQueries({ queryKey: ["notifications"] })
      try {
        sessionStorage.setItem(
          `unopizza_booking_phone_${created.booking_code}`,
          created.guest_phone,
        )
      } catch {
        // ignore storage restrictions
      }
      navigate({
        to: "/booking-success",
        search: { code: created.booking_code },
        replace: true,
      })
    },
    onError: (err: Error) => {
      toast.error(err.message || "Không thể tạo lịch đặt bàn.")
    },
  })

  const cancelMutation = useMutation({
    mutationFn: async (item: TableBookingItem) => {
      const token = localStorage.getItem("access_token")
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      }
      if (token) headers.Authorization = `Bearer ${token}`
      const res = await fetch(`/api/v1/bookings/${item.id}/cancel`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ guest_phone: item.guest_phone }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err?.detail || "Không thể hủy lịch đặt bàn này.")
      }
      return res.json() as Promise<TableBookingItem>
    },
    onSuccess: (updated) => {
      toast.success(`Đã hủy lịch hẹn ${updated.booking_code}`)
      setSessionBookings((prev) =>
        prev.map((b) => (b.id === updated.id ? updated : b)),
      )
      if (confirmedBooking?.id === updated.id) {
        setConfirmedBooking(updated)
      }
      queryClient.invalidateQueries({ queryKey: ["my-table-bookings"] })
      queryClient.invalidateQueries({ queryKey: ["lookup-table-bookings"] })
    },
    onError: (err: Error) => toast.error(err.message),
  })

  const historyItems: TableBookingItem[] = useMemo(() => {
    const remote = loggedIn
      ? (myBookingsQuery.data?.data ?? [])
      : (lookupQuery.data?.data ?? [])
    const seen = new Set(remote.map((b) => b.id))
    const merged = [...remote]
    for (const s of sessionBookings) {
      if (!seen.has(s.id)) merged.unshift(s)
    }
    return merged
  }, [loggedIn, myBookingsQuery.data, lookupQuery.data, sessionBookings])

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-8">
      {/* Hero Banner */}
      <section className="relative overflow-hidden rounded-3xl bg-[#1F1714] px-6 py-8 text-[#FFF8F0] shadow-xl sm:px-10 sm:py-10">
        <div className="pointer-events-none absolute -right-20 -top-20 size-72 rounded-full bg-[#D9362B]/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 size-72 rounded-full bg-[#F4B860]/15 blur-3xl" />
        <div className="relative z-10 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl space-y-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#F4B860]/35 bg-[#F4B860]/15 px-3.5 py-1 text-xs font-bold uppercase tracking-wider text-[#F4B860]">
              <PartyPopper className="size-3.5" />
              Đặt bàn &amp; Tổ chức sự kiện tại 6 chi nhánh TP.HCM
            </div>
            <h1 className="font-display text-3xl font-extrabold tracking-tight sm:text-4xl">
              Đặt Bàn, Tiệc Sinh Nhật &amp; Họp Mặt Tại UnoPizza
            </h1>
            <p className="text-sm leading-relaxed text-[#E7D8C9] sm:text-base">
              Giữ chỗ nhanh trong 30 giây <strong>không cần đăng nhập</strong>.
              Hỗ trợ trang trí sinh nhật, khu vực tiệc riêng, lớp bé làm đầu bếp
              pizza và hóa đơn VAT cho doanh nghiệp.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 text-xs text-[#F5E6D3]">
            <div className="rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5">
              <div className="font-bold text-[#F4B860]">09:00 – 22:30</div>
              <div>Mở cửa tất cả các ngày</div>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5">
              <div className="font-bold text-[#F4B860]">Hotline: 1900 6868</div>
              <div>Tư vấn tiệc đoàn &gt; 30 khách</div>
            </div>
          </div>
        </div>
      </section>

      {/* Curated Party & Birthday Packages */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-[#D9362B]">
              Gói tiệc trọn gói nổi bật
            </p>
            <h2 className="font-display text-2xl font-extrabold text-[#1F1714]">
              Tiệc Sinh Nhật, Thiếu Nhi, Gia Đình &amp; Công Ty
            </h2>
          </div>
          {selectedPackage && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSelectedPackageCode(null)}
            >
              Bỏ chọn gói ({selectedPackage.name})
            </Button>
          )}
        </div>

        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {packages.map((pkg) => {
            const isSelected = selectedPackageCode === pkg.code
            return (
              <Card
                key={pkg.code}
                className={`flex flex-col justify-between transition-all ${
                  isSelected
                    ? "border-2 border-[#D9362B] bg-[#FFF8F2] shadow-md ring-2 ring-[#D9362B]/15"
                    : "border-stone-200/90 bg-white hover:border-[#D9362B]/50 hover:shadow-md"
                }`}
              >
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <Badge className="bg-[#1F1714] text-[#F4B860] hover:bg-[#1F1714]">
                      {pkg.badge}
                    </Badge>
                    <span className="text-xs font-semibold text-stone-500">
                      {pkg.min_guests}–{pkg.max_guests} khách
                    </span>
                  </div>
                  <CardTitle className="mt-2 text-lg font-extrabold text-[#1F1714]">
                    {pkg.name}
                  </CardTitle>
                  <CardDescription className="text-xs leading-relaxed">
                    {pkg.tagline}
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-1 flex-col justify-between gap-4">
                  <ul className="space-y-1.5 text-xs text-stone-700">
                    {pkg.includes.map((line) => (
                      <li key={line} className="flex items-start gap-2">
                        <Check className="mt-0.5 size-3.5 shrink-0 text-[#486846]" />
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="flex items-center justify-between border-t border-stone-100 pt-3">
                    <div>
                      <div className="text-[11px] text-stone-500">
                        Giá trọn gói tham khảo
                      </div>
                      <div className="text-lg font-extrabold text-[#D9362B]">
                        {formatVnd(pkg.price_vnd)}
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => handleSelectPackage(pkg)}
                      className={
                        isSelected
                          ? "bg-[#486846] text-white hover:bg-[#3a5438]"
                          : "bg-[#D9362B] text-white hover:bg-[#B4271D]"
                      }
                    >
                      {isSelected ? "Đã chọn gói" : "Chọn gói này"}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      </section>

      {/* Main Booking Form + Live Confirmation */}
      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="border-stone-200/90 bg-white shadow-sm lg:col-span-8">
          <CardHeader>
            <CardTitle className="text-xl font-extrabold text-[#1F1714]">
              Thông tin đặt bàn &amp; tổ chức tiệc
            </CardTitle>
            <CardDescription>
              Điền thông tin bên dưới — nhân viên chi nhánh sẽ gọi điện xác nhận
              giữ bàn trong vòng 15 phút
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                createMutation.mutate()
              }}
              className="space-y-5"
            >
              {/* Booking Type Selector */}
              <div className="space-y-2">
                <Label>Loại đặt chỗ / sự kiện</Label>
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {BOOKING_TYPES.map((t) => {
                    const Icon = t.icon
                    const active = bookingType === t.key
                    return (
                      <button
                        key={t.key}
                        type="button"
                        onClick={() => setBookingType(t.key)}
                        className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition-all ${
                          active
                            ? "border-[#D9362B] bg-[#D9362B]/8 text-[#922820] ring-1 ring-[#D9362B]"
                            : "border-stone-200 bg-background text-stone-700 hover:border-stone-300 hover:bg-stone-50"
                        }`}
                      >
                        <Icon className="mt-0.5 size-4 shrink-0" />
                        <div>
                          <div className="text-sm font-bold leading-tight">
                            {t.label}
                          </div>
                          <div className="mt-0.5 text-[11px] text-stone-500">
                            {t.desc}
                          </div>
                        </div>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Branch, Date, Time, Guests */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label className="flex items-center gap-1.5">
                    <MapPin className="size-3.5 text-[#D9362B]" />
                    Chi nhánh UnoPizza <span className="text-red-600">*</span>
                  </Label>
                  <select
                    required
                    className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                    value={branchName || stores[0]?.name || ""}
                    onChange={(e) => setBranchName(e.target.value)}
                  >
                    {stores.length === 0 ? (
                      <option value="">Đang tải chi nhánh...</option>
                    ) : (
                      stores.map((st) => (
                        <option key={st.id} value={st.name}>
                          {st.name}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label className="flex items-center gap-1.5">
                    <Users className="size-3.5 text-[#D9362B]" />
                    Số lượng khách <span className="text-red-600">*</span>
                  </Label>
                  <Input
                    required
                    type="number"
                    min={1}
                    max={120}
                    value={guestCount}
                    onChange={(e) =>
                      setGuestCount(
                        Math.max(1, Math.min(120, Number(e.target.value) || 1)),
                      )
                    }
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="flex items-center gap-1.5">
                    <Calendar className="size-3.5 text-[#D9362B]" />
                    Ngày đến <span className="text-red-600">*</span>
                  </Label>
                  <Input
                    required
                    type="date"
                    min={getVnDateIso(0)}
                    value={bookingDate}
                    onChange={(e) => setBookingDate(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label className="flex items-center gap-1.5">
                      <Clock className="size-3.5 text-[#D9362B]" />
                      Khung giờ nhận bàn (giờ Việt Nam UTC+7){" "}
                      <span className="text-red-600">*</span>
                    </Label>
                    {availabilityQuery.data && (
                      <span className="text-[11px] font-semibold text-stone-500">
                        Giờ nhận bàn: {availabilityQuery.data.open_time} –{" "}
                        {availabilityQuery.data.close_time} · Sức chứa:{" "}
                        {availabilityQuery.data.seating_capacity} chỗ
                      </span>
                    )}
                  </div>
                  {availabilityQuery.isLoading ? (
                    <p className="text-xs text-stone-500">
                      Đang kiểm tra khung giờ còn chỗ...
                    </p>
                  ) : availableSlots.length === 0 ? (
                    <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-medium text-amber-900">
                      Ngày <strong>{bookingDate}</strong> không còn khung giờ
                      trống cho {guestCount} khách (các khung giờ đã qua hoặc
                      hết chỗ). Vui lòng chọn ngày tiếp theo.
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                      {liveSlots.map((slot) => {
                        const selected = bookingTime === slot.time
                        const disabled = !slot.is_available
                        return (
                          <button
                            key={slot.time}
                            type="button"
                            disabled={disabled}
                            onClick={() => setBookingTime(slot.time)}
                            className={`flex flex-col items-center rounded-xl border px-2 py-2 text-center transition ${
                              disabled
                                ? "cursor-not-allowed border-stone-200 bg-stone-100 text-stone-400 line-through"
                                : selected
                                  ? "border-[#D9362B] bg-[#D9362B] text-white shadow-sm"
                                  : "border-stone-200 bg-white text-[#241B18] hover:border-[#D9362B]"
                            }`}
                          >
                            <span className="text-xs font-extrabold">
                              {slot.time}
                            </span>
                            <span
                              className={`text-[10px] ${
                                selected
                                  ? "text-amber-100"
                                  : disabled
                                    ? "text-stone-400 no-underline"
                                    : "text-emerald-700"
                              }`}
                            >
                              {slot.is_past
                                ? "Đã qua"
                                : slot.is_outside_hours
                                  ? "Ngoài giờ"
                                  : slot.remaining_seats < guestCount
                                    ? "Hết chỗ"
                                    : `Còn ${slot.remaining_seats} chỗ`}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Seating Area */}
              <div className="space-y-2">
                <Label>Khu vực chỗ ngồi ưu tiên</Label>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {SEATING_AREAS.map((area) => {
                    const active = seatingArea === area.key
                    return (
                      <button
                        key={area.key}
                        type="button"
                        onClick={() => setSeatingArea(area.key)}
                        className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-all ${
                          active
                            ? "border-[#D9362B] bg-[#D9362B]/10 text-[#922820]"
                            : "border-stone-200 text-stone-700 hover:bg-stone-50"
                        }`}
                      >
                        {area.label}
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Decor & Party Options */}
              {bookingType !== "TABLE" && (
                <div className="space-y-2.5 rounded-xl border border-amber-200 bg-amber-50/60 p-4">
                  <Label className="text-sm font-bold text-[#922820]">
                    Yêu cầu trang trí &amp; chuẩn bị tiệc
                  </Label>
                  <div className="flex flex-wrap gap-2">
                    {DECOR_PRESETS.map((preset) => {
                      const picked = selectedDecors.includes(preset)
                      return (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => toggleDecorPreset(preset)}
                          className={`rounded-full border px-3 py-1 text-xs font-medium transition-all ${
                            picked
                              ? "border-[#D9362B] bg-[#D9362B] text-white"
                              : "border-stone-300 bg-white text-stone-700 hover:border-[#D9362B]/60"
                          }`}
                        >
                          {picked ? "✓ " : "+ "}
                          {preset}
                        </button>
                      )
                    })}
                  </div>
                  <Input
                    placeholder="Chi tiết trang trí thêm (vd: Tên bé Minh Anh 6 tuổi, tone màu hồng pastel...)"
                    value={customDecor}
                    onChange={(e) => setCustomDecor(e.target.value)}
                  />
                </div>
              )}

              {/* Contact Info (no login required) */}
              <div className="grid gap-4 rounded-xl border border-stone-200 bg-stone-50/70 p-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label>
                    Họ tên người đặt <span className="text-red-600">*</span>
                  </Label>
                  <Input
                    required
                    placeholder="Vd: Trần Minh Khôi"
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>
                    Số điện thoại <span className="text-red-600">*</span>
                  </Label>
                  <Input
                    required
                    type="tel"
                    placeholder="Vd: 0901234567"
                    value={guestPhone}
                    onChange={(e) => setGuestPhone(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Email (tùy chọn)</Label>
                  <Input
                    type="email"
                    placeholder="email@example.com"
                    value={guestEmail}
                    onChange={(e) => setGuestEmail(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label>Ghi chú thêm cho nhà hàng</Label>
                <textarea
                  rows={3}
                  className="w-full rounded-md border bg-background p-3 text-sm"
                  placeholder="Vd: Có người dị ứng hải sản, muốn đặt trước 2 Pizza Pepperoni & 1 Mì Ý bò bằm..."
                  value={specialNotes}
                  onChange={(e) => setSpecialNotes(e.target.value)}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
                <div className="text-sm">
                  {selectedPackage ? (
                    <div>
                      <span className="text-stone-500">Gói đã chọn: </span>
                      <strong className="text-[#1F1714]">
                        {selectedPackage.name}
                      </strong>{" "}
                      <span className="font-extrabold text-[#D9362B]">
                        ({formatVnd(selectedPackage.price_vnd)})
                      </span>
                    </div>
                  ) : (
                    <span className="text-xs text-stone-500">
                      Đặt bàn miễn phí giữ chỗ — thanh toán theo món gọi tại
                      tiệm.
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Button asChild variant="outline" size="sm" className="gap-1.5 text-xs font-bold">
                    <Link to="/my-bookings">
                      <CalendarCheck2 className="size-3.5" />
                      Lịch đặt bàn của tôi
                    </Link>
                  </Button>
                  <Button
                    type="submit"
                    disabled={
                      createMutation.isPending ||
                      !bookingTime ||
                      !guestName.trim() ||
                      guestPhone.trim().length < 8
                    }
                    className="gap-2 bg-[#D9362B] px-7 text-base font-bold text-white hover:bg-[#B4271D]"
                  >
                    {createMutation.isPending && (
                      <Loader2 className="size-4 animate-spin" />
                    )}
                    {createMutation.isPending
                      ? "Đang gửi đặt bàn..."
                      : "Xác nhận đặt bàn / tiệc"}
                  </Button>
                </div>
              </div>
            </form>
          </CardContent>
        </Card>

        {/* Right column: Instant confirmation + Lookup */}
        <div className="flex flex-col gap-6 lg:col-span-4">
          {confirmedBooking && (
            <Card className="border-2 border-emerald-500 bg-emerald-50/70 shadow-md">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base font-extrabold text-emerald-900">
                  <CheckCircle2 className="size-5 text-emerald-600" />
                  Đặt bàn thành công!
                </CardTitle>
                <CardDescription className="text-emerald-800">
                  Lưu lại mã lịch hẹn để xuất trình khi đến tiệm
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-sm text-emerald-950">
                <div className="rounded-lg bg-white px-3 py-2 text-center font-mono text-base font-extrabold tracking-wider text-[#D9362B] shadow-xs">
                  {confirmedBooking.booking_code}
                </div>
                <p>
                  <strong>Chi nhánh:</strong> {confirmedBooking.branch_name}
                </p>
                <p>
                  <strong>Thời gian:</strong> {confirmedBooking.booking_time} ·{" "}
                  {confirmedBooking.booking_date}
                </p>
                <p>
                  <strong>Số khách:</strong> {confirmedBooking.guest_count}{" "}
                  người ({SEATING_LABELS[confirmedBooking.seating_area]})
                </p>
                <p>
                  <strong>Loại tiệc:</strong>{" "}
                  {BOOKING_TYPE_LABELS[confirmedBooking.booking_type]}
                </p>
                {confirmedBooking.estimated_budget > 0 && (
                  <p>
                    <strong>Dự kiến gói tiệc:</strong>{" "}
                    <span className="font-bold text-[#D9362B]">
                      {formatVnd(confirmedBooking.estimated_budget)}
                    </span>
                  </p>
                )}
              </CardContent>
            </Card>
          )}

          {/* Lookup Card */}
          <Card className="border-stone-200/90 bg-white shadow-sm">
            <CardHeader>
              <CardTitle className="text-base font-extrabold text-[#1F1714]">
                {loggedIn
                  ? "Lịch đặt bàn & tiệc của bạn"
                  : "Tra cứu lịch đặt bàn / tiệc"}
              </CardTitle>
              <CardDescription className="text-xs">
                Nhập đồng thời mã <code>UNO-BK-...</code> và số điện thoại đặt
                bàn để bảo mật thông tin lịch hẹn
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {!loggedIn && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    const codeVal = lookupCode.trim().toUpperCase()
                    const phoneVal = lookupPhone.trim()
                    if (!codeVal.startsWith("UNO-BK")) {
                      toast.error("Vui lòng nhập mã đặt bàn dạng UNO-BK-...")
                      return
                    }
                    if (phoneVal.length < 8) {
                      toast.error("Vui lòng nhập số điện thoại đặt bàn (8+ số)")
                      return
                    }
                    setActiveLookup({ code: codeVal, phone: phoneVal })
                  }}
                  className="space-y-2"
                >
                  <Input
                    placeholder="Mã đặt bàn (vd: UNO-BK-20260401-1234)"
                    value={lookupCode}
                    onChange={(e) => setLookupCode(e.target.value)}
                  />
                  <div className="flex gap-2">
                    <Input
                      placeholder="Số điện thoại đặt bàn"
                      value={lookupPhone}
                      onChange={(e) => setLookupPhone(e.target.value)}
                    />
                    <Button type="submit" variant="secondary" size="icon">
                      <Search className="size-4" />
                    </Button>
                  </div>
                </form>
              )}

              {lookupQuery.isError && (
                <p className="rounded-md bg-red-50 p-2 text-xs font-medium text-red-700">
                  {lookupQuery.error instanceof Error
                    ? lookupQuery.error.message
                    : "Không tìm thấy lịch đặt bàn phù hợp."}
                </p>
              )}

              {historyItems.length === 0 ? (
                <p className="text-xs text-stone-500">
                  Chưa có lịch đặt bàn nào được hiển thị.
                </p>
              ) : (
                <div className="space-y-3">
                  {historyItems.map((b) => {
                    const stMeta = STATUS_META[b.status] ?? {
                      label: b.status,
                      className: "bg-stone-500 text-white",
                    }
                    return (
                      <div
                        key={b.id}
                        className="space-y-1.5 rounded-xl border border-stone-200 p-3 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-bold text-[#D9362B]">
                            {b.booking_code}
                          </span>
                          <Badge className={stMeta.className}>
                            {stMeta.label}
                          </Badge>
                        </div>
                        <div className="font-bold text-[#1F1714]">
                          {BOOKING_TYPE_LABELS[b.booking_type] ??
                            b.booking_type}{" "}
                          · {b.guest_count} khách
                        </div>
                        <div className="text-stone-600">
                          {b.branch_name} · {b.booking_time} ({b.booking_date})
                        </div>
                        {b.decor_request && (
                          <div className="text-stone-600">
                            <strong>Trang trí:</strong> {b.decor_request}
                          </div>
                        )}
                        {b.staff_note && (
                          <div className="rounded-md bg-emerald-50 p-2 text-emerald-900">
                            <strong>Chi nhánh phản hồi:</strong> {b.staff_note}
                          </div>
                        )}
                        <div className="flex items-center justify-between pt-1 text-[11px] text-stone-400">
                          <span>Đặt lúc {formatDateTime(b.created_at)}</span>
                          {(b.status === "PENDING" ||
                            b.status === "CONFIRMED") && (
                            <button
                              type="button"
                              onClick={() => cancelMutation.mutate(b)}
                              className="inline-flex items-center gap-1 font-semibold text-red-600 hover:underline"
                            >
                              <XCircle className="size-3" />
                              Hủy lịch
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
