import { notFound } from "next/navigation"
import { TableCard } from "@/components/ticket/table-card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { db } from "@/db"
import { requireTicketAdmin } from "@/lib/ticket/auth"
import { checkEventClosable, getEventAdminView } from "@/lib/ticket/admin"
import { closeEventAction } from "@/app/[locale]/(standalone)/ticket-admin/(console)/actions"
import { Flash } from "@/app/[locale]/(standalone)/ticket-admin/(console)/Flash"

export default async function CloseEventPage({ params, searchParams }: { params: Promise<{ eventId: string }>; searchParams: Promise<{ msg?: string }> }) {
  const { org } = await requireTicketAdmin()
  const { eventId } = await params
  const { msg } = await searchParams
  const view = await getEventAdminView(db, org.id, eventId)
  if (!view) notFound()
  const { event, performances, stats } = view
  const closed = event.status === "closed"
  const closable = await checkEventClosable(db, org.id, eventId)

  return (
    <div className="space-y-6">
      <Flash msg={msg} />
      <TableCard title="イベントの終了(個人情報の削除)">
        {closed ? (
          <>
            <p className="text-sm">このイベントは終了しています(予約者のメールアドレスなどは削除済み)。残っているのは、次の集計だけです。</p>
            <table className="mt-3 w-full text-sm"><thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">公演</th><th>予約件数</th><th>有効な枚数</th><th>キャンセル</th><th>確保席</th><th>入場者数</th></tr></thead>
              <tbody>{stats.map((s) => {
                const p = performances.find((x) => x.id === s.performanceId)
                return <tr key={s.id} className="border-t"><td className="py-1">{p?.title}</td><td>{s.reservationCount}</td><td>{s.reservedCount}</td><td>{s.cancelledCount}</td><td>{s.adminIssuedCount}</td><td>{s.checkedInCount}</td></tr>
              })}</tbody></table>
          </>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">全公演の終了後に行います。予約者のメールアドレス、申込、予約、チケット、認証コード、配信履歴を削除し、予約枚数と入場者数などの集計だけを残します(元に戻せません)。管理者と受付スタッフのアカウントは削除されません。</p>
            {closable && !closable.ok ? (
              <p className="mt-3 rounded bg-amber-50 p-3 text-sm text-amber-900">まだ終了していない公演があります: {closable.pending.map((p) => p.title).join("、")}。終演予定を過ぎるか、中止にすると、終了できます。</p>
            ) : (
              <form action={closeEventAction} className="mt-3 flex flex-wrap items-end gap-3">
                <input type="hidden" name="eventId" value={eventId} />
                <div className="space-y-2"><Label htmlFor="confirm">確認のため「終了」と入力</Label><Input id="confirm" name="confirm" autoComplete="off" className="w-40" /></div>
                <Button type="submit" variant="destructive">イベントを終了して個人情報を削除する</Button>
              </form>
            )}
          </>
        )}
      </TableCard>
    </div>
  )
}
