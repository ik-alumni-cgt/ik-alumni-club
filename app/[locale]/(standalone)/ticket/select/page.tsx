import Link from "next/link"
import { redirect } from "next/navigation"
import { requireEntry } from "@/app/[locale]/(standalone)/ticket/guard"
import { availabilityLabel } from "@/lib/ticket/entry"
import { describeLimits, fmtShortDate, fmtTime, fmtYen } from "@/lib/ticket/labels"

/** 入室後の画面(種別向け)。その種別で、いま受付中の公演だけを出す(受付前、終了の公演と、その日付は出さない) */
export default async function SelectPage() {
  const { view } = await requireEntry({ withAvailability: true })
  if (!view.admitted) redirect("/ticket/wait")
  const { type, performances } = view
  return (
    <div className="mx-auto max-w-xl space-y-5">
      <div>
        <p className="text-sm text-muted-foreground">{view.event.name}</p>
        <h1 className="text-balance text-2xl font-bold leading-snug" data-testid="type-heading">{type.heading}</h1>
      </div>
      {view.categories.length > 0 && view.category && (
        <p className="rounded-xl border bg-white p-3 text-base" data-testid="category-info">
          ご利用区分: <span className="font-bold">{view.category.name}</span>
          <Link href="/ticket/category" className="ml-3 inline-flex min-h-11 items-center text-base underline">区分を変える</Link>
        </p>
      )}
      <ul className="space-y-3">
        {performances.map((p) => (
          <li key={p.id} className="rounded-xl border bg-white p-4" data-testid={`perf-${p.id}`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-xl font-bold">{fmtShortDate(p.startsAt)}</p>
                <h2 className="text-base font-bold">{p.title}</h2>
              </div>
              <span className="rounded-full border-2 border-border px-3 py-0.5 text-sm font-bold text-foreground" data-testid="availability">残席: {availabilityLabel(p.available)}</span>
            </div>
            <p className="mt-1 text-base text-foreground">開場 {fmtTime(p.doorsAt)} / 開演 {fmtTime(p.startsAt)}</p>
            {p.description && <p className="mt-1 text-base text-foreground">{p.description}</p>}
            <Link href={`/ticket/seats?p=${p.id}`} className="mt-3 flex h-12 w-full items-center justify-center rounded-lg bg-foreground text-base font-bold text-white">この公演の席を選ぶ</Link>
          </li>
        ))}
      </ul>
      <details open className="rounded-xl border bg-white p-4" data-testid="conditions">
        <summary className="flex min-h-11 cursor-pointer items-center text-base font-bold">お申し込みの条件</summary>
        <div className="mt-2 space-y-2 text-base leading-relaxed">
          <p className="text-foreground" data-testid="limits-info">
            申込の制限: {describeLimits(view.limits).join(" / ")}
            <span className="block text-sm text-muted-foreground">同じメールアドレスで申し込んだ、有効なチケットを、全公演を通算して数えます(キャンセルしたチケットは数えません)。</span>
          </p>
          {type.guide && <p className="whitespace-pre-wrap" data-testid="type-guide">{type.guide}</p>}
          <p>
            料金: <span className="font-bold">{type.priceYen > 0 ? `${fmtYen(type.priceYen)} / 1 席(銀行振込)` : "無料"}</span>(全席指定)。
            {view.limits.performances !== 1 && `複数の公演を、1 回の入力、1 つの予約番号${type.priceYen > 0 ? "、1 回の振込" : ""}で、まとめて申し込めます。`}
          </p>
        </div>
      </details>
    </div>
  )
}
