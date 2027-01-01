import { AlertTriangle } from "lucide-react"

import DeleteConfirmation from "./DeleteConfirmation"

const DeleteAccount = () => {
  return (
    <div className="rounded-2xl border border-red-200 bg-red-50/50 p-5">
      <div className="flex items-start gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-600">
          <AlertTriangle className="size-5" />
        </div>
        <div className="flex-1 space-y-1">
          <h3 className="text-base font-bold text-red-700">
            Vùng nguy hiểm — Xóa tài khoản vĩnh viễn
          </h3>
          <p className="text-xs leading-relaxed text-red-900/80">
            Khi xóa tài khoản, toàn bộ thông tin cá nhân, sổ địa chỉ và phiên
            đăng nhập của bạn sẽ bị vô hiệu hóa vĩnh viễn. Hành động này không
            thể hoàn tác.
          </p>
          <div className="pt-1">
            <DeleteConfirmation />
          </div>
        </div>
      </div>
    </div>
  )
}

export default DeleteAccount
