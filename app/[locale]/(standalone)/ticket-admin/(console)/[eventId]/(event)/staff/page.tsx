import { notFound } from "next/navigation"
import { TableCard } from "@/components/ticket/table-card"
import { db } from "@/db"
import { requireTicketAdmin } from "@/lib/ticket/auth"
import { listGateStaff, ownedEvent } from "@/lib/ticket/admin"
import { Flash } from "@/app/[locale]/(standalone)/ticket-admin/(console)/Flash"
import { GateStaffForm } from "./GateStaffForm"

export default async function StaffPage({ params, searchParams }: { params: Promise<{ eventId: string }>; searchParams: Promise<{ msg?: string }> }) {
  const { org } = await requireTicketAdmin()
  const { eventId } = await params
  const { msg } = await searchParams
  const event = await ownedEvent(db, org.id, eventId)
  if (!event) notFound()
  const staff = await listGateStaff(db, org.id, eventId)

  return (
    <div className="space-y-6">
      <Flash msg={msg} />
      <TableCard title="受付スタッフ">
        <p className="mb-3 text-sm text-muted-foreground">入場受付(QR 読み取り、予約番号での受付)だけができる人です。公演の設定や予約の取り消しなど、管理の機能は使えません。受付の画面は /ticket/gate です。</p>
        {staff.length > 0 ? (
          <ul className="mb-4 divide-y text-sm">{staff.map((s) => <li key={s.id} className="py-2">{s.name}<span className="ml-2 text-muted-foreground">{s.email}</span></li>)}</ul>
        ) : (
          <p className="mb-4 text-sm text-muted-foreground">受付スタッフはまだいません。</p>
        )}
        {event.status !== "closed" && <GateStaffForm eventId={eventId} />}
      </TableCard>
    </div>
  )
}
