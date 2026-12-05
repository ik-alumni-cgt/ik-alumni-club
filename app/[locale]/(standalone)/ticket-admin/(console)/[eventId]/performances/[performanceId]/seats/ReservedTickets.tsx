"use client"

import { useMemo, useState } from "react"
import { Button } from "@/components/ui/button"
import { adminCancelAction, setTicketNoteAction } from "@/app/[locale]/(standalone)/ticket-admin/(console)/actions"
import { ConfirmForm } from "@/app/[locale]/(standalone)/ticket-admin/(console)/ConfirmForm"

export type ReservedTicket = {
  id: string
  seat: string
  labelId: string | null
  labelName: string | null
  /** 事務局用のメモ(管理画面だけ。紙チケット、お客様の画面、メールには出さない) */
  note: string | null
  status: "valid" | "cancelled"
  checkedIn: boolean
  number: string
  url: string | null
}

const MAX = 500
const NOTE_MAX = 200 // lib/ticket/labels.ts の SEAT_NOTE_MAX と同じ(クライアントから、サーバー用の定数を読まないため、ここに書く)
const normalize = (v: string) => v.normalize("NFKC").toLowerCase()
const field = "h-11 w-full rounded-md border bg-white px-2 text-base"
type Scope = "selected" | "label" | "all"

/**
 * 確保席の一覧。ラベルと状態で絞り込み、席を選んで、PDF の表示、ダウンロード、取り消し(確認つき)をする。
 * PDF は、サーバーで作る(POST。表示は新しいタブ)。取り消し済みの席は、既定では、PDF に含めない。
 */
