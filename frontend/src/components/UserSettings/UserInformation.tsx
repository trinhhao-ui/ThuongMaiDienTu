import { zodResolver } from "@hookform/resolvers/zod"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import {
  Calendar,
  CheckCircle2,
  Edit3,
  Mail,
  Phone,
  ShieldCheck,
  User as UserIcon,
} from "lucide-react"
import { useEffect, useState } from "react"
import { useForm } from "react-hook-form"
import { z } from "zod"

import { UsersService, type UserUpdateMe } from "@/client"
import { VN_PHONE_REGEX } from "@/components/Checkout/AddAddressDialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { LoadingButton } from "@/components/ui/loading-button"
import useAuth from "@/hooks/useAuth"
import useCustomToast from "@/hooks/useCustomToast"
import { formatDateTime } from "@/lib/format"
import { handleError } from "@/utils"

const formSchema = z.object({
  full_name: z
    .string()
    .trim()
    .max(80, { message: "Họ và tên tối đa 80 ký tự" })
    .optional(),
  email: z.email({ message: "Địa chỉ email không hợp lệ" }),
  phone: z
    .string()
    .trim()
    .refine((v) => !v || VN_PHONE_REGEX.test(v.replace(/\s+/g, "")), {
      message: "Số điện thoại Việt Nam không hợp lệ (vd: 0909123456)",
    })
    .optional(),
})

type FormData = z.infer<typeof formSchema>

interface UserInformationProps {
  externalEditSignal?: number
}

const ROLE_LABELS: Record<string, string> = {
  CUSTOMER: "Khách hàng",
  STAFF: "Nhân viên vận hành",
  STORE_MANAGER: "Quản lý chi nhánh",
  ADMIN: "Quản trị viên",
}

