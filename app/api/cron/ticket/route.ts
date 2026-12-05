import { timingSafeEqual } from "node:crypto"
import { NextResponse } from "next/server"
import { and, lt, sql } from "drizzle-orm"
import { db } from "@/db"
import { ticketAttempts, ticketEmailVerifications, ticketWaitingEntries } from "@/db/schemas/ticket";
import { sendDueReminders } from "@/lib/ticket/admin"
import { sweepExpiredHolds } from "@/lib/ticket/holds"

export const dynamic = "force-dynamic"
export const maxDuration = 300

/**
 * チケットの定期処理(Vercel Cron。vercel.json で毎日 01:00 UTC = 日本時間 10:00 に実行)。
 * - 前日リマインド: 開演が日本時間で明日の公演の予約者へ送る(同じ予約には 1 回だけ)。
 * - 期限切れの仮押さえを空きに戻す(取得の判定は遅延評価なので、掃除が遅れても予約はできる)。
 * - 期限切れの認証コード、古い試行記録、終わった待合室の記録を削除する。
 * 呼び出しには、環境変数 CRON_SECRET と同じ値の Authorization: Bearer が必要(Vercel Cron は、CRON_SECRET を設定すると自動で付ける)。
 */
function authorized(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret) return false
  const given = Buffer.from(request.headers.get("authorization") ?? "")
  const expected = Buffer.from(`Bearer ${secret}`)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

export async function GET(request: Request) {
  if (!authorized(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  const reminders = await sendDueReminders(db)
  const sweptHolds = await sweepExpiredHolds(db)
  const verifications = await db
    .delete(ticketEmailVerifications)
    .where(lt(ticketEmailVerifications.expiresAt, sql`now() - interval '1 day'`))
    .returning({ id: ticketEmailVerifications.id })
  const attempts = await db
    .delete(ticketAttempts)
    .where(lt(ticketAttempts.createdAt, sql`now() - interval '1 day'`))
    .returning({ id: ticketAttempts.id })
  const waiting = await db
    .delete(ticketWaitingEntries)
    .where(and(sql`${ticketWaitingEntries.status} IN ('expired','done')`, lt(ticketWaitingEntries.lastSeenAt, sql`now() - interval '1 hour'`)))
    .returning({ id: ticketWaitingEntries.id })

  return NextResponse.json({
    reminders,
    sweptHolds,
    deleted: { verifications: verifications.length, attempts: attempts.length, waiting: waiting.length },
  })
}
