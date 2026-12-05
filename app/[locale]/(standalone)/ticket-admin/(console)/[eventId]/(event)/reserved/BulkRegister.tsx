"use client"

import { useMemo, useState, useTransition } from "react"
import { Button } from "@/components/ui/button"
import { reviewBulkAction, runBulkAction, type BulkActionResult } from "@/app/[locale]/(standalone)/ticket-admin/(console)/actions"

type Perf = { id: string; title: string; when: string; adminCount: number }
type Label = { id: string; name: string }
type Ok = Extract<BulkActionResult, { ok: true }>

const SHOW = 30
const field = "w-full rounded-md border border-input bg-white px-3 text-base shadow-xs"

/** 確保席の一括登録。席の一覧(区画、列、番号)を貼り付けて、「確認する」で結果を見て、「この内容で登録する」で実行する(2 段階) */
export function BulkRegister({ eventId, performances, labels }: { eventId: string; performances: Perf[]; labels: Label[] }) {
  const [picked, setPicked] = useState<string[]>([])
  const [mode, setMode] = useState<"hold" | "block">("hold")
  const [labelId, setLabelId] = useState("")
  const [text, setText] = useState("")
  const [note, setNote] = useState("")
  const [reviewed, setReviewed] = useState<{ key: string; data: Ok } | null>(null)
  const [done, setDone] = useState<Ok | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const allPicked = performances.length > 0 && picked.length === performances.length
  const input = useMemo(() => ({ eventId, performanceIds: picked, text, mode, labelId: mode === "hold" ? labelId : "", note: mode === "hold" ? note : "" }), [eventId, picked, text, mode, labelId, note])
  const key = JSON.stringify(input)
  const fresh = reviewed?.key === key
  const lineCount = text.split(/\r?\n/).filter((l) => l.trim()).length

  function review() {
    setError(null)
    setDone(null)
    start(async () => {
      const res = await reviewBulkAction(input)
      if (!res.ok) return setError(res.message)
      setReviewed({ key, data: res })
    })
  }
  function run() {
    setError(null)
    start(async () => {
      const res = await runBulkAction(input)
      if (!res.ok) return setError(res.message)
      setDone(res)
      setReviewed(null)
    })
  }

  const r = reviewed?.data.review
  const totalTargets = r ? r.performances.reduce((n, p) => n + p.targets, 0) : 0

  return (
    <div className="space-y-6">
      <fieldset className="space-y-2">
        <legend className="mb-1 text-base font-semibold">1. 公演を選ぶ(複数、まとめて選べます)</legend>
        {performances.length === 0 ? <p className="text-base text-muted-foreground">公演がありません。先に、公演を追加してください。</p> : (
          <>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border bg-muted px-3 text-base font-medium">
              <input type="checkbox" className="size-6 shrink-0 accent-foreground" checked={allPicked} onChange={(e) => setPicked(e.target.checked ? performances.map((p) => p.id) : [])} />
              すべての公演(全 {performances.length} 公演)
            </label>
            <ul className="space-y-1">
              {performances.map((p) => (
                <li key={p.id}>
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border px-3 text-base">
                    <input type="checkbox" className="size-6 shrink-0 accent-foreground" checked={picked.includes(p.id)} onChange={(e) => setPicked((cur) => (e.target.checked ? [...cur, p.id] : cur.filter((x) => x !== p.id)))} />
                    <span className="min-w-0 flex-1 break-words">{p.title}<span className="block text-sm text-muted-foreground">{p.when}(確保席 {p.adminCount} 席)</span></span>
                  </label>
                </li>
              ))}
            </ul>
          </>
        )}
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="mb-1 text-base font-semibold">2. 種別とラベル</legend>
        <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-md border px-3 py-2 text-base">
          <input type="radio" name="mode" className="mt-1 size-5 shrink-0 accent-foreground" checked={mode === "hold"} onChange={() => setMode("hold")} />
          <span>確保席として発券する<span className="block text-sm text-muted-foreground">QR つきのチケットを作ります(入金は不要。メールは送りません)</span></span>
        </label>
        <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-md border px-3 py-2 text-base">
          <input type="radio" name="mode" className="mt-1 size-5 shrink-0 accent-foreground" checked={mode === "block"} onChange={() => setMode("block")} />
          <span>予約不可席にする<span className="block text-sm text-muted-foreground">販売しない席にします(チケットは作りません。ラベルは付きません)</span></span>
        </label>
        {mode === "hold" && (
          <div className="space-y-1 pt-1">
            <label htmlFor="bulk-label" className="text-base font-medium">ラベル(必須)</label>
            <select id="bulk-label" value={labelId} onChange={(e) => setLabelId(e.target.value)} className={`${field} h-12`}>
              <option value="">選んでください</option>
              {labels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
            <label htmlFor="bulk-note" className="block pt-2 text-base font-medium">共通のメモ(任意。事務局用。200 字まで)</label>
            <input id="bulk-note" type="text" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="例: 受け取り: 市役所 教育委員会" autoComplete="off" className={`${field} h-12`} />
            <p className="text-sm text-muted-foreground">この登録の全席に付けるメモです。一覧の行にメモを書いた席は、行のメモが優先されます。</p>
          </div>
        )}
      </fieldset>

      <div className="space-y-2">
        <label htmlFor="bulk-text" className="text-base font-semibold">3. 席の一覧を貼り付ける</label>
        <p className="text-sm text-muted-foreground">1 行に 1 席。区画、列、番号の順です。区切りは、タブ、カンマ、スペースのどれでもかまいません(表計算ソフトから、そのまま貼り付けられます)。見出しの行は、あってもなくても大丈夫です。区画は、1・2階、3階、4階です。</p>
        <p className="text-sm text-muted-foreground">
          4 つ目以降は、メモ(任意。事務局用)として、まとめて 1 つのメモになります(200 字まで)。例: 「1・2階 10 5 受け取り: 市役所 教育委員会」「3階 2 12 高齢、通路側」。メモにカンマを含めたいときは、区切りをタブにしてください(表計算ソフトから貼り付けると、タブになります)。メモは、確保席の一覧(管理画面)にだけ表示され、紙のチケット、お客様の画面、メールには出ません。個人名と電話番号は入れず、配布先の呼び名までにしてください。予約不可席には、メモは付きません。
        </p>
        <textarea id="bulk-text" value={text} onChange={(e) => setText(e.target.value)} rows={8} spellCheck={false} placeholder={"区画 列 番号 メモ\n1・2階 10 5 受け取り: 市役所 教育委員会\n1・2階 10 6\n3階 2 12 高齢、通路側"} className={`${field} py-2 font-mono`} />
        <p className="text-sm text-muted-foreground">{lineCount} 行</p>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <Button type="button" size="touch" variant={fresh ? "outline" : "default"} disabled={pending || picked.length === 0 || lineCount === 0 || (mode === "hold" && !labelId)} onClick={review}>{pending && !fresh ? "確認しています..." : "確認する"}</Button>
        <Button type="button" size="touch" disabled={pending || !fresh || totalTargets === 0} onClick={run} data-testid="bulk-run">{pending && fresh ? "登録しています..." : "この内容で登録する"}</Button>
      </div>
      <p className="text-sm text-muted-foreground">「確認する」では、何も登録しません。結果を確かめてから、「この内容で登録する」を押してください。内容を変えたときは、もう一度、確認が必要です。同じ内容でもう一度登録しても、二重には発券されません。</p>

      {error && <p role="alert" className="rounded-md border-2 border-red-700 bg-red-50 p-3 text-base font-semibold text-red-950">{error}</p>}

      {r && fresh && (
        <section className="space-y-3 rounded-lg border-2 border-foreground p-3" aria-label="確認の結果" data-testid="bulk-review">
          <h3 className="text-lg font-bold">確認の結果(まだ、登録していません)</h3>
          <Summary read={r.readRows} dup={r.duplicates} rejected={r.rejected.length} noted={mode === "hold" ? r.notedRows : 0} />
          <Rejected rows={r.rejected} />
          <ul className="space-y-2">
            {r.performances.map((p) => (
              <li key={p.id} className="rounded-md border p-3">
                <p className="break-words text-base font-semibold">{p.title}</p>
                <p className="text-base">登録できる席: <b>{p.targets} 席</b> / スキップ: {p.skipped.length} 席</p>
                <Skipped rows={p.skipped} />
              </li>
            ))}
          </ul>
          <p className="text-base font-semibold">{totalTargets > 0 ? `合計 ${totalTargets} 席を登録できます。よろしければ、「この内容で登録する」を押してください。` : "登録できる席がありません。一覧を確かめてください。"}</p>
        </section>
      )}

      {done?.results && (
        <section className="space-y-3 rounded-lg border-2 border-emerald-700 bg-emerald-50 p-3" role="status" aria-label="登録の結果" data-testid="bulk-result">
          <h3 className="text-lg font-bold text-emerald-950">登録しました</h3>
          <ul className="space-y-2">
            {done.results.map((p) => {
              const detail = done.review.performances.find((x) => x.id === p.performanceId)
              return (
                <li key={p.performanceId} className="rounded-md border border-emerald-700 bg-white p-3">
                  <p className="break-words text-base font-semibold">{p.title}</p>
                  <p className="text-base">登録した席: <b>{p.done} 席</b> / スキップ: {p.skipped} 席</p>
                  {detail && <Skipped rows={detail.skipped} />}
                </li>
              )
            })}
          </ul>
          <Rejected rows={done.review.rejected} />
          <p className="text-base">紙のチケットは、各公演の「座席」のタブの「確保席」の一覧から、PDF で表示、ダウンロードできます。</p>
        </section>
      )}
    </div>
  )
}

function Summary({ read, dup, rejected, noted }: { read: number; dup: number; rejected: number; noted: number }) {
  return (
    <p className="text-base">
      席として読めた行: <b>{read} 席</b>{dup > 0 && `(重複していた ${dup} 行は、除きました)`} / 読めなかった行: <b className={rejected > 0 ? "text-red-800" : ""}>{rejected} 行</b>{noted > 0 && ` / 行にメモがある席: ${noted} 席`}
    </p>
  )
}

function Rejected({ rows }: { rows: { line: number; cells: string[]; reason: string }[] }) {
  if (rows.length === 0) return null
  return (
    <div className="rounded-md border-2 border-amber-700 bg-amber-50 p-3">
      <p className="text-base font-semibold text-amber-950">登録できない行(直して、もう一度、確認してください)</p>
      <ul className="mt-1 space-y-1 text-base">
        {rows.slice(0, SHOW).map((x) => (
          <li key={x.line} className="break-words">{x.line} 行目({x.cells.join("、") || "空"}): {x.reason}</li>
        ))}
      </ul>
      {rows.length > SHOW && <p className="text-sm text-muted-foreground">ほか {rows.length - SHOW} 行</p>}
    </div>
  )
}

function Skipped({ rows }: { rows: { line: number; text: string; reason: string }[] }) {
  if (rows.length === 0) return null
  return (
    <details className="mt-1">
      <summary className="flex min-h-11 cursor-pointer items-center text-base underline">スキップした席を見る({rows.length} 席)</summary>
      <ul className="space-y-1 text-base">
        {rows.slice(0, SHOW).map((x) => (
          <li key={x.line} className="break-words">{x.line} 行目 {x.text}: {x.reason}</li>
        ))}
      </ul>
      {rows.length > SHOW && <p className="text-sm text-muted-foreground">ほか {rows.length - SHOW} 席</p>}
    </details>
  )
}