export function ReservedTickets({ eventId, performanceId, labels, tickets, closed, templates }: { templates: { id: string; label: string }[]; eventId: string; performanceId: string; labels: { id: string; name: string }[]; tickets: ReservedTicket[]; closed: boolean }) {
  const [labelFilter, setLabelFilter] = useState("all") // all | none | ラベル ID
  const [statusFilter, setStatusFilter] = useState<"valid" | "cancelled" | "all">("valid")
  const [selected, setSelected] = useState<string[]>([])
  const [scopeChoice, setScopeChoice] = useState<Scope>("selected")
  const [withCancelled, setWithCancelled] = useState(false)
  const [noteQuery, setNoteQuery] = useState("")
  const [bulkNote, setBulkNote] = useState("")
  const [templateId, setTemplateId] = useState(templates[0]?.id ?? "")

  const shown = useMemo(
    () =>
      tickets.filter(
        (t) =>
          (labelFilter === "all" ? true : labelFilter === "none" ? t.labelId === null : t.labelId === labelFilter) &&
          (statusFilter === "all" ? true : t.status === statusFilter) &&
          (!noteQuery.trim() || normalize(t.note ?? "").includes(normalize(noteQuery.trim()))),
      ),
    [tickets, labelFilter, statusFilter, noteQuery],
  )
  const labelName = labelFilter === "none" ? "ラベル未指定" : labels.find((l) => l.id === labelFilter)?.name
  // PDF に載る数(取り消し済みは、「含める」のときだけ)
  const inPdf = (t: ReservedTicket) => t.status === "valid" || withCancelled
  const counts: Record<Scope, number> = {
    selected: tickets.filter((t) => selected.includes(t.id) && inPdf(t)).length,
    label: tickets.filter((t) => (labelFilter === "none" ? t.labelId === null : t.labelId === labelFilter) && inPdf(t)).length,
    all: tickets.filter(inPdf).length,
  }
  const scope: Scope = scopeChoice === "label" && labelFilter === "all" ? "all" : scopeChoice
  const n = counts[scope]
  const cancellable = tickets.filter((t) => selected.includes(t.id) && t.status === "valid" && !t.checkedIn)
  const ok = n > 0 && n <= MAX
  const selectedTickets = tickets.filter((t) => selected.includes(t.id))

  const toggle = (id: string) => setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]))
  const allShownSelected = shown.length > 0 && shown.every((t) => selected.includes(t.id))

  if (tickets.length === 0) return <p className="text-base text-muted-foreground">確保席はありません。座席表で席を選んで発券するか、「確保席と紙チケット」のタブで、一覧を貼り付けて登録してください。</p>

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor="rt-label" className="text-base font-medium">ラベルで絞り込む</label>
          <select id="rt-label" value={labelFilter} onChange={(e) => setLabelFilter(e.target.value)} className="h-11 w-full rounded-md border bg-white px-2 text-base">
            <option value="all">すべて</option>
            {labels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            <option value="none">ラベル未指定</option>
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor="rt-status" className="text-base font-medium">状態で絞り込む</label>
          <select id="rt-status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)} className="h-11 w-full rounded-md border bg-white px-2 text-base">
            <option value="valid">有効</option>
            <option value="cancelled">取り消し済み</option>
            <option value="all">すべて</option>
          </select>
        </div>
      </div>

      <div className="space-y-1">
        <label htmlFor="rt-note-q" className="text-base font-medium">メモで探す(事務局用のメモの一部)</label>
        <input id="rt-note-q" type="search" value={noteQuery} onChange={(e) => setNoteQuery(e.target.value)} className={field} placeholder="例: 教育委員会" autoComplete="off" />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="touch-sm" variant="outline" onClick={() => setSelected((cur) => (allShownSelected ? cur.filter((id) => !shown.some((t) => t.id === id)) : [...new Set([...cur, ...shown.map((t) => t.id)])]))}>{allShownSelected ? "表示中の選択を外す" : "表示中をすべて選ぶ"}</Button>
        <span className="text-base">表示 {shown.length} 席 / 選んだ席 {selected.length} 席</span>
      </div>

      <ul className="max-h-[60vh] divide-y overflow-y-auto rounded-md border" data-testid="reserved-list">
        {shown.length === 0 && <li className="p-3 text-base text-muted-foreground">この条件の確保席はありません。</li>}
        {shown.map((t) => (
          <li key={t.id}>
            <label className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-base">
              <input type="checkbox" className="size-6 shrink-0 accent-foreground" checked={selected.includes(t.id)} onChange={() => toggle(t.id)} aria-label={`${t.seat} を選ぶ`} />
              <span className="font-semibold">{t.seat}</span>
              {t.labelName && <span className="rounded border border-foreground bg-muted px-2 text-sm font-bold">{t.labelName}</span>}
              <span className={t.status === "cancelled" ? "font-semibold text-red-800" : t.checkedIn ? "text-foreground" : "text-emerald-900"}>{t.status === "cancelled" ? "取り消し済み" : t.checkedIn ? "入場済み" : "有効"}</span>
              <span className="text-sm text-muted-foreground">予約番号 {t.number}</span>
            </label>
            <form key={`${t.id}:${t.note ?? ""}`} action={setTicketNoteAction} className="flex flex-col gap-2 px-3 pb-2 sm:flex-row sm:items-center sm:pl-12" aria-label={`${t.seat} のメモ`}>
              <input type="hidden" name="eventId" value={eventId} /><input type="hidden" name="performanceId" value={performanceId} /><input type="hidden" name="ticketId" value={t.id} />
              <input type="text" name="note" defaultValue={t.note ?? ""} maxLength={NOTE_MAX} placeholder="メモ(事務局用。例: 受け取り: 市役所 教育委員会)" aria-label={`${t.seat} のメモ`} className={`${field} sm:flex-1`} data-testid="seat-note" />
              <Button type="submit" size="touch-sm" variant="outline">メモを保存</Button>
            </form>
            {t.url && <div className="px-3 pb-2 pl-12"><a className="inline-flex min-h-11 items-center text-base underline" target="_blank" rel="noreferrer" href={t.url}>チケット画面(URL を共有できます)</a></div>}
          </li>
        ))}
      </ul>

      <section className="space-y-2 rounded-lg border p-3" aria-label="メモの一括設定">
        <h3 className="text-base font-bold">選んだ席に、メモをまとめて設定する</h3>
        <p className="text-sm text-muted-foreground">メモは、事務局用です(この画面だけに表示します。紙のチケット、お客様の画面、メールには出ません)。配布先の呼び名までにとどめ、個人名と電話番号は入れないでください。空にして保存すると、メモが消えます。選んだ席の、いまのメモは、置き換わります。</p>
        <form action={setTicketNoteAction} className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <input type="hidden" name="eventId" value={eventId} /><input type="hidden" name="performanceId" value={performanceId} />
          {selectedTickets.map((t) => <input key={t.id} type="hidden" name="ticketId" value={t.id} />)}
          <input type="text" name="note" value={bulkNote} onChange={(e) => setBulkNote(e.target.value)} maxLength={NOTE_MAX} placeholder="メモ(200 字まで)" aria-label="まとめて設定するメモ" className={`${field} sm:flex-1`} />
          <Button type="submit" size="touch-sm" variant="outline" disabled={selectedTickets.length === 0}>{`選んだ席(${selectedTickets.length} 席)に設定する`}</Button>
        </form>
      </section>

      <section className="space-y-3 rounded-lg border-2 border-foreground p-3" aria-label="紙のチケット(PDF)">
        <h3 className="text-lg font-bold">紙のチケット(PDF)</h3>
        <p className="text-sm text-muted-foreground">メモは、紙のチケットには印字されません。</p>
        <fieldset className="space-y-1">
          <legend className="mb-1 text-base font-medium">PDF にする範囲</legend>
          <Radio checked={scope === "selected"} onChange={() => setScopeChoice("selected")} label={`選んだ席(${counts.selected} 席)`} />
          {labelFilter !== "all" && <Radio checked={scope === "label"} onChange={() => setScopeChoice("label")} label={`「${labelName}」の全部(${counts.label} 席)`} />}
          <Radio checked={scope === "all"} onChange={() => setScopeChoice("all")} label={`この公演の確保席の全部(${counts.all} 席)`} />
        </fieldset>
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-base">
          <input type="checkbox" className="size-6 shrink-0 accent-foreground" checked={withCancelled} onChange={(e) => setWithCancelled(e.target.checked)} />
          <span>取り消し済みの席も含める(確認用。斜線と「無効」が入ります)</span>
        </label>
        {templates.length > 1 && (
          <div className="space-y-1">
            <label htmlFor="rt-template" className="text-base font-medium">デザイン</label>
            <select id="rt-template" value={templateId} onChange={(e) => setTemplateId(e.target.value)} className={field}>
              {templates.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </div>
        )}
        <form method="post" action={`/ticket-admin/${eventId}/performances/${performanceId}/pdf`} className="flex flex-col gap-2 sm:flex-row">
          <input type="hidden" name="scope" value={scope} />
          <input type="hidden" name="template" value={templateId} />
          {scope === "label" && <input type="hidden" name="label" value={labelFilter} />}
          {scope === "selected" && tickets.filter((t) => selected.includes(t.id)).map((t) => <input key={t.id} type="hidden" name="ticketId" value={t.id} />)}
          {withCancelled && <input type="hidden" name="includeCancelled" value="1" />}
          <Button type="submit" name="disposition" value="inline" formTarget="_blank" size="touch" disabled={!ok} data-testid="pdf-view">PDF を表示</Button>
          <Button type="submit" name="disposition" value="attachment" size="touch" variant="outline" disabled={!ok} data-testid="pdf-download">PDF をダウンロード</Button>
        </form>
        <p className="text-sm text-muted-foreground">
          {n > MAX ? `一度に作れるのは ${MAX} 席までです(いまの範囲は ${n} 席)。ラベルや選んだ席で、範囲を小さくしてください。` : n === 0 ? "範囲に、PDF にできる席がありません。席を選ぶか、範囲を変えてください。" : `${n} ページ(1 ページ 1 席、${templateId === "default-v1" ? "横長の 210 x 74 mm" : "A4 縦"})の PDF を、サーバーで作ります。「PDF を表示」は、新しいタブで開きます。`}
        </p>
      </section>

      {!closed && (
        <section className="space-y-2 rounded-lg border p-3" aria-label="確保席の取り消し">
          <h3 className="text-base font-bold">選んだ席を取り消す</h3>
          <p className="text-sm text-muted-foreground">取り消すと、その QR は入場に使えなくなり、席は空きに戻ります(確保席は、予約者がいないため、通知メールは送りません)。入場済みの席は、取り消せません。チケットをなくしたときは、取り消して、同じ席を、もう一度、登録してください(新しい QR が発行されます)。</p>
          <ConfirmForm
            action={adminCancelAction}
            triggerLabel={`選んだ席を取り消す(${cancellable.length} 席)`}
            triggerVariant="destructive"
            disabled={cancellable.length === 0}
            title="次の確保席を取り消しますか"
            description={`${cancellable.length} 席を取り消します: ${cancellable.slice(0, 8).map((t) => t.seat).join("、")}${cancellable.length > 8 ? ` ほか ${cancellable.length - 8} 席` : ""}。取り消した席の QR は、入場に使えなくなり、席は空きに戻ります。`}
            confirmLabel="取り消す"
            destructive
          >
            <input type="hidden" name="eventId" value={eventId} /><input type="hidden" name="performanceId" value={performanceId} /><input type="hidden" name="returnTo" value="seats" />
            {cancellable.map((t) => <input key={t.id} type="hidden" name="ticketId" value={t.id} />)}
          </ConfirmForm>
        </section>
      )}
    </div>
  )
}

function Radio({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: string }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 text-base">
      <input type="radio" name="paper-scope" className="size-5 shrink-0 accent-foreground" checked={checked} onChange={onChange} />
      {label}
    </label>
  )
}
