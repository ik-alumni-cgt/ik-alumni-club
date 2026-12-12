import { redirect } from "next/navigation"
import { EntryReason } from "./EntryReason"
import { db } from "@/db"
import { DEFAULT_WAIT_NOTICE, getEntryLanding, listOpenLinkKeys } from "@/lib/ticket/entry"

/**
 * 入口。公開中の一般販売が 1 件なら、その入口(/ticket/open/<キー>)へ案内する。合言葉の入力欄は出さない。
 * 0 件または複数件のときは、案内だけを出す。入室後の画面から戻された理由(?e=)は、行き先へ引き継ぐ。
 */
export default async function TicketEntryPage({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  const { e } = await searchParams
  const keys = await listOpenLinkKeys(db)
  if (keys.length === 1) redirect(`/ticket/open/${keys[0]}${e === "session" || e === "expired" ? `?e=${e}` : ""}`)
  const landing = await getEntryLanding(db)
  return (
    <div className="mx-auto max-w-md space-y-5">
      <div>
        {landing.eventName && <p className="text-sm text-muted-foreground">{landing.eventName}</p>}
        <h1 className="text-balance text-2xl font-bold leading-snug" data-testid="entry-heading">{landing.heading}</h1>
      </div>
      <EntryReason e={e} />
      <p className="rounded-xl border bg-white p-4 text-base leading-relaxed" data-testid="entry-notice">
        {landing.hasOpenEvent ? "お申し込みは、ご案内に記載のリンクからお入りください。" : DEFAULT_WAIT_NOTICE}
      </p>
    </div>
  )
}
