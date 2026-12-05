"use client"

import { useEffect, useState } from "react"

/**
 * 確保の残り時間(m:ss)。毎秒の再描画を、この小さな部品の中だけに閉じ込める(座席表の全体を再描画しない)。
 * 1 分未満は赤にする。読み上げは、毎秒ではなく、残り 1 分と残り 10 秒の 2 回だけ(role=status の別の文)。
 */
export function HoldTimer({ iso, className = "", withLabel = false }: { iso: string; className?: string; withLabel?: boolean }) {
  const [left, setLeft] = useState<number | null>(null)
  useEffect(() => {
    const tick = () => setLeft(Math.max(0, Math.floor((new Date(iso).getTime() - Date.now()) / 1000)))
    tick()
    const t = setInterval(tick, 1000)
    return () => clearInterval(t)
  }, [iso])
  if (left === null) return null
  const urgent = left < 60
  const announce = left <= 10 ? "確保の残り時間は、あと 10 秒以内です" : left <= 60 && left > 50 ? "確保の残り時間は、あと 1 分です" : ""
  return (
    <span className={`${urgent ? "font-bold text-red-700" : ""} ${className}`} data-testid="hold-timer" data-urgent={urgent ? "1" : "0"}>
      {withLabel && <span className="mr-1 font-normal">残り</span>}
      <span className="tabular-nums">{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</span>
      <span role="status" className="sr-only">{announce}</span>
    </span>
  )
}
