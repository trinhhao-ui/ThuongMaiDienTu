import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { AxiosError } from "axios"
import {
  ArrowRight,
  Flame,
  MapPin,
  Minus,
  Package,
  Pencil,
  Plus,
  ShoppingBag,
  ShoppingCart,
  Store,
  TicketPercent,
  Trash2,
  Truck,
} from "lucide-react"
import { useEffect, useState } from "react"
import { toast } from "sonner"

import {
  type CartItemPublic,
  type CartPublic,
  CartsService,
  type CartType,
} from "@/client"
import { QueryErrorState } from "@/components/Common/QueryState"
import { LivePizzaCanvas } from "@/components/PizzaBuilder/LivePizzaCanvas"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useBranch } from "@/contexts/BranchContext"
import { formatVnd } from "@/lib/format"
import type { CustomPizzaConfig } from "@/lib/pizzaBuilderApi"

const EST_SHIPPING_INSTANT = 25_000
const EST_SHIPPING_STANDARD = 30_000

export function DualCartDrawer() {
  const [open, setOpen] = useState(false)
  const [activeTab, setActiveTab] = useState<CartType>("INSTANT")
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { selectedBranch, openPicker } = useBranch()

  useEffect(() => {
    const onOpenCart = () => {
      setActiveTab("INSTANT")
      setOpen(true)
    }
    window.addEventListener("unopizza:open-cart", onOpenCart)
    return () => window.removeEventListener("unopizza:open-cart", onOpenCart)
  }, [])

  const instantQuery = useQuery({
    queryKey: ["cart", "INSTANT"],
    queryFn: async () =>
      (await CartsService.getMyCart({ path: { cart_type: "INSTANT" } })).data,
  })

  const standardQuery = useQuery({
    queryKey: ["cart", "STANDARD"],
    queryFn: async () =>
      (await CartsService.getMyCart({ path: { cart_type: "STANDARD" } })).data,
  })

  const updateQtyMutation = useMutation({
    mutationFn: ({ itemId, quantity }: { itemId: string; quantity: number }) =>
      CartsService.updateCartItem({
        path: { item_id: itemId },
        body: { quantity },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cart"] })
    },
    onError: (err) => {
      const detail =
        err instanceof AxiosError
          ? (err.response?.data as { detail?: string })?.detail
          : undefined
      toast.error(detail || "Không thể cập nhật số lượng")
    },
  })

  const removeItemMutation = useMutation({
    mutationFn: (itemId: string) =>
      CartsService.removeCartItem({ path: { item_id: itemId } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["cart"] })
      toast.success("Đã xóa sản phẩm khỏi giỏ")
    },
    onError: (err) => {
      const detail =
        err instanceof AxiosError
          ? (err.response?.data as { detail?: string })?.detail
          : undefined
      toast.error(detail || "Không thể xóa sản phẩm khỏi giỏ")
    },
  })

  const instantCount = instantQuery.data?.item_count ?? 0
  const standardCount = standardQuery.data?.item_count ?? 0
  const totalCount = instantCount + standardCount

  const handleEditCartItem = (item: CartItemPublic, isCustomPizza: boolean) => {
    setOpen(false)
    if (isCustomPizza) {
      navigate({
        to: "/builder",
        search: { editItemId: item.id },
      })
      return
    }
    navigate({
      to: "/products/$productId",
      params: { productId: item.product_id },
      search: { editCartItemId: item.id },
    })
  }

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      if (instantCount === 0 && standardCount > 0) {
        setActiveTab("STANDARD")
      } else if (standardCount === 0 && instantCount > 0) {
        setActiveTab("INSTANT")
      }
    }
    setOpen(nextOpen)
  }

  const renderCartBody = (
    cart: CartPublic | undefined,
    type: CartType,
    isLoading: boolean,
    isError: boolean,
    refetch: () => void,
  ) => {
    if (isLoading) {
      return (
        <p className="py-10 text-center text-sm text-muted-foreground">
          Đang tải giỏ hàng...
        </p>
      )
    }
    if (isError) {
      return (
        <div className="px-4 py-6">
          <QueryErrorState title="Không tải được giỏ hàng" onRetry={refetch} />
        </div>
      )
    }

    const items = cart?.items ?? []
    if (items.length === 0) {
      return (
        <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center text-muted-foreground">
          {type === "INSTANT" ? (
            <Flame className="mb-3 size-11 text-orange-400/70" />
          ) : (
            <Package className="mb-3 size-11 text-blue-400/70" />
          )}
          <p className="text-sm font-bold text-[#241B18]">
            {type === "INSTANT"
              ? "Giỏ Pizza Giao Ngay đang trống"
              : "Giỏ Nguyên Liệu & DIY Kit đang trống"}
          </p>
          <p className="mt-1 text-xs text-stone-500">
            Hãy chọn món ngon từ thực đơn chung UnoPizza để bắt đầu đặt hàng.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-4 border-[#8D2525] font-bold text-[#8D2525] hover:bg-[#8D2525] hover:text-white"
            onClick={() => {
              setOpen(false)
              navigate({ to: "/menu" })
            }}
          >
            Khám phá thực đơn
          </Button>
        </div>
      )
    }

    const hasUnavailable = items.some((i) => i.is_available === false)
    const subtotal = cart?.subtotal ?? 0
    const estShip =
      type === "INSTANT" ? EST_SHIPPING_INSTANT : EST_SHIPPING_STANDARD
    const estGrandTotal = subtotal + estShip

    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {/* Phần 2: Danh sách sản phẩm cuộn độc lập */}
        <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-4 py-2">
          {items.map((item) => {
            const customCfg = (
              item as { custom_config?: CustomPizzaConfig | null }
            ).custom_config
            const isCustomPizza = Boolean(customCfg?.is_custom_builder)
            const thumbUrl = (
              item as { product_image_url?: string | null }
            ).product_image_url
            const crust = customCfg?.ingredients.find(
              (i) => i.category === "CRUST",
            )
            const sauce = customCfg?.ingredients.find(
              (i) => i.category === "SAUCE",
            )
            const cheese = customCfg?.ingredients.find(
              (i) => i.category === "CHEESE",
            )
            const toppings =
              customCfg?.ingredients.filter(
                (i) => i.category === "MEAT" || i.category === "VEGGIE",
              ) ?? []

            return (
              <div
                key={item.id}
                className="rounded-xl border border-[#E6D8C5] bg-white p-3 shadow-xs transition hover:border-[#C99A56]"
              >
                <div className="flex items-start gap-3">
                  {isCustomPizza && customCfg ? (
                    <div className="size-16 shrink-0 overflow-hidden rounded-lg border border-[#E6D8C5]">
                      <LivePizzaCanvas
                        size={customCfg.size}
                        crustKey={crust?.visual_key ?? "original_crust"}
                        sauceKey={sauce?.visual_key ?? null}
                        cheeseKey={cheese?.visual_key ?? null}
                        toppings={toppings}
                        isBaked
                        compact
                      />
                    </div>
                  ) : (
                    <img
                      src={thumbUrl || "/images/menu/pizza-margherita.jpg"}
                      alt={item.product_name}
                      onError={(e) => {
                        const img = e.currentTarget
                        if (!img.dataset.fb) {
                          img.dataset.fb = "1"
                          img.src = "/images/menu/pizza-margherita.jpg"
                        }
                      }}
                      className="size-16 shrink-0 rounded-lg border border-[#E6D8C5] bg-stone-100 object-cover"
                    />
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleEditCartItem(item, isCustomPizza)}
                        className="text-left text-[13.5px] font-bold leading-snug text-[#241B18] transition hover:text-[#D9362B]"
                        title="Nhấn để mở trang 3D chỉnh sửa món"
                      >
                        {item.product_name}
                        {item.second_half_product_name
                          ? ` / ½ ${item.second_half_product_name}`
                          : ""}
                      </button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Xóa ${item.product_name}`}
                        disabled={removeItemMutation.isPending}
                        className="-mt-1 -mr-1 size-7 shrink-0 text-stone-400 hover:bg-red-50 hover:text-red-600"
                        onClick={() => removeItemMutation.mutate(item.id)}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>

                    {item.selected_modifier_names &&
                      item.selected_modifier_names.length > 0 && (
                        <p className="mt-0.5 line-clamp-2 text-[11.5px] text-stone-500">
                          {item.selected_modifier_names.join(" · ")}
                        </p>
                      )}

                    {item.note && (
                      <p className="mt-0.5 line-clamp-1 text-[11px] italic text-[#8D2525]">
                        Ghi chú: {item.note}
                      </p>
                    )}

                    <p className="mt-0.5 text-[11px] text-stone-500">
                      Đơn giá:{" "}
                      <span className="font-semibold text-stone-700">
                        {formatVnd(item.unit_price)}
                      </span>
                    </p>

                    {item.is_available === false && (
                      <Badge
                        variant="destructive"
                        className="mt-1 text-[10px]"
                      >
                        {(item as { unavailable_reason?: string | null })
                          .unavailable_reason ||
                          "Ngưng bán / Hết hàng tại chi nhánh — hãy xóa hoặc đổi chi nhánh"}
                      </Badge>
                    )}
                  </div>
                </div>

                <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-dashed border-[#EFE3D3] pt-2">
                  <span className="text-sm font-extrabold text-[#D9362B]">
                    {formatVnd(item.line_total)}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 gap-1 border-[#DFCBB2] px-2 text-xs font-semibold text-[#5C3D2E] hover:border-[#D9362B] hover:bg-[#FFF4E5] hover:text-[#D9362B]"
                      onClick={() => handleEditCartItem(item, isCustomPizza)}
                    >
                      <Pencil className="size-3" />
                      Chỉnh sửa
                    </Button>
                    <Button
                      size="icon"
                      variant="outline"
                      aria-label={`Giảm số lượng ${item.product_name}`}
                      className="size-7 border-[#DFCBB2]"
                      disabled={
                        item.quantity <= 1 || updateQtyMutation.isPending
                      }
                      onClick={() =>
                        updateQtyMutation.mutate({
                          itemId: item.id,
                          quantity: item.quantity - 1,
                        })
                      }
                    >
                      <Minus className="size-3" />
                    </Button>
                    <span className="w-6 text-center text-sm font-bold text-[#241B18]">
                      {item.quantity}
                    </span>
                    <Button
                      size="icon"
                      variant="outline"
                      aria-label={`Tăng số lượng ${item.product_name}`}
                      className="size-7 border-[#DFCBB2]"
                      disabled={updateQtyMutation.isPending}
                      onClick={() =>
                        updateQtyMutation.mutate({
                          itemId: item.id,
                          quantity: item.quantity + 1,
                        })
                      }
                    >
                      <Plus className="size-3" />
                    </Button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>

        {/* Phần 3: Tổng kết đơn hàng (Luôn ghim cố định ở đáy Drawer) */}
        <div className="shrink-0 space-y-2.5 border-t-2 border-[#E6D8C5] bg-[#FAF2E6] px-4 pt-3 pb-4 shadow-[0_-6px_20px_rgba(36,27,24,0.08)]">
          <div className="space-y-1 text-xs text-stone-700">
            <div className="flex items-center justify-between">
              <span>Tổng tiền sản phẩm ({cart?.item_count ?? 0} món)</span>
              <span className="font-bold text-[#241B18]">
                {formatVnd(subtotal)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1">
                <TicketPercent className="size-3.5 text-[#8D2525]" />
                Ưu đãi &amp; Voucher
              </span>
              <span className="text-[11px] font-medium text-[#8D2525]">
                Chọn tại bước đặt hàng
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span>Phí giao hàng dự kiến</span>
              <span className="font-semibold text-[#241B18]">
                {formatVnd(estShip)}{" "}
                <span className="text-[10px] font-normal text-stone-500">
                  (0đ nếu đến lấy)
                </span>
              </span>
            </div>
            <div className="flex items-center justify-between border-t border-[#E6D8C5] pt-2 text-sm">
              <span className="font-extrabold text-[#241B18]">
                Tổng thanh toán dự kiến
              </span>
              <span className="text-lg font-black text-[#D9362B]">
                {formatVnd(estGrandTotal)}
              </span>
            </div>
          </div>

          {hasUnavailable && (
            <p className="rounded-lg bg-red-100 px-2.5 py-1.5 text-[11px] font-semibold text-red-800">
              Có món tạm hết hàng tại chi nhánh này — vui lòng xóa hoặc đổi chi
              nhánh trước khi đặt hàng.
            </p>
          )}

          <div className="flex flex-col gap-2">
            <Button
              type="button"
              size="lg"
              className="h-11 w-full gap-2 rounded-xl bg-[#D9362B] text-[14.5px] font-extrabold tracking-wide text-white shadow-md shadow-[#D9362B]/25 transition hover:bg-[#922820] active:scale-[0.99]"
              disabled={hasUnavailable}
              onClick={() => {
                if (!selectedBranch) {
                  setOpen(false)
                  openPicker(
                    "Vui lòng chọn chi nhánh UnoPizza phục vụ trước khi tiến hành đặt hàng.",
                  )
                  return
                }
                setOpen(false)
                navigate({
                  to: "/checkout",
                  search: { type },
                })
              }}
            >
              <ShoppingBag className="size-4.5" />
              {selectedBranch
                ? "TIẾN HÀNH ĐẶT HÀNG"
                : "CHỌN CHI NHÁNH & ĐẶT HÀNG"}
              <ArrowRight className="size-4" />
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 w-full text-xs font-bold text-[#5C3D2E] hover:bg-[#EFE3D3] hover:text-[#241B18]"
              onClick={() => setOpen(false)}
            >
              Tiếp tục mua sắm
            </Button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <>
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="relative gap-2 rounded-full border-[#F4B860] bg-[#F4B860] px-3.5 font-extrabold text-[#1F1714] shadow-sm transition hover:border-[#f7c87d] hover:bg-[#f7c87d] hover:text-[#1F1714]"
        >
          <ShoppingCart className="size-4 text-[#1F1714]" />
          <span className="hidden sm:inline">Giỏ hàng</span>
          {totalCount > 0 && (
            <Badge className="bg-[#D9362B] px-1.5 py-0 text-xs font-bold text-white">
              {totalCount}
            </Badge>
          )}
        </Button>
      </SheetTrigger>
      <SheetContent className="flex h-dvh w-full flex-col gap-0 overflow-hidden bg-[#FFFDF9] p-0 sm:max-w-md">
        {/* Phần 1: Tiêu đề + Thông tin chi nhánh cố định trên cùng */}
        <div className="shrink-0 border-b border-[#E6D8C5] bg-white px-4 pt-4 pb-3">
          <SheetHeader className="p-0 pr-7">
            <SheetTitle className="text-base font-extrabold text-[#241B18]">
              Giỏ hàng UnoPizza
            </SheetTitle>
            <SheetDescription className="text-xs text-stone-500">
              Kiểm tra món, số lượng và tiến hành đặt hàng nhanh chóng
            </SheetDescription>
          </SheetHeader>

          <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-[#DFCBB4] bg-[#F6EBDD]/70 px-3 py-2 text-xs">
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="flex items-center gap-1 font-bold text-[#241B18]">
                <MapPin className="size-3.5 shrink-0 text-[#D9362B]" />
                <span className="truncate">
                  {selectedBranch ? selectedBranch.name : "Chưa chọn chi nhánh"}
                </span>
              </p>
              <p className="truncate text-[11px] text-stone-600">
                {selectedBranch
                  ? `${selectedBranch.address}, ${selectedBranch.district}`
                  : "Chọn chi nhánh để xem tồn kho & đặt hàng"}
              </p>
              <div className="flex items-center gap-2 pt-0.5 text-[10.5px] font-semibold text-[#6E4F3E]">
                <span className="inline-flex items-center gap-1">
                  <Truck className="size-3 text-[#8D2525]" />
                  Giao tận nơi
                </span>
                <span>·</span>
                <span className="inline-flex items-center gap-1">
                  <Store className="size-3 text-[#8D2525]" />
                  Đến quán lấy
                </span>
              </div>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 shrink-0 border-[#8D2525] px-2.5 text-[11px] font-bold text-[#8D2525] hover:bg-[#8D2525] hover:text-white"
              onClick={() => openPicker()}
            >
              {selectedBranch ? "Đổi chi nhánh" : "Chọn ngay"}
            </Button>
          </div>
        </div>

        <Tabs
          value={activeTab}
          onValueChange={(v) => setActiveTab(v as CartType)}
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="shrink-0 px-4 pt-3 pb-1">
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="INSTANT" className="gap-1.5 text-xs font-bold">
                <Flame className="size-3.5 text-orange-500" />
                Giao Ngay ({instantCount})
              </TabsTrigger>
              <TabsTrigger
                value="STANDARD"
                className="gap-1.5 text-xs font-bold"
              >
                <Package className="size-3.5 text-blue-500" />
                DIY &amp; Xốt ({standardCount})
              </TabsTrigger>
            </TabsList>
          </div>

          <TabsContent
            value="INSTANT"
            className="mt-1 flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden"
          >
            {renderCartBody(
              instantQuery.data,
              "INSTANT",
              instantQuery.isLoading,
              instantQuery.isError,
              () => instantQuery.refetch(),
            )}
          </TabsContent>
          <TabsContent
            value="STANDARD"
            className="mt-1 flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden"
          >
            {renderCartBody(
              standardQuery.data,
              "STANDARD",
              standardQuery.isLoading,
              standardQuery.isError,
              () => standardQuery.refetch(),
            )}
          </TabsContent>
        </Tabs>
      </SheetContent>
    </Sheet>
    </>
  )
}
