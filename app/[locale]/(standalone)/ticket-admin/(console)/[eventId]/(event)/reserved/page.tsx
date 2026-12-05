import Link from "next/link"
import { notFound } from "next/navigation"
import { asc, eq } from "drizzle-orm"
import { TableCard } from "@/components/ticket/table-card"
import { Button } from "@/components/ui/button"
import { db } from "@/db"
import { ticketPerformances } from "@/db/schemas/ticket";
import { requireTicketAdmin } from "@/lib/ticket/auth"
import { ownedEvent } from "@/lib/ticket/admin"
import { fmtShortDateTime } from "@/lib/ticket/labels"
import { adminTicketCounts } from "@/lib/ticket/paper-ticket/load"
import { listSeatLabels, MAX_SEAT_LABELS, SEAT_LABEL_NAME_MAX } from "@/lib/ticket/seat-labels"
import { addSeatLabelAction, deleteSeatLabelAction, moveSeatLabelAction, renameSeatLabelAction } from "@/app/[locale]/(standalone)/ticket-admin/(console)/actions"
import { ConfirmForm } from "@/app/[locale]/(standalone)/ticket-admin/(console)/ConfirmForm"
import { Flash } from "@/app/[locale]/(standalone)/ticket-admin/(console)/Flash"
import { BulkRegister } from "./BulkRegister"

const input = "h-11 w-full min-w-0 rounded-md border border-input bg-white px-3 text-base shadow-xs"

