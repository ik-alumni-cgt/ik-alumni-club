import Link from "next/link"
import { notFound } from "next/navigation"
import { StatusBadge } from "@/components/ticket/status-badge"
import { db } from "@/db"
import { requireTicketAdmin } from "@/lib/ticket/auth"
import { ownedPerformance } from "@/lib/ticket/admin"
import { fmtDateTime } from "@/lib/ticket/labels"
import { TicketTabs } from "@/app/[locale]/(standalone)/ticket-admin/(console)/TicketTabs"

const PSTATUS = { draft: ["amber", "非公開"], published: ["green", "公開中"], cancelled: ["red", "中止"] } as const

/** 公演のタブ(概要、受付の設定、座席、予約一覧、メール) */
export default async function PerformanceLayout({ children, params }: { children: React.ReactNode; params: Promise<{ eventId: string; performanceId: string }> }) {
  const { org } = await requireTicketAdmin()
  const { eventId, performanceId } = await params
  const row = await ownedPerformance(db, org.id, performanceId)
  if (!row || row.event.id !== eventId) notFound()
  const base = `/ticket-admin/${eventId}/performances/${performanceId}`

  return (
    <div className="space-y-6">
      <div className="space-y-2 print:hidden">
        <Link href={`/ticket-admin/${eventId}`} className="text-xs text-muted-foreground underline">{row.event.name}</Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-lg font-semibold">{row.perf.title}</h1>
          <StatusBadge tone={PSTATUS[row.perf.status][0]}>{PSTATUS[row.perf.status][1]}</StatusBadge>
        </div>
        <p className="text-sm text-muted-foreground">開演 {fmtDateTime(row.perf.startsAt)}</p>
      </div>
      <div className="print:hidden"><TicketTabs
        label="公演のメニュー"
        items={[
          { href: base, label: "概要と設定", exact: true },
          { href: `${base}/phases`, label: "受付の設定" },
          { href: `${base}/seats`, label: "座席" },
          { href: `${base}/reservations`, label: "予約一覧" },
          { href: `${base}/mail`, label: "メール" },
        ]}
      /></div>
      <div className="pt-2">{children}</div>
    </div>
  )
}
