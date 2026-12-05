"use client"

import { useFormStatus } from "react-dom"
import { Button } from "@/components/ui/button"

/**
 * フォームの送信ボタン。送信中は、ボタンを無効にして、文言を変える(サーバーの処理に数秒かかっても、押せていることが分かる。二重送信も防ぐ)。
 * 画面の読み込みが終わる前に押しても、フォームの標準の送信として動く。
 */
export function SubmitButton({ children, pendingLabel, className, size }: { children: React.ReactNode; pendingLabel: string; className?: string; size?: React.ComponentProps<typeof Button>["size"] }) {
  const { pending } = useFormStatus()
  return (
    <Button type="submit" size={size} className={className} disabled={pending} aria-busy={pending}>
      {pending ? pendingLabel : children}
    </Button>
  )
}
