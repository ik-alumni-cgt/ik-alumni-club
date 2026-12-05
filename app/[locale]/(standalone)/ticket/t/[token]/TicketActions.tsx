"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"

/**
 * チケットの共有(リンクのコピー、端末の共有機能)と印刷。
 * 表示中は、画面が消えないよう、対応する端末では、画面の消灯を防ぐ(Screen Wake Lock。非対応でも、困らない)。
 */
export function TicketActions({ url, title, keepAwake }: { url: string; title: string; keepAwake: boolean }) {
  const [copied, setCopied] = useState(false)
  const [canShare, setCanShare] = useState(false)
  useEffect(() => {
    setCanShare("share" in navigator)
    if (!keepAwake || !("wakeLock" in navigator)) return
    let lock: WakeLockSentinel | null = null
    const get = () => navigator.wakeLock.request("screen").then((l) => (lock = l)).catch(() => {})
    void get()
    const onVis = () => document.visibilityState === "visible" && void get()
    document.addEventListener("visibilitychange", onVis)
    return () => {
      document.removeEventListener("visibilitychange", onVis)
      void lock?.release().catch(() => {})
    }
  }, [keepAwake])
  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      window.prompt("このリンクをコピーしてください", url)
    }
  }
  return (
    <div className="space-y-2 print:hidden">
      {canShare ? (
        <Button size="touch" className="w-full" onClick={() => navigator.share({ title, url }).catch(() => {})}>同行の方に、共有する</Button>
      ) : (
        <Button size="touch" className="w-full" onClick={copy}>{copied ? "コピーしました" : "リンクをコピー"}</Button>
      )}
      <div className="flex gap-2">
        {canShare && <Button variant="outline" size="touch-sm" className="flex-1 border-2 border-foreground" onClick={copy}>{copied ? "コピーしました" : "リンクをコピー"}</Button>}
        <Button variant="outline" size="touch-sm" className="hidden flex-1 border-2 border-foreground md:inline-flex" onClick={() => window.print()}>印刷する</Button>
      </div>
      <details className="rounded-xl border bg-white p-3">
        <summary className="flex min-h-11 cursor-pointer items-center text-base font-bold">電波が弱い会場に備える</summary>
        <div className="space-y-2 pt-1 text-base leading-relaxed">
          <p>当日の前に、この画面を、1 度開いておくと安心です。</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>iPhone: 共有ボタンから「ホーム画面に追加」</li>
            <li>Android: ブラウザのメニューから「ホーム画面に追加」</li>
            <li>どちらも: QR コードの画面のスクリーンショットを撮っておく</li>
          </ul>
        </div>
      </details>
    </div>
  )
}
