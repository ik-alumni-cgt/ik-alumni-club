import { notFound } from "next/navigation"
import { TableCard } from "@/components/ticket/table-card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { db } from "@/db"
import { requireTicketAdmin } from "@/lib/ticket/auth"
import { getPerformanceAdminView } from "@/lib/ticket/admin"
import { announceAction, remindNowAction } from "@/app/[locale]/(standalone)/ticket-admin/(console)/actions"
import { Flash } from "@/app/[locale]/(standalone)/ticket-admin/(console)/Flash"

const KIND_TEXT: Record<string, string> = {
  verification: "認証コード", confirmation: "予約完了(振込のご案内)", payment_confirmed: "チケット発行(入金確認)", reminder: "前日リマインド", announcement: "一斉メール",
  admin_cancel: "管理者の取り消し通知", customer_cancel: "予約者のキャンセル通知",
}
const STATUS_TEXT: Record<string, string> = { queued: "送信待ち", sent: "送信済み", failed: "失敗" }

export default async function MailPage({ params, searchParams }: { params: Promise<{ eventId: string; performanceId: string }>; searchParams: Promise<{ msg?: string }> }) {
  const { org } = await requireTicketAdmin()
  const { eventId, performanceId } = await params
  const { msg } = await searchParams
  const view = await getPerformanceAdminView(db, org.id, performanceId)
  if (!view || view.event.id !== eventId) notFound()
  const { event, mailStats } = view

  return (
    <div className="space-y-6">
      <Flash msg={msg} />
      {event.status !== "closed" && (
        <TableCard title="一斉メール(中止、時間変更のご案内など)">
          <form action={announceAction} className="max-w-2xl space-y-3">
            <input type="hidden" name="eventId" value={eventId} /><input type="hidden" name="performanceId" value={performanceId} />
            <div className="space-y-1"><Label htmlFor="subject">件名</Label><Input id="subject" name="subject" required maxLength={40} aria-describedby="subject-hint" /><p id="subject-hint" className="text-xs text-muted-foreground">40 文字以内(受信箱で、重要な語が読めるよう、短くしてください)。長い説明は、本文に書いてください。</p></div>
            <div className="space-y-1"><Label htmlFor="body">本文</Label><textarea id="body" name="body" required rows={6} className="w-full rounded-md border bg-background px-3 py-2 text-sm" /></div>
            <p className="text-xs text-muted-foreground">有効なチケットを持つ予約者に、メールアドレスごとに 1 通送ります。確保席の受け取り手には届きません(別の方法でご案内ください)。</p>
            <Button type="submit">この公演の予約者に送信</Button>
          </form>
        </TableCard>
      )}
      {event.status !== "closed" && (
        <TableCard title="前日リマインド">
          <p className="mb-3 text-sm text-muted-foreground">開演の前日の日本時間 10 時に、自動で送られます(暫定)。同じ予約には 1 回しか送られません。</p>
          <form action={remindNowAction}>
            <input type="hidden" name="eventId" value={eventId} /><input type="hidden" name="performanceId" value={performanceId} />
            <Button type="submit" variant="outline">リマインドを今すぐ送る</Button>
          </form>
        </TableCard>
      )}
      <TableCard title="配信の状況">
        {mailStats.length === 0 ? <p className="text-sm text-muted-foreground">配信の記録はありません。</p> : (
          <table className="w-full max-w-md text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">種類</th><th>状態</th><th>件数</th></tr></thead>
            <tbody>{mailStats.map((m) => <tr key={`${m.kind}-${m.status}`} className="border-t"><td className="py-1">{KIND_TEXT[m.kind] ?? m.kind}</td><td>{STATUS_TEXT[m.status] ?? m.status}</td><td>{m.n} 件</td></tr>)}</tbody>
          </table>
        )}
      </TableCard>
    </div>
  )
}
