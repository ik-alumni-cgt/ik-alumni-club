import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import { ticketPerformanceSeats } from "@/db/schemas/ticket";
import { inTx, type Failure, type TicketDb } from "./db";
import { loadReservablePhase, type PhaseFailure, type PhaseRef } from "./phases";
import { checkLimitsForHold, loadLimits, type LimitFailure } from "./limits";

const seats = ticketPerformanceSeats;

export type HoldResult =
  | { ok: true; seatIds: string[]; expiresAt: Date; releasedOthers: number }
  | PhaseFailure
  | Failure<"no_seats" | "unavailable" | "limit">
  | LimitFailure;

/**
 * 座席の仮押さえ。希望の席がすべて取れたときだけ成功し、1 席でも取れなければ全体を巻き戻す。
 * - 席の行を seat_id 順にロックしてから更新する（複数人が重なる席を同時に取っても、デッドロックしない）。
 * - 自分がすでに押さえている席は、期限を延ばさない（再実行で無限に押さえ続けられないようにする）。
 * - 1 セッションの同時の仮押さえ数は、min(公演の上限, 種別の合計上限) まで。
 * 期限切れの仮押さえは、空きと同じ扱いで取れる（遅延評価。Cron の遅れに左右されない）。
 * 仮押さえは公演ごと(複数の公演を同時に申し込むときも、公演ごとに 10 分)。受付の期間は、押さえるたびに確かめる。
 */
