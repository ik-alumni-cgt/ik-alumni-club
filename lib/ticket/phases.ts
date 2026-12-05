import { and, eq, sql, type SQL } from "drizzle-orm";
import { ticketEvents, ticketPerformances, ticketPhases } from "@/db/schemas/ticket";
import type { Failure, TicketDb, TicketTx } from "./db";

type Phase = typeof ticketPhases.$inferSelect;
type Performance = typeof ticketPerformances.$inferSelect;

export type PhaseFailure = Failure<
  "not_found" | "event_closed" | "performance_unavailable" | "not_open" | "phase_ended" | "reservation_closed"
>;

/** 受付種別の指定。公演ごとの設定の行(phaseId)、または、イベントの受付種別(typeId。その公演の行を引く) */
export type PhaseRef = { phaseId: string } | { typeId: string };

/**
 * 受付中の条件(SQL)。イベントが公開中、公演が公開中、受付の開始日時が設定済みで now() 以降、
 * 終了日時が空または now() 未満、かつ公演の受付締切より前。時刻の比較は、DB の now() で行う
 * (アプリ側の時計のずれと、サーバーレスの実行場所の違いに左右されないため)。
 * 生の SQL の中で使うときは、テーブルの別名 e(イベント)、p(公演)、ph(公演ごとの受付の設定)を使う。
 */
export const RESERVABLE_NOW_RAW = `e.status = 'open' AND p.status = 'published'
  AND ph.starts_at IS NOT NULL AND ph.starts_at <= now()
  AND (ph.ends_at IS NULL OR ph.ends_at > now())
  AND (p.reservation_closes_at IS NULL OR p.reservation_closes_at > now())`;

/**
 * 受付種別が、いま予約を受け付けているかを確かめる。
 * 失敗の理由は、受付前(not_open)、受付の終了日時を過ぎた(phase_ended)、公演の受付締切を過ぎた(reservation_closed)を区別する。
 */
export async function loadReservablePhase(
  d: TicketDb | TicketTx,
  performanceId: string,
  ref: PhaseRef,
): Promise<{ ok: true; phase: Phase; performance: Performance; eventId: string } | PhaseFailure> {
  const byRef: SQL = "phaseId" in ref ? eq(ticketPhases.id, ref.phaseId) : eq(ticketPhases.typeId, ref.typeId);
  const [row] = await d
    .select({
      phase: ticketPhases,
      performance: ticketPerformances,
      eventStatus: ticketEvents.status,
      started: sql<boolean>`${ticketPhases.startsAt} IS NOT NULL AND ${ticketPhases.startsAt} <= now()`,
      ended: sql<boolean>`${ticketPhases.endsAt} IS NOT NULL AND ${ticketPhases.endsAt} <= now()`,
      closed: sql<boolean>`${ticketPerformances.reservationClosesAt} IS NOT NULL AND ${ticketPerformances.reservationClosesAt} <= now()`,
    })
    .from(ticketPhases)
    .innerJoin(ticketPerformances, eq(ticketPerformances.id, ticketPhases.performanceId))
    .innerJoin(ticketEvents, eq(ticketEvents.id, ticketPerformances.eventId))
    .where(and(byRef, eq(ticketPhases.performanceId, performanceId)));

  if (!row) return { ok: false, reason: "not_found" };
  if (row.eventStatus !== "open") return { ok: false, reason: "event_closed" };
  if (row.performance.status !== "published") return { ok: false, reason: "performance_unavailable" };
  if (!row.started) return { ok: false, reason: "not_open" };
  if (row.ended) return { ok: false, reason: "phase_ended" };
  if (row.closed) return { ok: false, reason: "reservation_closed" };
  return { ok: true, phase: row.phase, performance: row.performance, eventId: row.performance.eventId };
}
