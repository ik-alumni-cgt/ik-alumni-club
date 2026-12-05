"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { queueStatusAction, rejoinAction } from "@/app/[locale]/(standalone)/ticket/actions"

type State = { state: "none" } | { state: "waiting"; position: number; ahead: number } | { state: "admitted" }

/** 待合室。数秒おきに順番を確認し、順番が来たら自動で次の画面へ進む。画面を閉じると、一定時間後に枠から外れる */
export function WaitingRoom({ title }: { title: string }) {
  const router = useRouter()
  const [status, setStatus] = useState<State | null>(null)

  useEffect(() => {
    let stop = false
    let timer: ReturnType<typeof setTimeout> | undefined
    // 確認の間隔は、後ろに並んでいる人ほど長くする(5,000 人規模の同時アクセスでも、DB への問い合わせの回数を抑える。順番が近づくと短くなる)
    const delayFor = (s: State) => (s.state === "waiting" ? (s.ahead > 2000 ? 10000 : s.ahead > 500 ? 6000 : 3000) : 3000)
    async function tick() {
      let next = 3000
      try {
        const s = await queueStatusAction()
        if (stop) return
        setStatus(s)
        next = delayFor(s)
        if (s.state === "admitted") return void router.replace("/ticket/select")
      } catch {
        // 通信の失敗は、次の確認で取り戻す
      }
      if (!stop) timer = setTimeout(tick, next)
    }
    void tick()
    return () => {
      stop = true
      if (timer) clearTimeout(timer)
    }
  }, [router])

  return (
    <div className="mx-auto max-w-md space-y-4 text-center">
      <h1 className="text-xl font-bold">{title}</h1>
      <div className="rounded-lg border bg-white p-6" role="status" aria-live="polite">
        {status?.state === "waiting" && (
          <>
            <p className="text-base text-foreground">ただいま混み合っています。順番にご案内します。</p>
            <p className="my-3 text-4xl font-bold" data-testid="queue-position">{status.position}<span className="text-lg font-normal"> 番目</span></p>
            <p className="text-base text-foreground">あなたの前に {status.ahead} 人</p>
            <p className="mt-3 rounded-lg border border-amber-600 bg-amber-50 p-3 text-base font-semibold text-amber-950">この画面を閉じないでください。順番が来ると、自動で次の画面へ進みます。</p>
          </>
        )}
        {status?.state === "admitted" && <p className="font-semibold text-emerald-700">順番になりました。移動しています...</p>}
        {status?.state === "none" && (
          <>
            <p className="text-base text-foreground">待合室の有効期限が切れました。もう一度入室してください。</p>
            <form action={rejoinAction} className="mt-3">
              <button type="submit" className="h-12 w-full rounded-lg bg-foreground px-4 text-base font-bold text-white">待合室に入り直す</button>
            </form>
          </>
        )}
        {status === null && <p className="text-base text-muted-foreground">確認しています...</p>}
      </div>
    </div>
  )
}
