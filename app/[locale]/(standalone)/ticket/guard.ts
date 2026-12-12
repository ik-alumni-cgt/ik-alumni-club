import "server-only"
import { redirect } from "next/navigation"
import { db } from "@/db"
import { getTypeEntry } from "@/lib/ticket/entry"
import { readEntry, readSessionId } from "@/lib/ticket/session"

/**
 * 入室後の画面(公演の選択、座席の選択、待合室)の入口の確認。
 * 入室の Cookie が無い、種別の受付期間外、イベントが公開中でないときは、入口(/ticket。一般販売の入口へ案内する)へ戻す(公演の内容を見せない)。
 * 受付期間は、画面を開くたびに、DB の時刻で確かめる(入室してから期間が終わった場合は、入れない)。
 */
export async function requireEntry(opts: { withAvailability?: boolean; allowNoCategory?: boolean } = {}) {
  const sid = await readSessionId()
  const entry = await readEntry()
  if (!sid || !entry) redirect("/ticket?e=session")
  const view = await getTypeEntry(db, { ...entry, sessionId: sid, withAvailability: opts.withAvailability })
  if (!view || !view.inPeriod) redirect("/ticket?e=expired")
  // 区分がある種別は、区分を選ぶまで、公演の選択と座席の選択へ進めない
  if (!opts.allowNoCategory && view.categories.length > 0 && !view.category) redirect("/ticket/category")
  return { sid, entry, view }
}
