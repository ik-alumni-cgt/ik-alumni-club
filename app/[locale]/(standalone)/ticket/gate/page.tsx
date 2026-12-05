import { listGatePerformances, requireGate } from "@/lib/ticket/gate-auth"
import { GateClient } from "./GateClient"

/** 受付。受付スタッフまたは団体の管理者のログインが必要。自分の団体のイベントの公演だけが選べる */
export default async function GatePage() {
  const viewer = await requireGate()
  const performances = await listGatePerformances(viewer)
  return (
    <div className="space-y-4">
      <h1 className="sr-only">入場受付</h1>
      {performances.length === 0 ? (
        <p className="text-center text-sm text-muted-foreground">受付できる公演がありません(公開中の公演がありません)。</p>
      ) : (
        <GateClient performances={performances.map((p) => ({ id: p.id, title: p.title, eventName: p.eventName, startsAt: p.startsAt?.toISOString() ?? null }))} userName={viewer.name} />
      )}
    </div>
  )
}