/** 確保席と紙チケット: 一括登録(複数の公演にまとめて)、ラベルの管理、各公演の確保席の一覧と PDF への入口 */
export default async function ReservedPage({ params, searchParams }: { params: Promise<{ eventId: string }>; searchParams: Promise<{ msg?: string }> }) {
  const { org } = await requireTicketAdmin()
  const { eventId } = await params
  const { msg } = await searchParams
  const event = await ownedEvent(db, org.id, eventId)
  const labels = await listSeatLabels(db, org.id, eventId)
  if (!event || !labels) notFound()
  const closed = event.status === "closed"
  const perfs = await db.select({ id: ticketPerformances.id, title: ticketPerformances.title, startsAt: ticketPerformances.startsAt }).from(ticketPerformances).where(eq(ticketPerformances.eventId, eventId)).orderBy(asc(ticketPerformances.sortOrder), asc(ticketPerformances.startsAt))
  const counts = await adminTicketCounts(db, org.id, eventId)

  return (
    <div className="space-y-8">
      <Flash msg={msg} />

      <TableCard title="確保席を、一覧の貼り付けで、まとめて登録する">
        {closed ? <p className="text-base text-muted-foreground">終了したイベントは、登録できません。</p> : (
          <BulkRegister eventId={eventId} performances={perfs.map((p) => ({ id: p.id, title: p.title, when: fmtShortDateTime(p.startsAt), adminCount: counts.get(p.id)?.valid ?? 0 }))} labels={labels.map((l) => ({ id: l.id, name: l.name }))} />
        )}
      </TableCard>

      <TableCard title="紙のチケット(PDF)">
        <p className="mb-3 text-base text-muted-foreground">確保席の一覧と、PDF の表示、ダウンロードは、公演ごとの「座席」のタブにあります。1 ページが 1 席で、複数の席は、複数ページになります。大きさは、標準が横長の 210 x 74 mm、専用のデザインがある公演は A4 縦です(「座席」タブの「デザイン」で選びます)。一度に 500 席までです。</p>
        {perfs.length === 0 ? <p className="text-base">公演がありません。</p> : (
          <ul className="divide-y">
            {perfs.map((p) => {
              const c = counts.get(p.id) ?? { valid: 0, cancelled: 0 }
              return (
                <li key={p.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="break-words text-base font-semibold">{p.title}</p>
                    <p className="text-sm text-muted-foreground">{fmtShortDateTime(p.startsAt)} / 確保席 {c.valid} 席(有効){c.cancelled > 0 && `、取り消し済み ${c.cancelled} 席`}</p>
                  </div>
                  <Button asChild size="touch-sm" variant="outline" className="w-full sm:w-auto"><Link href={`/ticket-admin/${eventId}/performances/${p.id}/seats`}>確保席の一覧と PDF</Link></Button>
                </li>
              )
            })}
          </ul>
        )}
      </TableCard>

      <TableCard title="ラベルの管理">
        <p className="mb-3 text-base text-muted-foreground">確保席の区分です(例: VIP、関係者、紙申込分)。発券のときに、席ごとに付けます。追加、名前の変更、並べ替え、削除ができます(最大 {MAX_SEAT_LABELS} 個、名前は 1 から {SEAT_LABEL_NAME_MAX} 文字)。名前を変えると、発券済みのチケット(PDF)にも、新しい名前が表示されます。チケットに使われているラベルは、削除できません。</p>
        <ul className="space-y-3">
          {labels.map((l, i) => (
            <li key={l.id} className="rounded-lg border p-3" data-testid={`label-${l.name}`}>
              <div className="flex flex-col gap-2">
                {!closed ? (
                  <form action={renameSeatLabelAction} className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <input type="hidden" name="eventId" value={eventId} /><input type="hidden" name="labelId" value={l.id} />
                    <label htmlFor={`label-${l.id}`} className="sr-only">ラベルの名前</label>
                    <input id={`label-${l.id}`} name="name" defaultValue={l.name} maxLength={SEAT_LABEL_NAME_MAX} className={`${input} sm:max-w-xs`} />
                    <Button type="submit" size="touch-sm" variant="outline">名前を保存</Button>
                  </form>
                ) : <p className="text-base font-semibold">{l.name}</p>}
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm text-muted-foreground">使用 {l.used} 枚</span>
                  {!closed && (
                    <>
                      <form action={moveSeatLabelAction}><input type="hidden" name="eventId" value={eventId} /><input type="hidden" name="labelId" value={l.id} /><input type="hidden" name="direction" value="up" /><Button type="submit" size="touch-sm" variant="outline" disabled={i === 0} aria-label={`${l.name} を上へ`}>上へ</Button></form>
                      <form action={moveSeatLabelAction}><input type="hidden" name="eventId" value={eventId} /><input type="hidden" name="labelId" value={l.id} /><input type="hidden" name="direction" value="down" /><Button type="submit" size="touch-sm" variant="outline" disabled={i === labels.length - 1} aria-label={`${l.name} を下へ`}>下へ</Button></form>
                      {l.used > 0 ? (
                        <span className="text-sm text-muted-foreground">チケットに使われているため、削除できません</span>
                      ) : (
                        <ConfirmForm action={deleteSeatLabelAction} triggerLabel="削除する" triggerAriaLabel={`${l.name} を削除する`} triggerVariant="destructive" title={`ラベル「${l.name}」を削除しますか`} description="このラベルは、まだ、どのチケットにも使われていません。削除しても、チケットには影響しません。" confirmLabel="削除する" destructive>
                          <input type="hidden" name="eventId" value={eventId} /><input type="hidden" name="labelId" value={l.id} />
                        </ConfirmForm>
                      )}
                    </>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
        {!closed && labels.length < MAX_SEAT_LABELS && (
          <form action={addSeatLabelAction} className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-end">
            <input type="hidden" name="eventId" value={eventId} />
            <div className="space-y-1 sm:max-w-xs sm:flex-1">
              <label htmlFor="new-label" className="text-base font-medium">新しいラベルの名前</label>
              <input id="new-label" name="name" maxLength={SEAT_LABEL_NAME_MAX} placeholder="例: ご招待" className={input} />
            </div>
            <Button type="submit" size="touch">ラベルを追加する</Button>
          </form>
        )}
      </TableCard>
    </div>
  )
}
