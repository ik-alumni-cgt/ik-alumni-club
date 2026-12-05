import Link from "next/link"
import { notFound } from "next/navigation"
import { Button } from "@/components/ui/button"
import { db } from "@/db"
import { requireTicketAdmin } from "@/lib/ticket/auth"
import { countOverdueUnpaid, getPerformanceAdminView, listCategories, listReservations, nameKey } from "@/lib/ticket/admin"
import { fmtDateTime, fmtShortDateTime, fmtYen, PAYMENT_STATUS_LABEL, seatLabel } from "@/lib/ticket/labels"
import { addOrderNoteAction, cancelOverdueAction } from "@/app/[locale]/(standalone)/ticket-admin/(console)/actions"
import { Textarea } from "@/components/ui/textarea"
import { ORDER_NOTE_MAX } from "@/lib/ticket/labels"
import { Flash } from "@/app/[locale]/(standalone)/ticket-admin/(console)/Flash"
import { ReservationActions } from "./ReservationActions"
import { SearchBox } from "./SearchBox"

const FILTERS = [
  { key: "unpaid", label: "未入金" },
  { key: "notice", label: "連絡あり" },
  { key: "paid", label: "入金済み" },
  { key: "overdue", label: "期限切れ" },
  { key: "all", label: "すべて" },
] as const
type FilterKey = (typeof FILTERS)[number]["key"]

/** 状態のバッジ(文字つき。色だけに頼らない) */
function Badge({ tone, children }: { tone: "amber" | "green" | "red" | "slate"; children: React.ReactNode }) {
  const c = { amber: "bg-amber-100 text-amber-950 border-amber-600", green: "bg-emerald-100 text-emerald-950 border-emerald-700", red: "bg-red-100 text-red-950 border-red-700", slate: "bg-muted text-foreground border-slate-500" }[tone]
  return <span className={`inline-flex items-center rounded-full border px-3 py-0.5 text-sm font-bold ${c}`}>{children}</span>
}

