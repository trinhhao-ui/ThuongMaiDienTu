import type { ColumnDef } from "@tanstack/react-table"

import type { UserPublic } from "@/client"
import type { DataTableFeatures } from "@/components/Common/DataTable"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import { UserActionsMenu } from "./UserActionsMenu"

export type UserTableData = UserPublic & {
  isCurrentUser: boolean
}

function getRoleBadge(user: UserTableData) {
  const effectiveRole = user.is_superuser ? "ADMIN" : user.role
  if (effectiveRole === "ADMIN") {
    return <Badge variant="default">Quản trị viên</Badge>
  }
  if (effectiveRole === "STORE_MANAGER") {
    return (
      <Badge
        variant="outline"
        className="border-amber-400 text-amber-700 dark:text-amber-300"
      >
        Quản lý chi nhánh
      </Badge>
    )
  }
  if (effectiveRole === "STAFF") {
    return (
      <Badge
        variant="outline"
        className="border-blue-400 text-blue-700 dark:text-blue-300"
      >
        Nhân viên
      </Badge>
    )
  }
  return <Badge variant="secondary">Khách hàng</Badge>
}

export const columns: ColumnDef<DataTableFeatures, UserTableData>[] = [
  {
    accessorKey: "full_name",
    header: "Họ tên",
    cell: ({ row }) => {
      const fullName = row.original.full_name
      return (
        <div className="flex items-center gap-2">
          <span
            className={cn("font-medium", !fullName && "text-muted-foreground")}
          >
            {fullName || "Chưa cập nhật"}
          </span>
          {row.original.isCurrentUser && (
            <Badge variant="outline" className="text-xs">
              Bạn
            </Badge>
          )}
        </div>
      )
    },
  },
  {
    accessorKey: "email",
    header: "Email",
    cell: ({ row }) => (
      <span className="text-muted-foreground">{row.original.email}</span>
    ),
  },
  {
    accessorKey: "role",
    header: "Vai trò",
    cell: ({ row }) => getRoleBadge(row.original),
  },
  {
    accessorKey: "is_active",
    header: "Trạng thái",
    cell: ({ row }) => (
      <div className="flex items-center gap-2">
        <span
          className={cn(
            "size-2 rounded-full",
            row.original.is_active ? "bg-green-500" : "bg-gray-400",
          )}
        />
        <span className={row.original.is_active ? "" : "text-muted-foreground"}>
          {row.original.is_active ? "Hoạt động" : "Đã khóa"}
        </span>
      </div>
    ),
  },
  {
    id: "actions",
    header: () => <span className="sr-only">Thao tác</span>,
    cell: ({ row }) => (
      <div className="flex justify-end">
        <UserActionsMenu user={row.original} />
      </div>
    ),
  },
]
