"use client"

import { useEffect, useState } from "react"
import { CircleCheck, X } from "lucide-react"

/**
 * 操作の結果の表示(?msg=)。画面の下のトースト(8 秒。閉じるボタンつき。読み上げあり)。
 * 一覧の位置は、画面を作り直しても、先頭へ戻らない(呼び出し側で、操作した行を強調する)。
 */
export function Flash({ msg }: { msg?: string }) {
  const [open, setOpen] = useState(!!msg)
  useEffect(() => {
    setOpen(!!msg)
    if (!msg) return
    const t = setTimeout(() => setOpen(false), 8000)
    return () => clearTimeout(t)
  }, [msg])
  if (!msg || !open) return null
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex justify-center px-4" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
      <p role="status" aria-live="polite" className="pointer-events-auto flex max-w-xl items-start gap-3 rounded-xl border-2 border-foreground bg-muted p-4 text-base font-semibold leading-relaxed text-foreground shadow-lg" data-testid="flash">
        <CircleCheck className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
        <span className="flex-1">{msg}</span>
        <button type="button" aria-label="メッセージを閉じる" className="-m-2 grid size-11 shrink-0 place-items-center rounded-md" onClick={() => setOpen(false)}><X className="size-5" aria-hidden="true" /></button>
      </p>
    </div>
  )
}
