"use client"

import { useTransition } from "react"
import { useRouter } from "next/navigation"
import { RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"

/** いまの数を、サーバーで集計し直す(画面全体は読み込み直さない) */
export function ReloadButton() {
  const router = useRouter()
  const [pending, start] = useTransition()
  return (
    <Button type="button" variant="outline" size="touch-sm" className="shrink-0 border-2 border-foreground bg-white" disabled={pending} onClick={() => start(() => router.refresh())}>
      <RefreshCw aria-hidden="true" className={pending ? "animate-spin" : undefined} />
      <span aria-live="polite">{pending ? "読み込み中" : "再読み込み"}</span>
    </Button>
  )
}
