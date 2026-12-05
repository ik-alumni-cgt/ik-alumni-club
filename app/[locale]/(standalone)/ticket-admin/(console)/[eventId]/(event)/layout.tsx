import Link from "next/link"
import { notFound } from "next/navigation"
import { StatusBadge } from "@/components/ticket/status-badge"
import { db } from "@/db"
import { requireTicketAdmin } from "@/lib/ticket/auth"
import { ownedEvent } from "@/lib/ticket/admin"
import { TicketTabs } from "@/app/[locale]/(standalone)/ticket-admin/(console)/TicketTabs"

const STATUS = { draft: ["amber", "準備中"], open: ["green", "公開中"], closed: ["slate", "終了"] } as const

/** イベントのタブ(概要、レポート、受付種別、販売スケジュール、確保席と紙チケット、受付スタッフ、イベント終了) */
export default async function EventLayout({ children, params }: { children: React.ReactNode; params: Promise<{ eventId: string }> }) {
  const { org } = await requireTicketAdmin()
  const { eventId } = await params
  const event = await ownedEvent(db, org.id, eventId)
  if (!event) notFound()
  const base = `/ticket-admin/${eventId}`

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Link href="/ticket-admin" className="text-xs text-muted-foreground underline">チケット</Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-lg font-semibold">{event.name}</h1>
          <StatusBadge tone={STATUS[event.status][0]}>{STATUS[event.status][1]}</StatusBadge>
        </div>
      </div>
      <TicketTabs
        label="イベントのメニュー"
        items={[
          { href: base, label: "概要と公演", exact: true },
          { href: `${base}/report`, label: "レポート" },
          { href: `${base}/types`, label: "受付種別" },
          { href: `${base}/schedule`, label: "販売スケジュール" },
          { href: `${base}/reserved`, label: "確保席と紙チケット" },
          { href: `${base}/staff`, label: "受付スタッフ" },
          { href: `${base}/close`, label: "イベント終了" },
        ]}
      />
      <div className="pt-2">{children}</div>
    </div>
  )
}
