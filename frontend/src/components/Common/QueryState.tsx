import { AlertCircle, RefreshCw } from "lucide-react"
import type { ReactNode } from "react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"

interface QueryErrorStateProps {
  title?: string
  message?: string
  onRetry?: () => void
}

export function QueryErrorState({
  title = "Không thể tải dữ liệu",
  message = "Đã có sự cố khi kết nối máy chủ. Vui lòng thử lại.",
  onRetry,
}: QueryErrorStateProps) {
  return (
    <Alert variant="destructive">
      <AlertCircle className="size-4" />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
        <span>{message}</span>
        {onRetry && (
          <Button
            size="sm"
            variant="outline"
            className="gap-1.5"
            onClick={onRetry}
          >
            <RefreshCw className="size-3.5" />
            Thử lại
          </Button>
        )}
      </AlertDescription>
    </Alert>
  )
}

export function CardGridSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: count }).map((_, idx) => (
        <Card key={idx} className="overflow-hidden pt-0">
          <Skeleton className="h-36 w-full rounded-none" />
          <CardContent className="space-y-2 pt-4">
            <Skeleton className="h-5 w-3/4" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-1/2" />
          </CardContent>
        </Card>
      ))}
    </div>
  )
}

export function QueryEmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode
  title: string
  description?: string
  action?: ReactNode
}) {
  return (
    <Card>
      <CardContent className="flex flex-col items-center justify-center gap-2 py-12 text-center text-muted-foreground">
        {icon}
        <p className="font-medium text-foreground">{title}</p>
        {description && <p className="max-w-md text-xs">{description}</p>}
        {action && <div className="mt-2">{action}</div>}
      </CardContent>
    </Card>
  )
}
