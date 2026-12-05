"use client"

import { useActionState, useEffect, useRef, useState } from "react"
import { Check, Loader2, TriangleAlert, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { gateAction, gateCheckInAction, type GateState } from "@/app/[locale]/(standalone)/ticket/actions"
import { ticketAuthClient } from "@/lib/ticket/auth-client"
import { fmtTime } from "@/lib/ticket/labels"
import { QrScanner } from "./QrScanner"

const idle: GateState = { kind: "idle" }

const LEVEL = {
  ok: { bg: "bg-emerald-800", title: "入場 OK", icon: Check, vibrate: [100] },
  warn: { bg: "bg-amber-300 text-amber-950", title: "注意", icon: TriangleAlert, vibrate: [120, 80, 120] },
  ng: { bg: "bg-red-800", title: "入場できません", icon: X, vibrate: [400] },
} as const

/**
 * 入場受付。QR をカメラで読み取る、読み取った URL を貼り付ける、または予約番号を入力して、入場を記録する。
 * 結果は、画面の下半分に、色(緑、黄、赤)、大きな文字、アイコンで出す。次の人へ進むまで、結果は残り、新しい操作を始めると、前の結果は消える。
 * 振動は、対応する端末(Android など)だけの、付加の機能(なくても困らない)。
 */
export function GateClient({ performances, userName }: { performances: { id: string; title: string; eventName: string; startsAt: string | null }[]; userName: string }) {
  const [state, action, pending] = useActionState(gateAction, idle)
  const [state2, action2, pending2] = useActionState(gateCheckInAction, idle)
  // 最後に実行した操作の結果だけを表示する(どちらのフォームを最後に送ったかを覚える。古い結果が残らないように)
  const [last, setLast] = useState<"search" | "checkin">("search")
  const [dismissed, setDismissed] = useState(0)
  const current = last === "checkin" ? state2 : state
  const formRef = useRef<HTMLFormElement>(null)
  const [value, setValue] = useState("")
  const [perfId, setPerfId] = useState(performances[0]?.id ?? "")
  const [scanKey, setScanKey] = useState(0)
  const busy = pending || pending2
  const result = current.kind === "result" && current.nonce !== dismissed ? current : null

  useEffect(() => {
    if (!result) return
    try {
      navigator.vibrate?.([...LEVEL[result.level].vibrate])
    } catch {}
  }, [result])

  function onDetect(text: string) {
    // 読み取った内容を入力欄に入れて、そのまま受付する
    setValue(text)
    setTimeout(() => formRef.current?.requestSubmit(), 0)
  }

  function next() {
    if (current.kind === "result") setDismissed(current.nonce)
    else if (current.kind === "choose") setDismissed(-1)
    setValue("")
    setScanKey((k) => k + 1)
  }
  const perf = performances.find((p) => p.id === perfId)
  const showChoose = current.kind === "choose" && dismissed !== -1
  const L = result ? LEVEL[result.level] : null

  return (
    <div className="mx-auto max-w-md space-y-3 pb-28">
      <div className="sticky top-0 z-10 -mx-4 space-y-2 border-b bg-white px-4 py-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-base font-bold" data-testid="gate-perf">受付中: {perf?.title}</p>
          <details className="relative">
            <summary className="flex min-h-11 cursor-pointer list-none items-center px-2 text-sm text-foreground">メニュー</summary>
            <div className="absolute right-0 z-20 w-56 rounded-lg border bg-white p-2 shadow">
              <p className="px-2 py-1 text-sm text-muted-foreground">{userName} でログイン中</p>
              <button type="button" className="min-h-11 w-full rounded px-2 text-left text-base underline" onClick={async () => { await ticketAuthClient.signOut(); window.location.assign("/ticket/gate/login") }}>ログアウト</button>
            </div>
          </details>
        </div>
        {performances.length > 1 && (
          performances.length <= 5 ? (
            <div role="radiogroup" aria-label="受付する公演" className="flex gap-2 overflow-x-auto">
              {performances.map((p) => (
                <button key={p.id} type="button" role="radio" aria-checked={p.id === perfId} onClick={() => setPerfId(p.id)} className={`min-h-11 shrink-0 rounded-lg border-2 px-3 text-base font-bold ${p.id === perfId ? "border-foreground bg-foreground text-white" : "border-border"}`}>
                  {p.title}{p.startsAt ? ` ${fmtTime(p.startsAt)}` : ""}
                </button>
              ))}
            </div>
          ) : (
            <select aria-label="受付する公演" value={perfId} onChange={(e) => setPerfId(e.target.value)} className="h-12 w-full rounded-lg border-2 border-border bg-white px-2 text-base">
              {performances.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
            </select>
          )
        )}
      </div>

      <QrScanner key={scanKey} onDetect={onDetect} />

      <form ref={formRef} action={action} onSubmit={() => { setLast("search"); setDismissed(0) }} className="space-y-3 rounded-xl border bg-white p-4">
        <input type="hidden" name="performanceId" value={perfId} />
        <details>
          <summary className="flex min-h-11 cursor-pointer items-center text-base font-bold">予約番号で探す(QR が読めないとき)</summary>
          <div className="space-y-2 pt-2">
            <label className="block text-base font-bold" htmlFor="input">予約番号(数字 8 桁)、または QR の内容(URL)</label>
            <Input id="input" name="input" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} className="h-12 font-mono text-base tracking-widest" value={value} onChange={(e) => { const v = e.target.value; setValue(v); if (/^[A-Za-z0-9]{8}$/.test(v.trim())) setTimeout(() => formRef.current?.requestSubmit(), 0) }} placeholder="例: 12345678" />
            <Button type="submit" size="touch" className="w-full" disabled={busy}>{busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}入場を記録する</Button>
          </div>
        </details>
      </form>

      {busy && <p className="flex items-center justify-center gap-2 py-6 text-lg font-bold" role="status"><Loader2 className="animate-spin" aria-hidden="true" />確認しています...</p>}

      {!busy && result && L && (
        <div className={`rounded-2xl p-5 text-center text-white ${L.bg}`} role="status" aria-live="assertive" data-testid="gate-result" data-level={result.level}>
          <L.icon className="mx-auto size-16" strokeWidth={3} aria-hidden="true" />
          <p className="mt-2 text-3xl font-bold">{result.level === "ok" ? L.title : result.level === "warn" ? result.message : L.title}</p>
          {result.level === "ng" && <p className="mt-2 text-xl font-bold">{result.message}</p>}
          {result.level === "warn" && result.checkedInAt && <p className="mt-1 text-2xl font-bold">入場した時刻: {fmtTime(result.checkedInAt)}</p>}
          {result.seat && <p className="mt-3 text-3xl font-bold">{result.seat}</p>}
          {result.phase && <p className="mt-1 text-xl">{result.phase}</p>}
          <p className="sr-only">{result.message}</p>
        </div>
      )}

      {!busy && showChoose && current.kind === "choose" && (
        <ul className="space-y-3">
          {current.tickets.map((t) => (
            <li key={t.token} className="space-y-2 rounded-xl border-2 bg-white p-3">
              <p className="text-xl font-bold">{t.label}</p>
              <p className="text-sm text-foreground">ご利用区分: {t.phaseName}</p>
              <p className={`inline-block rounded-full px-3 py-0.5 text-base font-bold ${t.checkedIn ? "bg-amber-200 text-amber-950" : t.status === "cancelled" ? "bg-red-100 text-red-900" : t.status === "unissued" ? "bg-amber-100 text-amber-950" : "bg-emerald-100 text-emerald-950"}`}>
                {t.status === "cancelled" ? "取り消し済み" : t.checkedIn ? `入場済み${t.checkedInAt ? ` ${fmtTime(t.checkedInAt)}` : ""}` : t.status === "unissued" ? "未発行(入金の確認前)" : "有効"}
              </p>
              <form action={action2} onSubmit={() => { setLast("checkin"); setDismissed(0) }}>
                <input type="hidden" name="performanceId" value={current.performanceId} />
                <input type="hidden" name="token" value={t.token} />
                <Button type="submit" size="touch" className="w-full" disabled={busy || t.status !== "valid" || t.checkedIn}>この座席を、入場にする</Button>
              </form>
            </li>
          ))}
        </ul>
      )}

      <div className="fixed inset-x-0 bottom-0 z-20 border-t bg-white p-3" style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}>
        <div className="mx-auto max-w-md">
          <Button type="button" className="h-16 w-full text-xl font-bold" onClick={next}>次の人</Button>
        </div>
      </div>
    </div>
  )
}
