"use client"

import { useState } from "react"
import { Check, Copy } from "lucide-react"
import { Button } from "@/components/ui/button"

/** 値をコピーするボタン(高さ 44px)。押すと「コピーしました」に変わる(読み上げも行う)。コピーできない環境では、選択用の入力を出す */
export function CopyButton({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setDone(true)
      setTimeout(() => setDone(false), 2500)
    } catch {
      window.prompt(`${label}を、コピーしてください`, value)
    }
  }
  return (
    <Button type="button" variant="outline" size="touch-sm" className="shrink-0 border-2 border-foreground bg-white" onClick={copy} aria-label={`${label}をコピー`}>
      {done ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      <span aria-live="polite">{done ? "コピーしました" : "コピー"}</span>
    </Button>
  )
}
