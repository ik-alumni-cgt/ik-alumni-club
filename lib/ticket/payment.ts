import { eq, sql } from "drizzle-orm";
import { ticketPerformances } from "@/db/schemas/ticket";
import type { TicketDb, TicketTx } from "./db";

/** 予約から入金期限までの日数 */
export const PAYMENT_DUE_DAYS = 7;

/**
 * 入金期限を決める。時刻の計算は DB の now() で行う(アプリ側の時計のずれに左右されないため)。
 * - 予約から 7 日後と、公演日の前日 23:59(日本時間)の、早いほうを採用する。公演日は、開演日時(未設定なら開場)の日本時間の日付。
 * - その結果が現在時刻以前(公演の前日にはもう間に合わない)なら、公演の開場時刻(未設定なら開演)を期限にする。
 * - 公演の日時がどちらも未設定なら、7 日後。
 */
export async function computePaymentDueAt(d: TicketDb | TicketTx, performanceId: string): Promise<Date> {
  const [row] = await d
    .select({
      now: sql<string | Date>`now()`,
      sevenDays: sql<string | Date>`now() + make_interval(days => ${PAYMENT_DUE_DAYS})`,
      // 公演日(日本時間)の前日 23:59
      eve: sql<string | Date | null>`CASE WHEN COALESCE(${ticketPerformances.startsAt}, ${ticketPerformances.doorsAt}) IS NULL THEN NULL
        ELSE (date_trunc('day', COALESCE(${ticketPerformances.startsAt}, ${ticketPerformances.doorsAt}) AT TIME ZONE 'Asia/Tokyo') - interval '1 minute') AT TIME ZONE 'Asia/Tokyo' END`,
      doors: sql<string | Date | null>`COALESCE(${ticketPerformances.doorsAt}, ${ticketPerformances.startsAt})`,
    })
    .from(ticketPerformances)
    .where(eq(ticketPerformances.id, performanceId));
  if (!row) throw new Error("公演が見つかりません");
  const now = new Date(row.now);
  const sevenDays = new Date(row.sevenDays);
  if (!row.eve) return sevenDays;
  const eve = new Date(row.eve);
  const due = eve < sevenDays ? eve : sevenDays;
  if (due > now) return due;
  return row.doors ? new Date(row.doors) : sevenDays;
}
