import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { AxiosError } from "axios"
import { Flame, Minus, Package, Pencil, Plus, ShoppingCart, Trash2 } from "lucide-react"
import { useEffect, useState } from "react"
import { toast } from "sonner"

import { type CartPublic, CartsService, type CartType } from "@/client"
import { QueryErrorState } from "@/components/Common/QueryState"
import { LivePizzaCanvas } from "@/components/PizzaBuilder/LivePizzaCanvas"
import type { CustomPizzaConfig } from "@/lib/pizzaBuilderApi"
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
import { formatVnd } from "@/lib/format"

export function DualCartDrawer() {
  const [open, setOpen] = useState(false)
  const [activeTab, setActiveTab] = useState<CartType>("INSTANT")
  const navigate = useNavigate()
  const queryClient = useQueryClient()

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
        <QueryErrorState title="Không tải được giỏ hàng" onRetry={refetch} />
      )
    }

    const items = cart?.items ?? []
    if (items.length === 0) {
      return (
        <div className="flex flex-col items-center justify-center py-12 text-center text-muted-foreground">
          {type === "INSTANT" ? (
            <Flame className="mb-3 size-10 text-orange-400/70" />
          ) : (
            <Package className="mb-3 size-10 text-blue-400/70" />
          )}
          <p className="text-sm font-medium">
            {type === "INSTANT"
              ? "Giỏ Pizza Giao Ngay đang trống"
              : "Giỏ Nguyên Liệu & DIY Kit đang trống"}
          </p>
          <p className="mt-1 text-xs">
            {type === "INSTANT"
              ? "Chỉ đặt 1 quán mỗi đơn để đảm bảo bánh nóng giòn."
              : "Có thể gộp sản phẩm từ nhiều quán và tự động tách đơn."}
          </p>
        </div>
      )
    }

    const hasUnavailable = items.some((i) => i.is_available === false)

    return (
      <div className="flex flex-col gap-4">
        <div className="flex max-h-[55vh] flex-col gap-3 overflow-y-auto pr-1">
          {items.map((item) => {
            const customCfg = (
              item as { custom_config?: CustomPizzaConfig | null }
            ).custom_config
            const isCustomPizza = Boolean(customCfg?.is_custom_builder)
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
                className="rounded-xl border border-[#E6D8C5] bg-card p-3 shadow-xs"
              >
                <div className="flex items-start gap-3">
                  {isCustomPizza && customCfg && (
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
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-muted-foreground">
                      {item.store_name}
                    </p>
                    <p className="font-semibold leading-tight text-[#3B261D]">
                      {item.product_name}
                      {item.second_half_product_name
                        ? ` / ½ ${item.second_half_product_name}`
                        : ""}
                    </p>
                    {item.is_available === false && (
                      <Badge
                        variant="destructive"
                        className="mt-1 text-[10px]"
                      >
                        Ngưng bán / Hết hàng — hãy xóa trước khi thanh toán
                      </Badge>
                    )}
                    {item.selected_modifier_names &&
                      item.selected_modifier_names.length > 0 && (
                        <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                          {item.selected_modifier_names.join(" · ")}
                        </p>
                      )}
                  </div>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Xóa ${item.product_name}`}
                    disabled={removeItemMutation.isPending}
                    className="size-7 text-muted-foreground hover:text-destructive"
                    onClick={() => removeItemMutation.mutate(item.id)}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
                <div className="mt-3 flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-[#C83E2B]">
                    {formatVnd(item.line_total)}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {isCustomPizza && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 gap-1 border-[#DFCBB2] px-2 text-xs text-[#5C3D2E] hover:bg-[#FAF1E4]"
                        onClick={() => {
                          setOpen(false)
                          navigate({
                            to: "/builder",
                            search: { editItemId: item.id },
                          })
                        }}
                      >
                        <Pencil className="size-3" />
                        Sửa
                      </Button>
                    )}
                    <Button
                      size="icon"
                      variant="outline"
                      aria-label={`Giảm số lượng ${item.product_name}`}
                      className="size-7"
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
                    <span className="w-6 text-center text-sm font-medium">
                      {item.quantity}
                    </span>
                    <Button
                      size="icon"
                      variant="outline"
                      aria-label={`Tăng số lượng ${item.product_name}`}
                      className="size-7"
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

        <div className="border-t pt-4">
          <div className="mb-3 flex items-center justify-between text-sm">
            <span className="text-muted-foreground">Tạm tính</span>
            <span className="text-lg font-bold">
              {formatVnd(cart?.subtotal ?? 0)}
            </span>
          </div>
          {hasUnavailable && (
            <p className="mb-2 text-xs text-destructive">
              Vui lòng xóa các sản phẩm đã hết hàng / ngưng bán trước khi thanh
              toán.
            </p>
          )}
          <Button
            className="w-full bg-orange-600 hover:bg-orange-700"
            disabled={hasUnavailable}
            onClick={() => {
              setOpen(false)
              navigate({
                to: "/checkout",
                search: { type },
              })
            }}
          >
            Thanh toán {type === "INSTANT" ? "Giao Ngay" : "Nguyên Liệu & DIY"}
          </Button>
        </div>
      </div>
    )
  }

  return (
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
      <SheetContent className="w-full sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Giỏ hàng Unopizza</SheetTitle>
          <SheetDescription>
            Tách biệt luồng Pizza Tươi Giao Ngay và Nguyên Liệu / DIY Kit
          </SheetDescription>
        </SheetHeader>

        <Tabs
          value={activeTab}
          onValueChange={(v) => setActiveTab(v as CartType)}
          className="mt-4 px-4"
        >
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="INSTANT" className="gap-1.5">
              <Flame className="size-3.5 text-orange-500" />
              Giao Ngay ({instantCount})
            </TabsTrigger>
            <TabsTrigger value="STANDARD" className="gap-1.5">
              <Package className="size-3.5 text-blue-500" />
              DIY &amp; Xốt ({standardCount})
            </TabsTrigger>
          </TabsList>

          <TabsContent value="INSTANT" className="mt-4">
            {renderCartBody(
              instantQuery.data,
              "INSTANT",
              instantQuery.isLoading,
              instantQuery.isError,
              () => instantQuery.refetch(),
            )}
          </TabsContent>
          <TabsContent value="STANDARD" className="mt-4">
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
  )
}