export default async function ReservationsPage({
  params,
  searchParams,
}: {
  params: Promise<{ eventId: string; performanceId: string }>
  searchParams: Promise<{ msg?: string; q?: string; c?: string; s?: string; hl?: string }>
}) {
  const { org } = await requireTicketAdmin()
  const { eventId, performanceId } = await params
  const { msg, q, c, s, hl } = await searchParams
  const view = await getPerformanceAdminView(db, org.id, performanceId)
  if (!view || view.event.id !== eventId) notFound()
  const query = (q ?? "").trim().slice(0, 100)
  const categoryFilter = (c ?? "").slice(0, 60)
  const [list, overdue, categories] = await Promise.all([listReservations(db, org.id, performanceId, query, categoryFilter || undefined), countOverdueUnpaid(db, org.id, performanceId), listCategories(db, org.id, eventId)])
  const all = list?.reservations ?? []
  const isOverdue = (r: (typeof all)[number]) => r.paymentStatus === "unpaid" && r.overdue
  // 連絡あり: 未入金で、お客様から「お振込みのご連絡」が届いている申込(入金済みになると、対象から外れる)
  const hasNotice = (r: (typeof all)[number]) => r.paymentStatus === "unpaid" && !!r.noticePayerName
  const counts: Record<FilterKey, number> = {
    unpaid: all.filter((r) => r.paymentStatus === "unpaid" && !r.overdue).length,
    notice: all.filter(hasNotice).length,
    paid: all.filter((r) => r.paymentStatus === "paid").length,
    overdue: all.filter(isOverdue).length,
    all: all.length,
  }
  // 既定は、未入金(入金の確認の作業)。未入金がなければ、すべて
  const filter: FilterKey = (FILTERS.find((f) => f.key === s)?.key as FilterKey | undefined) ?? (counts.unpaid > 0 ? "unpaid" : "all")
  let rows = all.filter((r) => (filter === "all" ? true : filter === "paid" ? r.paymentStatus === "paid" : filter === "overdue" ? isOverdue(r) : filter === "notice" ? hasNotice(r) : r.paymentStatus === "unpaid" && !r.overdue))
  // 入金の確認の作業: 期限の近い未入金を上に
  if (filter === "unpaid" || filter === "overdue" || filter === "notice") rows = [...rows].sort((a, b) => (a.paymentDueAt?.getTime() ?? Infinity) - (b.paymentDueAt?.getTime() ?? Infinity))
  const keep = (key: string) => {
    const n = new URLSearchParams()
    if (query) n.set("q", query)
    if (categoryFilter) n.set("c", categoryFilter)
    n.set("s", key)
    return `?${n}`
  }

  return (
    <div className="min-w-0 space-y-5">
      <Flash msg={msg} />

      {overdue && overdue.tickets > 0 ? (
        <section className="space-y-3 rounded-xl border-2 border-red-700 bg-red-50 p-4 text-red-950" aria-label="期限切れの未入金">
          <h2 className="text-lg font-bold">期限切れの未入金が、{overdue.reservations} 件あります</h2>
          <p className="text-base">入金期限を過ぎても入金を確認できていない申込を、申込単位で取り消します(複数の公演を含む申込は、全公演の有効な座席が対象です。予約者へ通知メールが 1 通届きます。入場済みの座席は対象外です)。</p>
          <form action={cancelOverdueAction} className="space-y-3">
            <input type="hidden" name="eventId" value={eventId} /><input type="hidden" name="performanceId" value={performanceId} />
            <input type="hidden" name="expected" value={overdue.tickets} />
            <p className="text-base font-bold" data-testid="overdue-count">対象: {overdue.reservations} 件の申込({overdue.tickets} 席)</p>
            <label className="flex min-h-11 items-start gap-3 text-base">
              <input type="checkbox" name="confirm" value="1" required className="mt-0.5 size-6 shrink-0" />
              <span>上の {overdue.reservations} 件の申込({overdue.tickets} 席)を取り消し、予約者へ通知することを確認しました</span>
            </label>
            <Button type="submit" variant="destructive" size="lg" className="h-12 w-full text-base sm:w-auto">期限切れの未入金の申込を取り消す</Button>
          </form>
        </section>
      ) : (
        <p className="text-sm text-muted-foreground" data-testid="overdue-none">期限切れの未入金の予約は、ありません。</p>
      )}

      <section className="space-y-3" aria-label="申込の一覧">
        <nav aria-label="状態で絞り込む" className="flex gap-2 overflow-x-auto pb-1">
          {FILTERS.map((f) => (
            <Link key={f.key} href={keep(f.key)} aria-current={filter === f.key ? "page" : undefined} className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border-2 px-3 text-base font-bold ${filter === f.key ? "border-foreground bg-foreground text-white" : "border-border bg-white"}`}>
              {f.label}<span className="text-sm font-normal">{counts[f.key]}</span>
            </Link>
          ))}
        </nav>
        <div className="flex flex-wrap items-center gap-2">
          <SearchBox initial={query} />
          {categories && categories.length > 0 && (
            <form method="get" className="flex items-center gap-2">
              <input type="hidden" name="s" value={filter} />
              <select name="c" defaultValue={categoryFilter} aria-label="区分で絞り込む" className="h-12 rounded-md border bg-background px-2 text-base md:h-11">
                <option value="">すべての区分</option>
                {categories.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
              <Button type="submit" variant="outline" size="lg" className="h-12 md:h-11">区分で絞る</Button>
            </form>
          )}
        </div>
        <p className="text-sm text-muted-foreground">{rows.length} 件を表示{query || categoryFilter ? "(絞り込み中)" : ""}。{filter === "unpaid" || filter === "overdue" || filter === "notice" ? "期限の近い順です。" : ""}</p>

        {rows.length === 0 ? (
          <p className="rounded-xl border bg-white p-6 text-center text-base text-muted-foreground">{query || categoryFilter ? "該当する予約はありません。" : all.length === 0 ? "予約はまだありません。" : "この状態の申込は、ありません。"}</p>
        ) : (
          <ul className="space-y-3">
            {rows.map((r) => {
              const tone = r.paymentStatus === "paid" ? "green" : r.paymentStatus === "unpaid" ? (r.overdue ? "red" : "amber") : "slate"
              const seats = r.tickets.map((t) => ({
                id: t.id,
                label: seatLabel(t),
                cancellable: t.status === "valid" && !t.checkedInAt,
                state: t.status === "cancelled" ? (t.cancelledBy === "admin" ? "管理者が取り消し" : "予約者がキャンセル") : t.checkedInAt ? "入場済み" : "有効",
              }))
              return (
                <li key={r.id} className={`min-w-0 space-y-3 rounded-xl border bg-white p-4 ${hl === r.code ? "border-2 border-emerald-600 bg-emerald-50" : ""}`} data-testid={`reservation-${r.code}`}>
                  <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                    <div className="min-w-0">
                      <p className="font-mono text-xl font-bold tracking-widest">{r.code}</p>
                      <p className="text-lg font-bold [overflow-wrap:anywhere]" data-testid="applicant-name">{r.applicantName}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {hasNotice(r) && <Badge tone="slate"><span data-testid="notice-badge">連絡あり</span></Badge>}
                      <Badge tone={tone}>{r.overdue && r.paymentStatus === "unpaid" ? "期限切れ" : PAYMENT_STATUS_LABEL[r.paymentStatus]}</Badge>
                    </div>
                  </div>
                  <p className="text-base">
                    <span className="text-xl font-bold">{fmtYen(r.totalYen)}</span>
                    <span className="ml-2 text-sm text-muted-foreground">({r.orderSeats} 席{r.orderPerformances > 1 ? `。申込全体、${r.orderPerformances} 公演` : ""})</span>
                  </p>
                  {r.paymentStatus === "unpaid" && (
                    <p className={`text-base ${r.overdue ? "font-bold text-red-800" : ""}`}>入金期限 {fmtShortDateTime(r.paymentDueAt)}{r.overdue && "(期限切れ)"}</p>
                  )}
                  {r.paymentStatus === "paid" && (
                    <p className="text-sm text-muted-foreground">入金確認 {fmtDateTime(r.paidAt)} / <span data-testid="confirm-mail">{r.confirmMailSent ? "チケット発行のメール送信済み" : r.confirmMailFailed ? "チケット発行のメール未送信(失敗)" : "チケット発行のメールなし"}</span></p>
                  )}
                  <p className="text-base [overflow-wrap:anywhere]">席: {seats.map((x) => x.label).join("、")}</p>
                  {r.orderPerformances > 1 && (
                    <p className="rounded-lg bg-muted px-3 py-2 text-sm text-foreground" data-testid="multi-order">この申込は、合計 {r.orderSeats} 席(他の公演を含む {r.orderPerformances} 公演)、合計 {fmtYen(r.totalYen)}。入金の操作は、申込全体に効きます。この公演の有効な席は {r.validCount} 席です。</p>
                  )}
                  {r.sameNameCount > 1 && (
                    <a href={`?q=${encodeURIComponent(r.applicantName)}`} title="同じお名前の、別の申込があります。名義の取り違えに、ご注意ください" className="inline-flex min-h-11 items-center rounded-lg bg-amber-100 px-3 text-sm font-bold text-amber-950 underline" data-testid="same-name">同じお名前あり({r.sameNameCount} 件)。クリックで、並べて表示</a>
                  )}
                  {r.noticePayerName && (
                    <div className="space-y-1 rounded-lg border-2 border-foreground bg-muted p-3 text-base text-foreground" data-testid="notice-panel">
                      <p className="font-bold">お客様からの、お振込みのご連絡{r.noticeUpdatedAt ? `(${fmtShortDateTime(r.noticeUpdatedAt)} に送信)` : ""}</p>
                      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 [overflow-wrap:anywhere]">
                        <dt className="text-sm">振込人名</dt><dd className="font-bold">{r.noticePayerName}</dd>
                        <dt className="text-sm">振込日</dt><dd>{r.noticePaidOn}</dd>
                        {r.noticeMemo && (<><dt className="text-sm">メモ</dt><dd className="whitespace-pre-wrap">{r.noticeMemo}</dd></>)}
                      </dl>
                      {nameKey(r.noticePayerName) !== nameKey(r.applicantName) && <p className="text-sm">お申し込みのお名前と、異なります。</p>}
                      {r.paymentStatus === "unpaid" && <p className="text-sm">銀行の明細で、金額と日付を確かめてから、入金を確認してください。</p>}
                    </div>
                  )}
                  <ReservationActions
                    eventId={eventId}
                    performanceId={performanceId}
                    q={query}
                    s={s ?? ""}
                    orderId={r.id}
                    code={r.code}
                    name={r.applicantName}
                    amount={fmtYen(r.totalYen)}
                    email={r.email}
                    paymentStatus={r.paymentStatus}
                    multi={r.orderPerformances > 1 ? { performances: r.orderPerformances, seats: r.orderSeats } : null}
                    seats={seats}
                  />
                  <details className="rounded-lg border bg-muted text-base" data-testid="notes">
                    <summary className="flex min-h-11 cursor-pointer items-center px-3 font-medium">内部メモ({r.notes.length} 件。お客様には見せません)</summary>
                    <div className="space-y-3 px-3 pb-3">
                      {r.notes.length > 0 && (
                        <ul className="space-y-2">
                          {r.notes.map((n) => (
                            <li key={n.id} className="rounded-md border bg-white p-2" data-testid="note-item">
                              <p className="text-sm text-muted-foreground">{fmtShortDateTime(n.createdAt)} / {n.actorName ?? "(記録者なし)"}</p>
                              <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{n.body}</p>
                            </li>
                          ))}
                        </ul>
                      )}
                      <form action={addOrderNoteAction} className="space-y-2">
                        <input type="hidden" name="eventId" value={eventId} /><input type="hidden" name="performanceId" value={performanceId} />
                        <input type="hidden" name="q" value={query} /><input type="hidden" name="s" value={s ?? ""} />
                        <input type="hidden" name="orderId" value={r.id} />
                        <label htmlFor={`note-${r.id}`} className="text-sm text-muted-foreground">メモを追記する(返金を銀行で行ったときも、ここに記録します。{ORDER_NOTE_MAX} 文字まで)</label>
                        <Textarea id={`note-${r.id}`} name="body" required maxLength={ORDER_NOTE_MAX} rows={3} className="bg-white text-base" />
                        <Button type="submit" variant="outline" size="lg" className="h-12 w-full border-2 border-foreground text-base sm:w-auto md:h-11">メモを追記する</Button>
                      </form>
                    </div>
                  </details>
                  <details className="text-sm text-muted-foreground">
                    <summary className="flex min-h-11 cursor-pointer items-center">詳細(メール、区分、同意日時)</summary>
                    <dl className="space-y-1 pb-1 [overflow-wrap:anywhere]">
                      <div>メール: {r.email}</div>
                      <div>ご利用区分: {r.phaseName}</div>
                      <div>申込日時: {fmtDateTime(r.createdAt)}</div>
                      <div data-testid="agreed-at">同意日時 {r.agreedAt ? fmtDateTime(r.agreedAt) : "なし"}</div>
                      <div>単価 {fmtYen(r.unitPriceYen)} x {r.orderSeats} 枚</div>
                    </dl>
                  </details>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}
