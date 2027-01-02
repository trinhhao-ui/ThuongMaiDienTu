import { zodResolver } from "@hookform/resolvers/zod"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { KeyRound, ShieldCheck } from "lucide-react"
import { useForm } from "react-hook-form"
import { z } from "zod"

import { type UpdatePassword, UsersService } from "@/client"
import { Badge } from "@/components/ui/badge"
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
import { LoadingButton } from "@/components/ui/loading-button"
import { PasswordInput } from "@/components/ui/password-input"
import useCustomToast from "@/hooks/useCustomToast"
import { handleError } from "@/utils"

const formSchema = z
  .object({
    current_password: z
      .string()
      .min(1, { message: "Vui lòng nhập mật khẩu hiện tại" })
      .min(8, { message: "Mật khẩu phải có ít nhất 8 ký tự" }),
    new_password: z
      .string()
      .min(1, { message: "Vui lòng nhập mật khẩu mới" })
      .min(8, { message: "Mật khẩu mới phải có ít nhất 8 ký tự" }),
    confirm_password: z
      .string()
      .min(1, { message: "Vui lòng xác nhận mật khẩu mới" }),
  })
  .refine((data) => data.new_password === data.confirm_password, {
    message: "Mật khẩu xác nhận không khớp",
    path: ["confirm_password"],
  })

type FormData = z.infer<typeof formSchema>

const ChangePassword = () => {
  const queryClient = useQueryClient()
  const { showSuccessToast, showErrorToast } = useCustomToast()
  const form = useForm<FormData>({
    resolver: zodResolver(formSchema),
    mode: "onSubmit",
    criteriaMode: "all",
    defaultValues: {
      current_password: "",
      new_password: "",
      confirm_password: "",
    },
  })

  const mutation = useMutation({
    mutationFn: (data: UpdatePassword) =>
      UsersService.updatePasswordMe({ body: data }),
    onSuccess: () => {
      showSuccessToast(
        "Đã đổi mật khẩu thành công! Vui lòng đăng nhập lại với mật khẩu mới.",
      )
      form.reset()
      localStorage.removeItem("access_token")
      queryClient.clear()
      window.location.href = "/login"
    },
    onError: handleError.bind(showErrorToast),
  })

  const onSubmit = async (data: FormData) => {
    mutation.mutate(data)
  }

  return (
    <Card className="border-[#E6D3BF] bg-white shadow-sm">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b border-[#F3E5D5] pb-4">
        <div className="flex items-center gap-2.5">
          <div className="flex size-10 items-center justify-center rounded-xl bg-[#FFF4E5] text-[#D9362B]">
            <KeyRound className="size-5" />
          </div>
          <div>
            <CardTitle className="text-base font-bold text-[#29211D]">
              Đổi mật khẩu đăng nhập
            </CardTitle>
            <CardDescription className="text-xs">
              Nên dùng mật khẩu mạnh tối thiểu 8 ký tự kết hợp chữ hoa, số và ký
              tự đặc biệt
            </CardDescription>
          </div>
        </div>
        <Badge className="gap-1 bg-emerald-100 text-xs font-semibold text-emerald-800 hover:bg-emerald-100">
          <ShieldCheck className="size-3.5" />
          Phiên JWT đang được bảo vệ
        </Badge>
      </CardHeader>

      <CardContent className="pt-5">
        <Form {...form}>
          <form
            onSubmit={form.handleSubmit(onSubmit)}
            className="max-w-lg space-y-4"
          >
            <FormField
              control={form.control}
              name="current_password"
              render={({ field, fieldState }) => (
                <FormItem>
                  <FormLabel>Mật khẩu hiện tại</FormLabel>
                  <FormControl>
                    <PasswordInput
                      data-testid="current-password-input"
                      placeholder="Nhập mật khẩu hiện tại"
                      aria-invalid={fieldState.invalid}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="new_password"
                render={({ field, fieldState }) => (
                  <FormItem>
                    <FormLabel>Mật khẩu mới</FormLabel>
                    <FormControl>
                      <PasswordInput
                        data-testid="new-password-input"
                        placeholder="Tối thiểu 8 ký tự"
                        aria-invalid={fieldState.invalid}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="confirm_password"
                render={({ field, fieldState }) => (
                  <FormItem>
                    <FormLabel>Xác nhận mật khẩu mới</FormLabel>
                    <FormControl>
                      <PasswordInput
                        data-testid="confirm-password-input"
                        placeholder="Nhập lại mật khẩu mới"
                        aria-invalid={fieldState.invalid}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <LoadingButton
              type="submit"
              loading={mutation.isPending}
              className="bg-[#D9362B] font-bold text-white hover:bg-[#B4271D]"
            >
              Cập nhật mật khẩu
            </LoadingButton>
          </form>
        </Form>
      </CardContent>
    </Card>
  )
}

export default ChangePassword
