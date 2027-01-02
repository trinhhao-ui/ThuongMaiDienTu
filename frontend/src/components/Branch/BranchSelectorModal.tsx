import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  List,
  Map as MapIcon,
  MapPin,
  Phone,
  Search,
  Store,
  Truck,
  X,
} from "lucide-react"
import { useMemo, useState } from "react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { type BranchInfo, useBranch } from "@/contexts/BranchContext"

const formatHour = (t?: string) => (t ? t.slice(0, 5) : "09:00")

export function BranchSelectorModal() {
  const {
    branches,
    selectedBranch,
    isPickerOpen,
    pickerPrompt,
    pendingSwitchBranch,
    isSwitchingBranch,
    closePicker,
    requestSelectBranch,
    confirmBranchSwitch,
    cancelBranchSwitch,
  } = useBranch()

  const [search, setSearch] = useState("")
  const [districtFilter, setDistrictFilter] = useState("ALL")
  const [viewMode, setViewMode] = useState<"LIST" | "MAP">("LIST")
  const [mapFocusBranch, setMapFocusBranch] = useState<BranchInfo | null>(null)

  const districts = useMemo(
    () => Array.from(new Set(branches.map((b) => b.district))).sort(),
    [branches],
  )

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return branches.filter((b) => {
      const matchDist =
        districtFilter === "ALL" || b.district === districtFilter
      const matchQ =
        !q ||
        b.name.toLowerCase().includes(q) ||
        b.address.toLowerCase().includes(q) ||
        b.district.toLowerCase().includes(q)
      return matchDist && matchQ
    })
  }, [branches, districtFilter, search])

  const activeMapBranch = mapFocusBranch ?? selectedBranch ?? filtered[0] ?? null

  return (
    <>
      {isPickerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6">
          <button
            type="button"
            aria-label="Đóng hộp thoại chọn chi nhánh"
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={closePicker}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Chọn Chi Nhánh Phục Vụ Gần Bạn"
            className="relative z-10 flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[#DFCBB4] bg-[#FFFDF9] shadow-2xl"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4 bg-[#241B18] px-5 py-4 text-[#FFF4E5]">
              <div>
                <p className="text-[11px] font-bold tracking-widest text-[#C99A56] uppercase">
                  Hệ thống chuỗi cửa hàng UnoPizza
                </p>
                <h2 className="mt-0.5 text-lg font-extrabold sm:text-xl">
                  Chọn Chi Nhánh Phục Vụ Gần Bạn
                </h2>
                <p className="mt-0.5 text-xs text-[#E7D8C9]">
                  Toàn bộ chi nhánh UnoPizza phục vụ chung một thực đơn — tồn kho
                  nguyên liệu &amp; thời gian giao hàng được tính theo chi nhánh bạn
                  chọn.
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="shrink-0 rounded-full text-[#FFF4E5] hover:bg-white/10"
                onClick={closePicker}
              >
                <X className="size-5" />
              </Button>
            </div>

            {pickerPrompt && (
              <div className="flex items-center gap-2 border-b border-amber-300 bg-amber-50 px-5 py-2.5 text-xs font-semibold text-amber-900">
                <AlertTriangle className="size-4 shrink-0 text-amber-600" />
                <span>{pickerPrompt}</span>
              </div>
            )}

            {/* Search, District Filter & View Toggle */}
            <div className="grid gap-2.5 border-b bg-[#F6EBDD]/60 px-5 py-3 sm:grid-cols-[1fr_180px_auto]">
              <div className="relative">
                <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-stone-400" />
                <Input
                  placeholder="Tìm tên chi nhánh, đường, quận..."
                  className="h-9 bg-white pl-9 text-xs"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <select
                className="h-9 rounded-md border bg-white px-3 text-xs font-medium"
                value={districtFilter}
                onChange={(e) => setDistrictFilter(e.target.value)}
              >
                <option value="ALL">Tất cả khu vực ({branches.length})</option>
                {districts.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
              <div className="inline-flex rounded-lg border bg-white p-0.5">
                <button
                  type="button"
                  onClick={() => setViewMode("LIST")}
                  className={`flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-bold transition ${
                    viewMode === "LIST"
                      ? "bg-[#8D2525] text-white"
                      : "text-stone-600 hover:bg-stone-100"
                  }`}
                >
                  <List className="size-3.5" />
                  Danh sách
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("MAP")}
                  className={`flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-bold transition ${
                    viewMode === "MAP"
                      ? "bg-[#8D2525] text-white"
                      : "text-stone-600 hover:bg-stone-100"
                  }`}
                >
                  <MapIcon className="size-3.5" />
                  Bản đồ
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-5">
              {viewMode === "MAP" && activeMapBranch && (
                <div className="mb-4 overflow-hidden rounded-xl border border-stone-200 bg-stone-100">
                  <div className="flex items-center justify-between bg-[#241B18]/95 px-4 py-2 text-xs text-[#FFF4E5]">
                    <span className="font-bold">
                      <MapPin className="mr-1 inline size-3.5 text-[#F4B860]" />
                      {activeMapBranch.name} — {activeMapBranch.address}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      className="h-7 bg-[#D9362B] px-3 text-[11px] font-bold text-white hover:bg-[#B4271D]"
                      onClick={() => requestSelectBranch(activeMapBranch)}
                    >
                      Chọn chi nhánh này
                    </Button>
                  </div>
                  <iframe
                    title={activeMapBranch.name}
                    className="h-64 w-full border-0"
                    loading="lazy"
                    src={`https://maps.google.com/maps?q=${encodeURIComponent(
                      `${activeMapBranch.address}, ${activeMapBranch.district}, TP.HCM`,
                    )}&output=embed`}
                  />
                </div>
              )}

              <div className="grid gap-3.5 sm:grid-cols-2">
                {filtered.map((b) => {
                  const isSelected = selectedBranch?.id === b.id
                  const isOpen = b.is_open_now ?? b.is_accepting_orders ?? true
                  return (
                    <div
                      key={b.id}
                      className={`flex flex-col justify-between rounded-xl border p-4 transition ${
                        isSelected
                          ? "border-[#8D2525] bg-[#FFF4E5]/70 ring-2 ring-[#8D2525]/25"
                          : "border-stone-200 bg-white hover:border-[#C99A56] hover:shadow-md"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setMapFocusBranch(b)}
                        className="flex w-full gap-3 text-left"
                      >
                        <img
                          src={
                            b.cover_image_url || "/images/menu/pizza-margherita.jpg"
                          }
                          alt={b.name}
                          className="size-16 shrink-0 rounded-lg border object-cover"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="text-sm font-extrabold text-[#241B18]">
                              {b.name}
                            </h3>
                            <Badge
                              className={
                                isOpen
                                  ? "shrink-0 bg-emerald-600 text-[10px] text-white"
                                  : "shrink-0 bg-stone-400 text-[10px] text-white"
                              }
                            >
                              {isOpen ? "Đang mở cửa" : "Tạm đóng"}
                            </Badge>
                          </div>
                          <p className="flex items-start gap-1 text-xs text-stone-600">
                            <MapPin className="mt-0.5 size-3.5 shrink-0 text-[#8D2525]" />
                            <span>
                              {b.address}, {b.district}
                            </span>
                          </p>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-stone-500">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="size-3" />
                              {formatHour(b.open_time)} – {formatHour(b.close_time)}
                            </span>
                            {b.phone && (
                              <span className="inline-flex items-center gap-1">
                                <Phone className="size-3" />
                                {b.phone}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>

                      <div className="mt-3 flex items-center justify-between gap-2 border-t pt-2.5">
                        <div className="flex gap-1.5 text-[10px] font-semibold text-stone-600">
                          <span className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2 py-0.5">
                            <Truck className="size-3 text-[#8D2525]" />
                            Giao tận nơi
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2 py-0.5">
                            <Store className="size-3 text-[#8D2525]" />
                            Đến lấy
                          </span>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          disabled={isSwitchingBranch}
                          onClick={(e) => {
                            e.stopPropagation()
                            requestSelectBranch(b)
                          }}
                          className={
                            isSelected
                              ? "h-8 gap-1 bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700"
                              : "h-8 gap-1 bg-[#D9362B] px-3 text-xs font-bold text-white hover:bg-[#922820]"
                          }
                        >
                          {isSelected ? (
                            <>
                              <CheckCircle2 className="size-3.5" />
                              Đang chọn
                            </>
                          ) : (
                            "Chọn chi nhánh"
                          )}
                        </Button>
                      </div>
                    </div>
                  )
                })}
              </div>

              {filtered.length === 0 && (
                <div className="py-10 text-center text-sm text-stone-500">
                  Không tìm thấy chi nhánh phù hợp với từ khóa "{search}".
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Dialog when switching branch with non-empty cart (TC06) */}
      {pendingSwitchBranch && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="Hủy chuyển chi nhánh"
            className="fixed inset-0 bg-black/75"
            onClick={cancelBranchSwitch}
          />
          <div
            role="alertdialog"
            aria-modal="true"
            aria-label="Xác nhận chuyển chi nhánh đặt hàng"
            className="relative z-10 w-full max-w-md rounded-2xl border border-amber-300 bg-white p-6 shadow-2xl"
          >
            <div className="flex items-start gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
                <AlertTriangle className="size-5" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-base font-extrabold text-[#241B18]">
                  Xác nhận chuyển chi nhánh đặt hàng?
                </h3>
                <p className="text-xs leading-relaxed text-stone-600">
                  Giỏ hàng của bạn hiện đang gắn với{" "}
                  <strong>{selectedBranch?.name}</strong>. Khi chuyển sang{" "}
                  <strong className="text-[#8D2525]">
                    {pendingSwitchBranch.name}
                  </strong>
                  :
                </p>
                <ul className="list-disc space-y-1 pl-4 text-xs text-stone-600">
                  <li>
                    Hệ thống sẽ kiểm tra lại tình trạng còn hàng &amp; tồn kho
                    nguyên liệu tại chi nhánh mới.
                  </li>
                  <li>
                    Phí giao hàng và thời gian giao dự kiến sẽ được tính lại theo
                    khoảng cách từ chi nhánh mới.
                  </li>
                  <li>
                    Các món không còn phục vụ tại chi nhánh mới sẽ được cảnh báo
                    trong giỏ hàng.
                  </li>
                </ul>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={cancelBranchSwitch}
                disabled={isSwitchingBranch}
              >
                Giữ chi nhánh cũ
              </Button>
              <Button
                type="button"
                size="sm"
                className="bg-[#D9362B] font-bold text-white hover:bg-[#922820]"
                onClick={confirmBranchSwitch}
                disabled={isSwitchingBranch}
              >
                {isSwitchingBranch
                  ? "Đang chuyển..."
                  : "Xác nhận chuyển chi nhánh"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
