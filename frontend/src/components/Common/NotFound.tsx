import { Link } from "@tanstack/react-router"
import { Button } from "@/components/ui/button"

const NotFound = () => {
  return (
    <div
      className="flex min-h-screen flex-col items-center justify-center p-4"
      data-testid="not-found"
    >
      <div className="z-10 flex items-center">
        <div className="flex flex-col items-center justify-center p-4">
          <span className="mb-4 text-6xl font-bold leading-none text-orange-600 md:text-8xl">
            404
          </span>
          <span className="mb-2 text-2xl font-bold">Không tìm thấy trang</span>
        </div>
      </div>

      <p className="z-10 mb-4 text-center text-base text-muted-foreground">
        Đường dẫn bạn truy cập không tồn tại hoặc đã được di chuyển.
      </p>
      <div className="z-10">
        <Link to="/">
          <Button className="mt-4">Quay về trang chủ</Button>
        </Link>
      </div>
    </div>
  )
}

export default NotFound
