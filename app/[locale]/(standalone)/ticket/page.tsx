import { EntryForm } from "./EntryForm"
import { db } from "@/db"
import { getEntryLanding } from "@/lib/ticket/entry"

/** 入口。パスワードを入力して入る。公演の一覧と販売スケジュールは、見せない */
export default async function TicketEntryPage({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  const { e } = await searchParams
  const landing = await getEntryLanding(db)
  return (
    <div className="mx-auto max-w-md space-y-5">
      <div>
        {landing.eventName && <p className="text-sm text-muted-foreground">{landing.eventName}</p>}
        <h1 className="text-balance text-2xl font-bold leading-snug" data-testid="entry-heading">{landing.heading}</h1>
      </div>
      {e === "expired" && <p className="rounded-lg border border-amber-600 bg-amber-50 p-3 text-base text-amber-950" role="status">受付期間が終了したか、入室の有効期限が切れました。もう一度、入口からお入りください。</p>}
      {landing.notice && <p className="whitespace-pre-wrap rounded-xl border bg-white p-4 text-base leading-relaxed" data-testid="entry-notice">{landing.notice}</p>}
      <EntryForm />
    </div>
  )
}
