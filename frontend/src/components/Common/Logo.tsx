import { Link } from "@tanstack/react-router"
import { Pizza } from "lucide-react"

import { cn } from "@/lib/utils"

interface LogoProps {
  variant?: "full" | "icon" | "responsive"
  className?: string
  asLink?: boolean
}

export function Logo({
  variant = "full",
  className,
  asLink = true,
}: LogoProps) {
  const content = (
    <div
      className={cn(
        "flex items-center gap-2 font-bold tracking-tight",
        className,
      )}
    >
      <span className="flex size-8 items-center justify-center rounded-lg bg-orange-600 text-white shadow-sm">
        <Pizza className="size-5" />
      </span>
      {variant !== "icon" && (
        <span
          className={cn(
            "text-lg text-foreground",
            variant === "responsive" && "group-data-[collapsible=icon]:hidden",
          )}
        >
          Uno<span className="text-orange-600">pizza</span>
        </span>
      )}
    </div>
  )

  if (!asLink) {
    return content
  }

  return <Link to="/">{content}</Link>
}
