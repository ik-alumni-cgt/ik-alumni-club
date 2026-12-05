import { notFound } from "next/navigation"
import { TableCard } from "@/components/ticket/table-card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { db } from "@/db"
import { requireTicketAdmin } from "@/lib/ticket/auth"
import { getPerformanceAdminView } from "@/lib/ticket/admin"
import { toLocalInput } from "@/lib/ticket/labels"
import { updatePerformanceAction } from "@/app/[locale]/(standalone)/ticket-admin/(console)/actions"
import { Flash } from "@/app/[locale]/(standalone)/ticket-admin/(console)/Flash"

export default async function PerformanceOverviewPage({ params, searchParams }: { params: Promise<{ eventId: string; performanceId: string }>; searchParams: Promise<{ msg?: string }> }) {
  const { org } = await requireTicketAdmin()
  const { eventId, performanceId } = await params
  const { msg } = await searchParams
  const view = await getPerformanceAdminView(db, org.id, performanceId)
  if (!view || view.event.id !== eventId) notFound()
  const { perf, event, counts } = view
  const closed = event.status === "closed"
  const dt = (v: Date | null) => toLocalInput(v)

  return (
    <div className="space-y-6">
      <Flash msg={msg} />
      <TableCard title="座席の状況">
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <span>空き <b>{counts.available}</b></span><span>確保中 <b>{counts.held}</b></span><span>予約済み <b>{counts.reserved}</b></span>
          <span>確保席 <b>{counts.adminHeld}</b></span><span>予約不可 <b>{counts.blocked}</b></span>
        </div>
      </TableCard>

      {!closed && (
        <TableCard title="公演の設定">
          <form action={updatePerformanceAction} className="grid gap-4 sm:grid-cols-2">
            <input type="hidden" name="eventId" value={eventId} /><input type="hidden" name="performanceId" value={performanceId} />
            <div className="space-y-2"><Label htmlFor="title">公演名</Label><Input id="title" name="title" defaultValue={perf.title} required /></div>
            <div className="space-y-2">
              <Label htmlFor="status">状態</Label>
              <select id="status" name="status" defaultValue={perf.status} className="h-9 w-full rounded-md border bg-background px-3 text-sm">
                <option value="draft">非公開</option><option value="published">公開中</option><option value="cancelled">中止</option>
              </select>
            </div>
            <div className="space-y-2"><Label htmlFor="doorsAt">開場(日本時間)</Label><Input id="doorsAt" name="doorsAt" type="datetime-local" defaultValue={dt(perf.doorsAt)} /></div>
            <div className="space-y-2"><Label htmlFor="startsAt">開演</Label><Input id="startsAt" name="startsAt" type="datetime-local" defaultValue={dt(perf.startsAt)} /></div>
            <div className="space-y-2"><Label htmlFor="endsAt">終演予定</Label><Input id="endsAt" name="endsAt" type="datetime-local" defaultValue={dt(perf.endsAt)} /></div>
            <div className="space-y-2"><Label htmlFor="reservationClosesAt">予約受付の締切</Label><Input id="reservationClosesAt" name="reservationClosesAt" type="datetime-local" defaultValue={dt(perf.reservationClosesAt)} /></div>
            <div className="space-y-2"><Label htmlFor="cancelClosesAt">キャンセルの締切</Label><Input id="cancelClosesAt" name="cancelClosesAt" type="datetime-local" defaultValue={dt(perf.cancelClosesAt)} /></div>
            <div className="space-y-2 sm:col-span-2"><Label htmlFor="description">案内文</Label><textarea id="description" name="description" defaultValue={perf.description ?? ""} rows={2} className="w-full rounded-md border bg-background px-3 py-2 text-sm" /></div>
            <div className="space-y-2"><Label htmlFor="holdSeatLimit">一度に確保できる席数(1 人あたり)</Label><Input id="holdSeatLimit" name="holdSeatLimit" type="number" min={1} defaultValue={perf.holdSeatLimit} /></div>
            <div className="sm:col-span-2"><Button type="submit">公演の設定を保存</Button></div>
          </form>
        </TableCard>
      )}
    </div>
  )
}
