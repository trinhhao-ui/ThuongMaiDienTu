import { zodResolver } from "@hookform/resolvers/zod"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Plus } from "lucide-react"
import { useState } from "react"
import { useForm } from "react-hook-form"
import { z } from "zod"

import { type UserCreate, type UserRole, UsersService } from "@/client"
import { api } from "@/lib/api"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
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
import useCustomToast from "@/hooks/useCustomToast"
import { handleError } from "@/utils"

const formSchema = z
  .object({
    email: z.email({ message: "Địa chỉ email không hợp lệ" }),
    full_name: z.string().optional(),
    role: z.enum(["CUSTOMER", "STAFF", "STORE_MANAGER", "ADMIN"]),
    managed_store_id: z.string().optional(),
    password: z
      .string()
      .min(1, { message: "Vui lòng nhập mật khẩu" })
      .min(8, { message: "Mật khẩu phải có ít nhất 8 ký tự" }),
    confirm_password: z
      .string()
      .min(1, { message: "Vui lòng xác nhận mật khẩu" }),
    is_active: z.boolean(),
  })
  .refine((data) => data.password === data.confirm_password, {
    message: "Mật khẩu xác nhận không khớp",
    path: ["confirm_password"],
  })
  .refine(
    (data) =>
      !["STORE_MANAGER", "STAFF"].includes(data.role) ||
      Boolean(data.managed_store_id?.trim()),
    {
      message:
        "Vui lòng chọn chi nhánh làm việc cho tài khoản STORE_MANAGER hoặc STAFF",
      path: ["managed_store_id"],
    },
  )

type FormData = z.infer<typeof formSchema>

const AddUser = () => {
  const [isOpen, setIsOpen] = useState(false)
  const queryClient = useQueryClient()
  const { showSuccessToast, showErrorToast } = useCustomToast()

  const form = useForm<FormData>({
    resolver: zodResolver(formSchema),
    mode: "onBlur",
    criteriaMode: "all",
    defaultValues: {
      email: "",
      full_name: "",
      role: "CUSTOMER",
      managed_store_id: "",
      password: "",
      confirm_password: "",
      is_active: true,
    },
  })

  const selectedRole = form.watch("role")
  const needsBranch =
    selectedRole === "STORE_MANAGER" || selectedRole === "STAFF"
  const storesQuery = useQuery({
    queryKey: ["admin-stores-options"],
    enabled: isOpen && needsBranch,
    queryFn: async () => {
      const res = await api.get<{
        data: Array<{ id: string; name: string; district: string }>
      }>("/stores")
      return res.data.data ?? []
    },
  })

  const mutation = useMutation({
    mutationFn: (data: UserCreate) => UsersService.createUser({ body: data }),
    onSuccess: () => {
      showSuccessToast("Đã tạo tài khoản thành công")
      form.reset()
      setIsOpen(false)
    },
    onError: handleError.bind(showErrorToast),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["users"] })
    },
  })

  const onSubmit = (data: FormData) => {
    const { confirm_password: _, managed_store_id, ...rest } = data
    mutation.mutate({
      ...rest,
      role: rest.role as UserRole,
      is_superuser: rest.role === "ADMIN",
      ...(needsBranch && managed_store_id
        ? { managed_store_id }
        : { managed_store_id: null }),
    } as UserCreate)
  }

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger asChild>
        <Button className="my-4">
          <Plus className="mr-2" />
          Thêm tài khoản
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Thêm tài khoản mới</DialogTitle>
          <DialogDescription>
            Điền thông tin bên dưới để cấp tài khoản mới trong hệ thống.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)}>
            <div className="grid gap-4 py-4">
              <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Email <span className="text-destructive">*</span>
                    </FormLabel>
                    <FormControl>
                      <Input
                        placeholder="email@unopizza.vn"
                        type="email"
                        {...field}
                        required
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="full_name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Họ tên</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="Nguyễn Văn A"
                        type="text"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="role"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Vai trò</FormLabel>
                    <FormControl>
                      <select
                        className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                        value={field.value}
                        onChange={field.onChange}
                      >
                        <option value="CUSTOMER">Khách hàng (CUSTOMER)</option>
                        <option value="STAFF">Nhân viên (STAFF)</option>
                        <option value="STORE_MANAGER">Quản lý chi nhánh (STORE_MANAGER)</option>
                        <option value="ADMIN">Quản trị viên (ADMIN)</option>
                      </select>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {needsBranch && (
                <FormField
                  control={form.control}
                  name="managed_store_id"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        {selectedRole === "STORE_MANAGER"
                          ? "Chi nhánh quản lý"
                          : "Chi nhánh làm việc"}{" "}
                        <span className="text-destructive">*</span>
                      </FormLabel>
                      <FormControl>
                        <select
                          className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                          value={field.value ?? ""}
                          onChange={field.onChange}
                        >
                          <option value="">-- Chọn chi nhánh UnoPizza --</option>
                          {(storesQuery.data ?? []).map((st) => (
                            <option key={st.id} value={st.id}>
                              {st.name} ({st.district})
                            </option>
                          ))}
                        </select>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}

              <FormField
                control={form.control}
                name="password"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Đặt mật khẩu <span className="text-destructive">*</span>
                    </FormLabel>
                    <FormControl>
                      <Input
                        placeholder="Ít nhất 8 ký tự"
                        type="password"
                        {...field}
                        required
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="confirm_password"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Xác nhận mật khẩu{" "}
                      <span className="text-destructive">*</span>
                    </FormLabel>
                    <FormControl>
                      <Input
                        placeholder="Nhập lại mật khẩu"
                        type="password"
                        {...field}
                        required
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="is_active"
                render={({ field }) => (
                  <FormItem className="flex items-center gap-3 space-y-0">
                    <FormControl>
                      <Checkbox
                        checked={field.value}
                        onCheckedChange={field.onChange}
                      />
                    </FormControl>
                    <FormLabel className="font-normal">
                      Kích hoạt tài khoản ngay
                    </FormLabel>
                  </FormItem>
                )}
              />
            </div>

            <DialogFooter>
              <DialogClose asChild>
                <Button variant="outline" disabled={mutation.isPending}>
                  Hủy
                </Button>
              </DialogClose>
              <LoadingButton type="submit" loading={mutation.isPending}>
                Lưu
              </LoadingButton>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}

export default AddUser
