import Link from "next/link"
import { redirect } from "next/navigation"
import { requireEntry } from "@/app/[locale]/(standalone)/ticket/guard"
import { db } from "@/db"
import { listMyHolds } from "@/lib/ticket/holds"
import { ownedTickets } from "@/lib/ticket/limits"
import { getSeatLayout, getSeatStatuses, type SeatStatusCode } from "@/lib/ticket/queries"
import { SeatPicker, type PackedLayout } from "./SeatPicker"

/** 座席の位置を、通信量の少ない形にする(ID の共通の前半を外し、区画と区域は番号にする) */
function pack(layout: Awaited<ReturnType<typeof getSeatLayout>>): PackedLayout {
  const sections = [...new Set(layout.map((s) => s.section))]
  const areas = [...new Set(layout.map((s) => s.area))]
  // ID の共通の前半(例: tse_kcb-main_)
  let prefix = layout[0]?.id ?? ""
  for (const s of layout) while (!s.id.startsWith(prefix)) prefix = prefix.slice(0, -1)
  return {
    idPrefix: prefix,
    sections,
    areas,
    rows: layout.map((s) => [s.id.slice(prefix.length), sections.indexOf(s.section), s.row, s.no, s.x, s.y, s.r, s.w ? 1 : 0, areas.indexOf(s.area)]),
  }
}

/** 座席の選択。同じイベントの複数の公演を、公演のタブで切り替えながら選べる(メール認証、お名前、同意は 1 回だけ) */
export default async function SeatsPage({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const { p } = await searchParams
  // 入室、受付期間、種別、受付中の公演、入室許可、コード送信済みのメールアドレスは、1 回の問い合わせで取る(本番の関数と DB の間は往復が遅いため)
  const { sid, entry, view } = await requireEntry()
  if (!view.admitted) redirect("/ticket/wait")

  const current = view.performances.find((x) => x.id === p) ?? view.performances[0]
  // 座席の位置(サーバーが保持)、現在の公演の座席の状態、自分の仮押さえ(全公演)は、同時に取る
  const [layout, seatStatus, holds, owned] = await Promise.all([
    getSeatLayout(),
    getSeatStatuses(current.id, sid),
    listMyHolds(db, { eventId: entry.eventId, sessionId: sid }),
    // 確認済みのメールアドレスの、すでに持っているチケット(購入の制限の表示)
    view.emailVerified && view.pendingEmail ? ownedTickets(db, { eventId: entry.eventId, typeId: entry.typeId, email: view.pendingEmail }) : Promise.resolve([]),
  ])
  // 空き(a)以外の席だけを渡す(空きの席は、画面側で補う。通信量を減らす)
  const taken: Record<string, SeatStatusCode> = {}
  for (const [id, code] of Object.entries(seatStatus.statuses)) if (code !== "a") taken[id] = code

  return (
    <div className="space-y-3">
      <div className="hidden flex-wrap items-baseline justify-between gap-2 lg:flex">
        <div>
          <p className="text-sm text-muted-foreground">{view.event.name}</p>
          <h1 className="text-2xl font-bold">座席を選ぶ</h1>
        </div>
        <Link href="/ticket/select" className="inline-flex min-h-11 items-center text-base underline">公演の一覧へ戻る</Link>
      </div>
      <SeatPicker
        eventId={entry.eventId}
        eventName={view.event.name}
        performances={view.performances.map((x) => ({
          id: x.id,
          title: x.title,
          doorsAt: x.doorsAt?.toISOString() ?? null,
          startsAt: x.startsAt?.toISOString() ?? null,
          maxSeats: Math.min(x.holdSeatLimit, x.totalLimit ?? x.holdSeatLimit),
          holdMinutes: Math.round(x.holdSeconds / 60),
        }))}
        currentId={current.id}
        packed={pack(layout)}
        hiddenIds={seatStatus.hidden}
        initialTaken={taken}
        initialHolds={holds}
        resumeEmail={view.pendingEmail}
        kindLabel={view.type.name}
        priceYen={view.type.priceYen}
        limits={view.limits}
        categoryName={view.category?.name ?? null}
        initialVerified={view.emailVerified}
        initialOwned={owned}
      />
    </div>
  )
}
