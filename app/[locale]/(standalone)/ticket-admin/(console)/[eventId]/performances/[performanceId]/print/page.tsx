import { notFound } from "next/navigation"
import QRCode from "qrcode"
import { db } from "@/db"
import { requireTicketAdmin } from "@/lib/ticket/auth"
import { getPerformanceAdminView, listReservations } from "@/lib/ticket/admin"
import { fmtDateTime, seatLabel } from "@/lib/ticket/labels"
import { ticketOrigin } from "@/lib/ticket/mail"
import { PrintButton } from "./PrintButton"

/** 確保席のチケットの印刷用の画面。1 席 1 枚。メールアドレスは含まれない */
export default async function PrintPage({ params }: { params: Promise<{ eventId: string; performanceId: string }> }) {
  const { org } = await requireTicketAdmin()
  const { eventId, performanceId } = await params
  const view = await getPerformanceAdminView(db, org.id, performanceId)
  if (!view || view.event.id !== eventId) notFound()
  const list = await listReservations(db, org.id, performanceId)
  const tickets = (list?.adminTickets ?? []).filter((t) => t.status === "valid")
  const cards = await Promise.all(tickets.map(async (t) => ({ t, qr: await QRCode.toDataURL(`${ticketOrigin()}/ticket/t/${t.token}`, { margin: 1, width: 260, errorCorrectionLevel: "M" }) })))

  return (
    <div className="space-y-4 p-4">
      {/* 印刷のときだけ、管理画面のサイドバーと上の帯を隠す(画面の表示は、そのまま) */}
      <style>{`@media print { [data-slot="sidebar-gap"], [data-slot="sidebar-container"], [data-slot="sidebar-inset"] > header { display: none !important; } [data-slot="sidebar-inset"] { margin: 0 !important; } main { padding: 0 !important; } }`}</style>
      <div className="flex items-center justify-between print:hidden">
        <h1 className="text-lg font-semibold">確保席のチケット(印刷用)</h1>
        <PrintButton />
      </div>
      <p className="text-sm text-muted-foreground print:hidden">大きさやデザインをそろえた紙のチケットは、「座席」のタブの「確保席」の一覧にある「PDF を表示」をお使いください(ラベルでの絞り込みもできます)。この画面は、ブラウザの印刷用です。</p>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        {cards.map(({ t, qr }) => (
          <div key={t.id} className="break-inside-avoid rounded-lg border p-3 text-center">
            <p className="text-xs">{view.event.name}</p>
            <p className="font-semibold">{view.perf.title}</p>
            <p className="text-xs">開演 {fmtDateTime(view.perf.startsAt)}</p>
            <p className="my-1 text-lg font-bold">{seatLabel(t)}</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qr} alt={`${seatLabel(t)} の QR コード`} width={160} height={160} className="mx-auto" />
          </div>
        ))}
        {cards.length === 0 && <p className="text-sm">有効な確保席はありません。</p>}
      </div>
    </div>
  )
}
