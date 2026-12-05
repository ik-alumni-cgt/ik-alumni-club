import type { ReactNode } from "react"
import { Card, CardContent } from "@/components/ui/card"
import { cn } from "@/lib/utils"

export function TableCard({
  title,
  action,
  className,
  contentClassName,
  children,
}: {
  title?: ReactNode
  action?: ReactNode
  className?: string
  contentClassName?: string
  children: ReactNode
}) {
  return (
    <div className="space-y-3">
      {(title || action) && (
        <div className="flex items-center justify-between gap-4">
          {title ? <h2 className="text-base font-semibold">{title}</h2> : <span />}
          {action}
        </div>
      )}
      <Card className={className}>
        <CardContent className={cn("px-6", contentClassName)}>{children}</CardContent>
      </Card>
    </div>
  )
}
