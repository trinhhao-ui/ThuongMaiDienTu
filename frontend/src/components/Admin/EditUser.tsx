import { zodResolver } from "@hookform/resolvers/zod"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Pencil } from "lucide-react"
import { useState } from "react"
import { useForm } from "react-hook-form"
import { z } from "zod"

import {
  type UserPublic,
  type UserRole,
  UsersService,
  type UserUpdate,
} from "@/client"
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
} from "@/components/ui/dialog"
import { DropdownMenuItem } from "@/components/ui/dropdown-menu"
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
      .min(8, { message: "Mật khẩu phải có ít nhất 8 ký tự" })
      .optional()
      .or(z.literal("")),
    confirm_password: z.string().optional(),
    is_active: z.boolean().optional(),
  })
  .refine((data) => !data.password || data.password === data.confirm_password, {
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

interface EditUserProps {
  user: UserPublic
  onSuccess: () => void
}

const EditUser = ({ user, onSuccess }: EditUserProps) => {
  const [isOpen, setIsOpen] = useState(false)
  const queryClient = useQueryClient()
  const { showSuccessToast, showErrorToast } = useCustomToast()

  const initialRole: UserRole = user.is_superuser
    ? "ADMIN"
    : (user.role ?? "CUSTOMER")

  const form = useForm<FormData>({
    resolver: zodResolver(formSchema),
    mode: "onBlur",
    criteriaMode: "all",
    defaultValues: {
      email: user.email,
      full_name: user.full_name ?? undefined,
      role: (["CUSTOMER", "STAFF", "STORE_MANAGER", "ADMIN"].includes(
        initialRole,
      )
        ? initialRole
        : "CUSTOMER") as FormData["role"],
      managed_store_id:
        ((user as unknown as { managed_store_id?: string | null })
          .managed_store_id ?? ""),
      is_active: user.is_active,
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
    mutationFn: (data: UserUpdate) =>
      UsersService.updateUser({ path: { user_id: user.id }, body: data }),
    onSuccess: () => {
      showSuccessToast("Đã cập nhật tài khoản thành công")
      setIsOpen(false)
      onSuccess()
    },
    onError: handleError.bind(showErrorToast),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["users"] })
    },
  })

  const onSubmit = (data: FormData) => {
    const { confirm_password: _, managed_store_id, ...rest } = data
    const submitData: UserUpdate = {
      email: rest.email,
      full_name: rest.full_name,
      role: rest.role as UserRole,
      is_superuser: rest.role === "ADMIN",
      is_active: rest.is_active,
      ...(needsBranch && managed_store_id
        ? { managed_store_id }
        : { managed_store_id: null }),
      ...(rest.password ? { password: rest.password } : {}),
    } as UserUpdate
    mutation.mutate(submitData)
  }

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DropdownMenuItem
        onSelect={(e) => e.preventDefault()}
        onClick={() => setIsOpen(true)}
      >
        <Pencil />
        Chỉnh sửa
      </DropdownMenuItem>
      <DialogContent className="sm:max-w-md">
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)}>
            <DialogHeader>
              <DialogTitle>Chỉnh sửa tài khoản</DialogTitle>
              <DialogDescription>
                Cập nhật thông tin và phân quyền tài khoản người dùng.
              </DialogDescription>
            </DialogHeader>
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
                    <FormLabel>Đặt lại mật khẩu (tùy chọn)</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="Để trống nếu không đổi"
                        type="password"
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
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Xác nhận mật khẩu mới</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="Nhập lại mật khẩu mới"
                        type="password"
                        {...field}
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
                      Đang hoạt động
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
                Lưu thay đổi
              </LoadingButton>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}

export default EditUser