export async function holdSeats(
  d: TicketDb,
  input: { performanceId: string; sessionId: string; seatIds: string[]; categoryId?: string | null } & PhaseRef,
): Promise<HoldResult> {
  const seatIds = [...new Set(input.seatIds)];
  if (seatIds.length === 0) return { ok: false, reason: "no_seats" };

  return inTx<HoldResult>(d, async (tx) => {
    const phase = await loadReservablePhase(tx, input.performanceId, "phaseId" in input ? { phaseId: input.phaseId } : { typeId: input.typeId });
    if (!phase.ok) return phase;
    const { performance, phase: ph } = phase;

    // 同じセッションの同時操作を直列にする（上限の数え間違いを防ぐ）
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"ticket-hold:" + input.sessionId}))`);

    const rows = await tx
      .select({
        seatId: seats.seatId,
        status: seats.status,
        holdSessionId: seats.holdSessionId,
        expired: sql<boolean>`${seats.holdExpiresAt} IS NOT NULL AND ${seats.holdExpiresAt} < now()`,
      })
      .from(seats)
      .where(and(eq(seats.performanceId, input.performanceId), inArray(seats.seatId, seatIds)))
      .orderBy(asc(seats.seatId))
      .for("update");

    const byId = new Map(rows.map((r) => [r.seatId, r]));
    const unavailable = seatIds.filter((id) => {
      const r = byId.get(id);
      if (!r) return true;
      return !(r.status === "available" || (r.status === "held" && (r.expired || r.holdSessionId === input.sessionId)));
    });
    if (unavailable.length > 0) return { ok: false, reason: "unavailable", detail: { seatIds: unavailable } };

    const [{ count }] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(seats)
      .where(
        and(
          eq(seats.performanceId, input.performanceId),
          eq(seats.status, "held"),
          eq(seats.holdSessionId, input.sessionId),
          sql`${seats.holdExpiresAt} >= now()`,
          sql`${seats.seatId} NOT IN (${sql.join(seatIds.map((id) => sql`${id}`), sql`, `)})`,
        ),
      );
    // 1 公演しか取れない区分(選べる公演数の上限が 1)では、別の公演の席を押さえるとき、すでに確保している他の公演の席を、先に解除する
    // (同じトランザクションの中で行うため、あとの判定や仮押さえが失敗したら、解除も巻き戻り、元の確保が残る)。
    // すでに持っている(確定済みの)チケットは解除しない。それが別の公演にあれば、下の制限の判定で断られる。
    let releasedOthers = 0;
    const lim0 = await loadLimits(tx, { typeId: ph.typeId, categoryId: input.categoryId ?? null });
    if (lim0.ok && lim0.limits.performances === 1) {
      const freed = await tx.execute<{ seat_id: string }>(sql`
        UPDATE ticket_performance_seats s
           SET status = 'available', hold_session_id = NULL, hold_expires_at = NULL
          FROM ticket_performances p
         WHERE p.id = s.performance_id AND p.event_id = ${performance.eventId}
           AND s.performance_id <> ${input.performanceId}
           AND s.status = 'held' AND s.hold_session_id = ${input.sessionId}
        RETURNING s.seat_id`);
      releasedOthers = freed.length;
    }
    // 購入の制限(区分ごと。全公演を通算し、同じメールアドレスの有効なチケットと、このセッションの確保中の席を数える)。確定のときにも、もう一度判定する
    const lim = await checkLimitsForHold(tx, { eventId: performance.eventId, typeId: ph.typeId, categoryId: input.categoryId ?? null, sessionId: input.sessionId, performanceId: input.performanceId, seatIds });
    if (!lim.ok) return lim;
    const cap = Math.min(performance.holdSeatLimit, ph.totalLimit ?? Number.MAX_SAFE_INTEGER);
    if (count + seatIds.length > cap) return { ok: false, reason: "limit", detail: { cap, current: count } };

    const updated = await tx
      .update(seats)
      .set({
        status: "held",
        holdSessionId: input.sessionId,
        holdExpiresAt: sql`CASE
          WHEN ${seats.status} = 'held' AND ${seats.holdSessionId} = ${input.sessionId} AND ${seats.holdExpiresAt} >= now()
          THEN ${seats.holdExpiresAt}
          ELSE now() + make_interval(secs => ${performance.holdSeconds})
        END`,
      })
      .where(and(eq(seats.performanceId, input.performanceId), inArray(seats.seatId, seatIds)))
      .returning({ expiresAt: seats.holdExpiresAt });

    const expiresAt = updated.map((u) => u.expiresAt!).reduce((a, b) => (a < b ? a : b));
    return { ok: true, seatIds, expiresAt, releasedOthers };
  });
}

/** 自分の仮押さえを解放する。seatIds を省略すると、この公演で自分が押さえている席をすべて解放する */
export async function releaseHolds(
  d: TicketDb,
  input: { performanceId: string; sessionId: string; seatIds?: string[] },
) {
  const released = await d
    .update(seats)
    .set({ status: "available", holdSessionId: null, holdExpiresAt: null })
    .where(
      and(
        eq(seats.performanceId, input.performanceId),
        eq(seats.status, "held"),
        eq(seats.holdSessionId, input.sessionId),
        input.seatIds && input.seatIds.length > 0 ? inArray(seats.seatId, input.seatIds) : undefined,
      ),
    )
    .returning({ seatId: seats.seatId });
  return released.length;
}

/** 期限切れの仮押さえを空きに戻す（Cron 用）。取得の判定は遅延評価なので、これが遅れても予約はできる */
export async function sweepExpiredHolds(d: TicketDb) {
  const rows = await d
    .update(seats)
    .set({ status: "available", holdSessionId: null, holdExpiresAt: null })
    .where(and(eq(seats.status, "held"), ne(seats.holdSessionId, ""), sql`${seats.holdExpiresAt} < now()`))
    .returning({ id: seats.id });
  return rows.length;
}

/** このセッションの、有効な(期限内の)仮押さえの一覧。イベントの全公演ぶん(複数の公演の申込で、画面に全公演の席を出すため) */
export async function listMyHolds(d: TicketDb, input: { eventId: string; sessionId: string }) {
  const rows = await d.execute<{ performance_id: string; seat_id: string; expires_at: string | Date }>(sql`
    SELECT s.performance_id, s.seat_id, s.hold_expires_at AS expires_at
      FROM ticket_performance_seats s JOIN ticket_performances p ON p.id = s.performance_id
     WHERE p.event_id = ${input.eventId} AND s.status = 'held' AND s.hold_session_id = ${input.sessionId} AND s.hold_expires_at >= now()`);
  return rows.map((r) => ({ performanceId: r.performance_id, seatId: r.seat_id, expiresAt: new Date(r.expires_at).toISOString() }));
}