const UserInformation = ({ externalEditSignal }: UserInformationProps) => {
  const queryClient = useQueryClient()
  const { showSuccessToast, showErrorToast } = useCustomToast()
  const [editMode, setEditMode] = useState(false)
  const { user: currentUser } = useAuth()

  const userExt = currentUser as
    | (typeof currentUser & { phone?: string | null; created_at?: string | null })
    | undefined

  const form = useForm<FormData>({
    resolver: zodResolver(formSchema),
    mode: "onBlur",
    criteriaMode: "all",
    defaultValues: {
      full_name: currentUser?.full_name ?? "",
      email: currentUser?.email ?? "",
      phone: userExt?.phone ?? "",
    },
  })

  useEffect(() => {
    if (externalEditSignal && externalEditSignal > 0) {
      setEditMode(true)
    }
  }, [externalEditSignal])

  useEffect(() => {
    if (currentUser) {
      form.reset({
        full_name: currentUser.full_name ?? "",
        email: currentUser.email ?? "",
        phone: userExt?.phone ?? "",
      })
    }
  }, [currentUser, userExt?.phone, form])

  const mutation = useMutation({
    mutationFn: (data: UserUpdateMe) =>
      UsersService.updateUserMe({ body: data }),
    onSuccess: () => {
      showSuccessToast("Đã cập nhật thông tin cá nhân thành công!")
      setEditMode(false)
    },
    onError: handleError.bind(showErrorToast),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["currentUser"] })
    },
  })

  const onSubmit = (data: FormData) => {
    const updateData: Record<string, string | null | undefined> = {}
    if ((data.full_name ?? "") !== (currentUser?.full_name ?? "")) {
      updateData.full_name = data.full_name?.trim() || null
    }
    if (data.email !== currentUser?.email) {
      updateData.email = data.email.trim()
    }
    const cleanPhone = data.phone?.replace(/\s+/g, "") || ""
    if (cleanPhone !== (userExt?.phone ?? "")) {
      updateData.phone = cleanPhone || null
    }
    if (Object.keys(updateData).length === 0) {
      setEditMode(false)
      return
    }
    mutation.mutate(updateData as UserUpdateMe)
  }

  const onCancel = () => {
    form.reset({
      full_name: currentUser?.full_name ?? "",
      email: currentUser?.email ?? "",
      phone: userExt?.phone ?? "",
    })
    setEditMode(false)
  }

  const initials = (currentUser?.full_name || currentUser?.email || "UP")
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase()

  return (
    <Card className="border-[#E6D3BF] bg-white shadow-sm">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-[#F3E5D5] pb-4">
        <div className="flex items-center gap-3">
          <div className="flex size-12 items-center justify-center rounded-2xl bg-gradient-to-br from-[#D9362B] to-[#922820] text-lg font-extrabold text-white shadow-sm">
            {initials}
          </div>
          <div>
            <CardTitle className="text-lg font-bold text-[#29211D]">
              Hồ sơ cá nhân
            </CardTitle>
            <CardDescription className="text-xs">
              Cập nhật họ tên, email và số điện thoại nhận hàng UnoPizza
            </CardDescription>
          </div>
        </div>
        {!editMode && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5 border-[#D9362B]/40 text-[#D9362B] hover:bg-[#FFF4E5] hover:text-[#B4271D]"
            onClick={() => setEditMode(true)}
          >
            <Edit3 className="size-3.5" />
            Chỉnh sửa hồ sơ
          </Button>
        )}
      </CardHeader>

      <CardContent className="pt-5">
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="full_name"
                render={({ field }) => (
                  <FormItem className="rounded-xl border border-[#F0E2D2] bg-[#FFFBF7] p-3.5">
                    <FormLabel className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                      <UserIcon className="size-3.5 text-[#D9362B]" />
                      Họ và tên
                    </FormLabel>
                    {editMode ? (
                      <>
                        <FormControl>
                          <Input
                            type="text"
                            placeholder="Nhập họ và tên của bạn"
                            className="bg-white"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </>
                    ) : (
                      <p className="pt-1 text-sm font-bold text-[#29211D]">
                        {field.value || "Chưa cập nhật"}
                      </p>
                    )}
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem className="rounded-xl border border-[#F0E2D2] bg-[#FFFBF7] p-3.5">
                    <FormLabel className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                      <Mail className="size-3.5 text-[#D9362B]" />
                      Địa chỉ Email
                    </FormLabel>
                    {editMode ? (
                      <>
                        <FormControl>
                          <Input
                            type="email"
                            placeholder="email@example.com"
                            className="bg-white"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </>
                    ) : (
                      <p className="truncate pt-1 text-sm font-bold text-[#29211D]">
                        {field.value}
                      </p>
                    )}
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="phone"
                render={({ field }) => (
                  <FormItem className="rounded-xl border border-[#F0E2D2] bg-[#FFFBF7] p-3.5">
                    <FormLabel className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                      <Phone className="size-3.5 text-[#D9362B]" />
                      Số điện thoại
                    </FormLabel>
                    {editMode ? (
                      <>
                        <FormControl>
                          <Input
                            type="tel"
                            placeholder="0909123456"
                            className="bg-white"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </>
                    ) : (
                      <p className="pt-1 text-sm font-bold text-[#29211D]">
                        {field.value || "Chưa cập nhật"}
                      </p>
                    )}
                  </FormItem>
                )}
              />

              <div className="rounded-xl border border-[#F0E2D2] bg-[#FFFBF7] p-3.5">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                  <Calendar className="size-3.5 text-[#D9362B]" />
                  Ngày tạo tài khoản &amp; Trạng thái
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-[#29211D]">
                    {userExt?.created_at
                      ? formatDateTime(userExt.created_at)
                      : "Thành viên UnoPizza"}
                  </span>
                  <Badge className="gap-1 bg-emerald-100 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100">
                    <CheckCircle2 className="size-3" />
                    {currentUser?.is_active ? "Đang hoạt động" : "Tạm khóa"}
                  </Badge>
                  <Badge variant="outline" className="gap-1 text-[11px]">
                    <ShieldCheck className="size-3 text-[#C99A56]" />
                    {ROLE_LABELS[currentUser?.role ?? "CUSTOMER"] ??
                      currentUser?.role}
                  </Badge>
                </div>
              </div>
            </div>

            {editMode && (
              <div className="flex items-center justify-end gap-2.5 border-t border-dashed pt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={onCancel}
                  disabled={mutation.isPending}
                >
                  Hủy thay đổi
                </Button>
                <LoadingButton
                  type="submit"
                  loading={mutation.isPending}
                  disabled={!form.formState.isDirty}
                  className="bg-[#D9362B] font-bold text-white hover:bg-[#B4271D]"
                >
                  Lưu thông tin
                </LoadingButton>
              </div>
            )}
          </form>
        </Form>
      </CardContent>
    </Card>
  )
}

export default UserInformation
