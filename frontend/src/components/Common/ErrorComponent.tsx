import { Link } from "@tanstack/react-router"
import { Button } from "@/components/ui/button"

const ErrorComponent = () => {
  return (
    <div
      className="flex min-h-screen flex-col items-center justify-center p-4"
      data-testid="error-component"
    >
      <div className="z-10 flex items-center">
        <div className="flex flex-col items-center justify-center p-4">
          <span className="mb-4 text-6xl font-bold leading-none text-orange-600 md:text-8xl">
            Lỗi
          </span>
          <span className="mb-2 text-2xl font-bold">Đã có sự cố xảy ra</span>
        </div>
      </div>

      <p className="z-10 mb-4 text-center text-base text-muted-foreground">
        Hệ thống gặp lỗi ngoài mong muốn. Vui lòng thử tải lại hoặc quay về
        trang chủ.
      </p>
      <Link to="/">
        <Button>Về trang chủ</Button>
      </Link>
    </div>
  )
}

export default ErrorComponent
