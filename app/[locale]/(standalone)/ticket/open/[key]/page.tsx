import { notFound } from "next/navigation"
import { EntryReason } from "@/app/[locale]/(standalone)/ticket/EntryReason"
import { SubmitButton } from "@/app/[locale]/(standalone)/ticket/SubmitButton"
import { enterOpenAction } from "@/app/[locale]/(standalone)/ticket/actions"
import { db } from "@/db"
import { findOpenLinkType, getTypeEntry } from "@/lib/ticket/entry"

/**
 * 公開ページ(合言葉なしの種別の専用リンク)。受付期間内だけ入れる。期間外は、その種別の「期間外のメッセージ」だけを出す(公演は見せない)。
 */
export default async function OpenLinkPage({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<{ e?: string }> }) {
  const { key } = await params
  const { e } = await searchParams
  const target = await findOpenLinkType(db, key)
  if (!target) notFound()
  const view = await getTypeEntry(db, target)
  if (!view) notFound()
  if (!view.inPeriod) {
    return (
      <div className="mx-auto max-w-md space-y-4">
        <p className="whitespace-pre-wrap rounded-xl border-2 border-amber-600 bg-amber-50 p-4 text-lg font-bold leading-relaxed text-amber-950" data-testid="closed-message">{view.type.closedMessage}</p>
      </div>
    )
  }
  return (
    <div className="mx-auto max-w-md space-y-4">
      <h1 className="text-balance text-2xl font-bold leading-snug" data-testid="type-heading">{view.type.heading}</h1>
      <EntryReason e={e} />
      {view.type.guide && <p className="whitespace-pre-wrap rounded-xl border bg-white p-4 text-base leading-relaxed">{view.type.guide}</p>}
      <form action={enterOpenAction} className="rounded-xl border bg-white p-4">
        <input type="hidden" name="linkKey" value={key} />
        <p className="mb-3 text-base text-foreground">混雑時は、待合室で順番にご案内します。</p>
        <SubmitButton size="touch" className="w-full" pendingLabel="入室しています。そのままお待ちください...">お申し込みへ進む</SubmitButton>
      </form>
    </div>
  )
}
