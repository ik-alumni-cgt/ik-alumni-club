import Link from "next/link"
import { notFound } from "next/navigation"
import { TableCard } from "@/components/ticket/table-card"
import { StatusBadge } from "@/components/ticket/status-badge"
import { db } from "@/db"
import { requireTicketAdmin } from "@/lib/ticket/auth"
import { getScheduleView } from "@/lib/ticket/admin"
import { fmtDateTime } from "@/lib/ticket/labels"

const STATE = {
  open: ["green", "受付中"],
  before: ["amber", "受付前"],
  ended: ["slate", "終了"],
  unset: ["slate", "未設定(受付不可)"],
  unavailable: ["slate", "公演が非公開、中止"],
} as const

/** 販売スケジュール: 種別 x 公演の表。開始日時、終了日時、状態を一目で見られる。ここから、各設定へ移れる */
export default async function SchedulePage({ params }: { params: Promise<{ eventId: string }> }) {
  const { org } = await requireTicketAdmin()
  const { eventId } = await params
  const rows = await getScheduleView(db, org.id, eventId)
  if (!rows) notFound()
  const types = [...new Map(rows.map((r) => [r.typeId, r])).values()]
  return (
    <div className="space-y-6">
      <TableCard title="販売スケジュール(種別 x 公演)">
        <p className="mb-3 text-sm text-muted-foreground">
          状態は、いまの時刻で判定しています(入口の判定と同じ条件です)。開始、終了日時は、各公演の「受付の設定」で変えます。受付種別の画面の文言と公開リンクは、「受付種別」で変えます。
        </p>
        <div className="space-y-6 overflow-x-auto">
          {types.map((t) => (
            <div key={t.typeId} data-testid={`schedule-${t.typeName}`}>
              <h3 className="mb-1 flex flex-wrap items-center gap-2 font-semibold">
                {t.typeName}
                <StatusBadge tone={t.hasPassphrase ? "green" : "slate"}>{t.hasPassphrase ? "合言葉あり" : "公開リンク"}</StatusBadge>
                <Link href={`/ticket-admin/${eventId}/types`} className="text-xs font-normal underline">受付種別の設定へ</Link>
              </h3>
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">公演</th><th>開始日時</th><th>終了日時</th><th>状態</th><th></th></tr></thead>
                <tbody>
                  {rows.filter((r) => r.typeId === t.typeId).map((r) => (
                    <tr key={r.phaseId} className="border-t" data-testid={`schedule-row-${r.phaseId}`}>
                      <td className="py-1.5">{r.title}</td>
                      <td>{fmtDateTime(r.startsAt)}</td>
                      <td>{r.endsAt ? fmtDateTime(r.endsAt) : "終了なし"}</td>
                      <td><StatusBadge tone={STATE[r.status][0]}>{STATE[r.status][1]}</StatusBadge></td>
                      <td><Link href={`/ticket-admin/${eventId}/performances/${r.performanceId}/phases`} className="text-xs underline">受付の設定</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
          {types.length === 0 && <p className="text-sm text-muted-foreground">公演がまだありません。</p>}
        </div>
      </TableCard>
    </div>
  )
}
