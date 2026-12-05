import { notFound } from "next/navigation"
import { TableCard } from "@/components/ticket/table-card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { db } from "@/db"
import { requireTicketAdmin } from "@/lib/ticket/auth"
import { getPerformanceAdminView } from "@/lib/ticket/admin"
import { toLocalInput } from "@/lib/ticket/labels"
import { updatePhasesAction } from "@/app/[locale]/(standalone)/ticket-admin/(console)/actions"
import { Flash } from "@/app/[locale]/(standalone)/ticket-admin/(console)/Flash"

export default async function PhasesPage({ params, searchParams }: { params: Promise<{ eventId: string; performanceId: string }>; searchParams: Promise<{ msg?: string }> }) {
  const { org } = await requireTicketAdmin()
  const { eventId, performanceId } = await params
  const { msg } = await searchParams
  const view = await getPerformanceAdminView(db, org.id, performanceId)
  if (!view || view.event.id !== eventId) notFound()
  const { phases, event } = view
  const dt = (v: Date | null) => toLocalInput(v)

  return (
    <div className="space-y-6">
      <Flash msg={msg} />
      <TableCard title="受付の設定(先行受付)">
        <p className="mb-3 text-sm text-muted-foreground">
          開始日時が空欄の種別は、受付できません。終了日時を過ぎると、その種別は受付できなくなります(空欄は、公演の予約受付の締切まで)。変更は、すぐ入口の判定に反映されます。座席は全種別で共通で、先行受付は、共通の座席を早く選べる仕組みです。枚数の上限は、空欄で制限なしです。
          1 人あたりの合計は、同じメールアドレスで使った種別のうち、最も多い上限が適用されます。種別の追加、名前の変更、合言葉は、イベントの「受付種別」で行います。
        </p>
        {event.status === "closed" ? (
          <p className="text-sm text-muted-foreground">イベントは終了しているため、変更できません。</p>
        ) : (
          <form action={updatePhasesAction} className="space-y-3">
            <input type="hidden" name="eventId" value={eventId} /><input type="hidden" name="performanceId" value={performanceId} />
            {phases.map((p) => (
              <div key={p.id} className="grid items-end gap-3 rounded-lg border p-3 sm:grid-cols-[140px_1fr_1fr_110px_110px]" data-testid={`phase-${p.name}`}>
                <input type="hidden" name="phaseId" value={p.id} />
                <p className="font-medium">{p.name}</p>
                <div className="space-y-1"><Label htmlFor={`${p.id}-startsAt`}>開始日時(日本時間)</Label><Input id={`${p.id}-startsAt`} name={`${p.id}-startsAt`} type="datetime-local" defaultValue={dt(p.startsAt)} /></div>
                <div className="space-y-1"><Label htmlFor={`${p.id}-endsAt`}>終了日時(空欄は終了なし)</Label><Input id={`${p.id}-endsAt`} name={`${p.id}-endsAt`} type="datetime-local" defaultValue={dt(p.endsAt)} /></div>
                <div className="space-y-1"><Label htmlFor={`${p.id}-perOrder`}>1 回の上限</Label><Input id={`${p.id}-perOrder`} name={`${p.id}-perOrder`} type="number" min={1} defaultValue={p.perOrderLimit ?? ""} /></div>
                <div className="space-y-1"><Label htmlFor={`${p.id}-total`}>公演の合計上限</Label><Input id={`${p.id}-total`} name={`${p.id}-total`} type="number" min={1} defaultValue={p.totalLimit ?? ""} /></div>
              </div>
            ))}
            <Button type="submit">受付の設定を保存</Button>
          </form>
        )}
      </TableCard>
    </div>
  )
}
