import Link from "next/link"
import { notFound } from "next/navigation"
import { TableCard } from "@/components/ticket/table-card"
import { Button } from "@/components/ui/button"
import { db } from "@/db"
import { requireTicketAdmin } from "@/lib/ticket/auth"
import { getAdminSeatStatuses, getPerformanceAdminView, listReservations } from "@/lib/ticket/admin"
import { seatLabel } from "@/lib/ticket/labels"
import { ticketNumber } from "@/lib/ticket/paper-ticket/qr"
import { templatesFor } from "@/lib/ticket/paper-ticket/templates"
import { listSeatLabels } from "@/lib/ticket/seat-labels"
import { getSeatLayout } from "@/lib/ticket/queries"
import { Flash } from "@/app/[locale]/(standalone)/ticket-admin/(console)/Flash"
import { AdminSeatMap } from "./AdminSeatMap"
import { ReservedTickets } from "./ReservedTickets"

export default async function SeatsAdminPage({ params, searchParams }: { params: Promise<{ eventId: string; performanceId: string }>; searchParams: Promise<{ msg?: string }> }) {
  const { org } = await requireTicketAdmin()
  const { eventId, performanceId } = await params
  const { msg } = await searchParams
  const view = await getPerformanceAdminView(db, org.id, performanceId)
  if (!view || view.event.id !== eventId) notFound()
  const { event } = view
  const [layout, statuses, list, labels] = await Promise.all([getSeatLayout(event.hallId), getAdminSeatStatuses(db, performanceId), listReservations(db, org.id, performanceId), listSeatLabels(db, org.id, eventId)])

  return (
    <div className="space-y-6">
      <Flash msg={msg} />
      <TableCard title="座席の管理(予約不可席、確保席)">
        <AdminSeatMap performanceId={performanceId} layout={layout.map((s) => ({ id: s.id, section: s.section, row: s.row, no: s.no, x: s.x, y: s.y, r: s.r }))} statuses={statuses} labels={(labels ?? []).map((l) => ({ id: l.id, name: l.name }))} />
      </TableCard>

      <TableCard
        title="確保席(発券済み)と紙のチケット"
        action={<Button asChild size="touch-sm" variant="outline"><Link href={`/ticket-admin/${eventId}/reserved`}>一覧を貼り付けて登録する</Link></Button>}
      >
        <ReservedTickets
          eventId={eventId}
          performanceId={performanceId}
          closed={event.status === "closed"}
          templates={templatesFor({ orgSlug: org.slug, startsAt: view.perf.startsAt }).map((t) => ({ id: t.id, label: t.label }))}
          labels={(labels ?? []).map((l) => ({ id: l.id, name: l.name }))}
          tickets={(list?.adminTickets ?? []).map((t) => ({ id: t.id, seat: seatLabel(t), labelId: t.labelId, labelName: t.labelName, note: t.note, status: t.status, checkedIn: !!t.checkedInAt, number: ticketNumber(t.token), url: t.status === "valid" ? `/ticket/t/${t.token}` : null }))}
        />
        {list && list.adminTickets.some((t) => t.status === "valid") && (
          <p className="mt-3 text-sm text-muted-foreground">ブラウザの印刷で出したいときは、<Link className="underline" target="_blank" href={`/ticket-admin/${eventId}/performances/${performanceId}/print`}>印刷用の画面</Link>も使えます。紙の大きさをそろえたいときは、上の「PDF を表示」をお使いください。</p>
        )}
      </TableCard>
    </div>
  )
}
