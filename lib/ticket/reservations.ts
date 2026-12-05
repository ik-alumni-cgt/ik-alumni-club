import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { ticketEmailVerifications, ticketOrders, ticketPerformanceSeats, ticketPerformances, ticketPhases, ticketPhaseTypes, ticketReservations, ticketTickets } from "@/db/schemas/ticket";
import { newId } from "@/lib/ticket/id";
import { inTx, type Failure, type TicketDb, type TicketTx } from "./db";
import { loadReservablePhase, type PhaseFailure } from "./phases";
import { computePaymentDueAt } from "./payment";
import { AGREEMENT_VERSION, cleanApplicantName } from "./labels";
import { VERIFICATION_MAX_ATTEMPTS } from "./verification";
import { checkLimitsForConfirm, type LimitFailure } from "./limits";
import {
  hashVerificationCode,
  newReservationCode,
  normalizeEmail,
  randomToken,
  safeEqualHex,
  sha256Hex,
} from "./tokens";

const pseats = ticketPerformanceSeats;

/** 申込に含める公演と、その座席(仮押さえ済み) */
export type OrderItemInput = { performanceId: string; seatIds: string[] };

export type ConfirmResult =
  | {
      ok: true;
      orderId: string;
      /** 予約番号。申込で 1 つ */
      reservationCode: string;
      /** 予約の管理リンク用トークン(平文)。メールに入れて渡す。申込で 1 つ。DB にはハッシュだけを保存する */
      manageToken: string;
      /** 公演ごとの予約(子)とチケット */
      items: { performanceId: string; reservationId: string; tickets: { id: string; seatId: string; token: string }[] }[];
      /** 申込時点の 1 枚あたりの単価(円)。0 は無料 */
      unitPriceYen: number;
      /** 全公演の席数 */
      seatCount: number;
      /** 請求額(単価 x 全公演の席数) */
      totalYen: number;
      paymentStatus: "unpaid" | "not_required";
      /** 入金期限(含まれる公演ごとの期限の最小)。支払い不要(単価 0)は null */
      paymentDueAt: Date | null;
    }
  | PhaseFailure
  | Failure<
      | "no_seats"
      | "invalid_email"
      | "no_verification"
      | "verification_required"
      | "code_expired"
      | "code_locked"
      | "invalid_code"
      | "hold_lost"
      | "per_order_limit"
      | "total_limit"
      | "not_agreed"
      | "invalid_name"
    >
  | LimitFailure;

/**
 * 有効なチケット枚数の上限（公演ごと、メールアドレス単位）。
 * 適用する上限 = この公演でこのメールアドレスが使った種別（有効なチケットが残っている予約）と、今回の種別の、
 * 合計上限の最大値。どれかが NULL（制限なし）なら制限なし。キャンセル済みは数えない。
 */
async function ticketLimitFor(
  tx: TicketTx,
  input: { performanceId: string; email: string; currentPhaseId: string },
) {
  const used = await tx
    .selectDistinct({ phaseId: ticketReservations.phaseId })
    .from(ticketReservations)
    .innerJoin(ticketOrders, eq(ticketOrders.id, ticketReservations.orderId))
    .innerJoin(ticketTickets, eq(ticketTickets.reservationId, ticketReservations.id))
    .where(
      and(
        eq(ticketReservations.performanceId, input.performanceId),
        eq(ticketOrders.email, input.email),
        eq(ticketTickets.status, "valid"),
      ),
    );
  const phaseIds = [...new Set([input.currentPhaseId, ...used.map((u) => u.phaseId)])];
  const phases = await tx
    .select({ totalLimit: ticketPhases.totalLimit })
    .from(ticketPhases)
    .where(inArray(ticketPhases.id, phaseIds));
  const limits = phases.map((p) => p.totalLimit);
  const limit = limits.includes(null) ? null : Math.max(...(limits as number[]));

  const [{ count }] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(ticketTickets)
    .innerJoin(ticketReservations, eq(ticketReservations.id, ticketTickets.reservationId))
    .innerJoin(ticketOrders, eq(ticketOrders.id, ticketReservations.orderId))
    .where(
      and(
        eq(ticketReservations.performanceId, input.performanceId),
        eq(ticketOrders.email, input.email),
        eq(ticketTickets.status, "valid"),
      ),
    );
  return { limit, current: count };
}

/**
 * 申込の確定。複数の公演(1 つでもよい)の席を、1 つの予約番号、1 回の入力、1 つのトランザクションで確定する。
 * 認証コードの確認、全公演の仮押さえの所有確認、公演ごとの枚数上限の判定、申込(親)と公演ごとの予約(子)、チケットの作成を行う。
 * - すべての公演の仮押さえが有効で、公演ごとの枚数上限を満たすときだけ成立する。1 つでも失敗したら、全体が失敗し、認証コードは消費されない。
 * - コードを間違えたときだけ、失敗回数を記録して確定する（commit）。それ以外の失敗は、コードの消費も含めて全体を巻き戻す。
 * - 同じメールアドレスの同時の確定は、アドバイザリロックで直列にする（上限の超過を防ぐ）。
 * - 仮押さえの期限が切れていても、まだ他の人に取られていなければ（行が自分のまま）確定できる。
 * - 単価が 0 より大きい種別は、注意事項への同意(agreed)が必須。同意がなければ、認証コードを消費する前に拒否する。
 * - お名前(後援会の登録名)は必須。不正なら、認証コードを消費する前に invalid_name で拒否する。
 * - 受付の期間(種別ごとの開始、終了、公演の受付締切)は、全公演について、確定のたびに DB の now() で確かめる。
 * - 入金期限は、含まれる公演ごとの期限(予約から 7 日、または公演前日 23:59 JST)の最小。金額は 単価 x 全公演の席数。
 */
export async function confirmOrder(
  d: TicketDb,
  input: {
    eventId: string;
    typeId: string;
    /** 選んだ区分(区分がある種別は必須。申込に保存する) */
    categoryId?: string | null;
    sessionId: string;
    email: string;
    /** 認証コード。席を選ぶ前にメールアドレスを確認済み(verifyEmailCode)なら、空でよい */
    code: string;
    items: OrderItemInput[];
    agreed: boolean;
    /** 後援会に登録しているお名前(必須。無料の申込でも集める) */
    applicantName: string;
  },
): Promise<ConfirmResult> {
  const email = normalizeEmail(input.email);
  if (!email) return { ok: false, reason: "invalid_email" };
  // 同じ公演は 1 つにまとめ、公演の ID 順にそろえる(ロックの順序を、同時の申込の間で一定にして、デッドロックを防ぐ)
  const merged = new Map<string, Set<string>>();
  for (const it of input.items) {
    const set = merged.get(it.performanceId) ?? new Set<string>();
    for (const id of it.seatIds) set.add(id);
    merged.set(it.performanceId, set);
  }
  const items = [...merged.entries()]
    .map(([performanceId, set]) => ({ performanceId, seatIds: [...set] }))
    .filter((it) => it.seatIds.length > 0)
    .sort((a, b) => (a.performanceId < b.performanceId ? -1 : 1));
  if (items.length === 0) return { ok: false, reason: "no_seats" };
  const applicantName = cleanApplicantName(input.applicantName);
  if (!applicantName) return { ok: false, reason: "invalid_name" };

  return inTx<ConfirmResult>(d, async (tx) => {
    // 1. 全公演の受付期間
    const phases = [] as { performanceId: string; phaseId: string; perOrderLimit: number | null }[];
    for (const it of items) {
      const phase = await loadReservablePhase(tx, it.performanceId, { typeId: input.typeId });
      if (!phase.ok) return { ...phase, detail: { ...phase.detail, performanceId: it.performanceId } };
      if (phase.eventId !== input.eventId) return { ok: false, reason: "not_found", detail: { performanceId: it.performanceId } };
      phases.push({ performanceId: it.performanceId, phaseId: phase.phase.id, perOrderLimit: phase.phase.perOrderLimit });
    }

    // 単価と同意の確認。認証コードの確認より前に行い、同意がないときにコードを消費しない(失敗は全体を巻き戻す)
    const [type] = await tx
      .select({ priceYen: ticketPhaseTypes.priceYen })
      .from(ticketPhaseTypes)
      .where(eq(ticketPhaseTypes.id, input.typeId));
    const unitPriceYen = type?.priceYen ?? 0;
    if (unitPriceYen > 0 && !input.agreed) return { ok: false, reason: "not_agreed" };

    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`ticket-confirm:${input.eventId}:${email}`}))`);

    // 2. 認証コード(イベント単位。1 回の認証で、全公演を確定する)
    const [v] = await tx
      .select({
        id: ticketEmailVerifications.id,
        codeHash: ticketEmailVerifications.codeHash,
        attempts: ticketEmailVerifications.attempts,
        verified: sql<boolean>`${ticketEmailVerifications.verifiedAt} IS NOT NULL`,
        expired: sql<boolean>`${ticketEmailVerifications.expiresAt} <= now()`,
      })
      .from(ticketEmailVerifications)
      .where(
        and(
          eq(ticketEmailVerifications.eventId, input.eventId),
          eq(ticketEmailVerifications.sessionId, input.sessionId),
          eq(ticketEmailVerifications.email, email),
          isNull(ticketEmailVerifications.consumedAt),
        ),
      )
      .orderBy(desc(ticketEmailVerifications.createdAt))
      .limit(1)
      .for("update");
    // 確認の数字がないまま(席を選ぶ前の確認が、期限切れ、または未確認)の確定は、専用の理由で断る。席の確保は、解除しない(再認証のあとで、続きから確定できる)
    const noCode = input.code.trim() === "";
    if (!v) return { ok: false, reason: noCode ? "verification_required" : "no_verification" };
    if (v.expired) return { ok: false, reason: noCode ? "verification_required" : "code_expired" };
    if (!v.verified && noCode) return { ok: false, reason: "verification_required" };
    // 確認済み(席を選ぶ前にコードを入力済み)なら、コードの再入力は要らない
    if (!v.verified && v.attempts >= VERIFICATION_MAX_ATTEMPTS) return { ok: false, reason: "code_locked" };
    if (!v.verified && !safeEqualHex(v.codeHash, hashVerificationCode(v.id, input.code.trim()))) {
      await tx
        .update(ticketEmailVerifications)
        .set({ attempts: sql`${ticketEmailVerifications.attempts} + 1` })
        .where(eq(ticketEmailVerifications.id, v.id));
      return { ok: false, reason: "invalid_code", commit: true };
    }

    // 3. 全公演の仮押さえの所有確認（公演ごとに、行を seat_id 順にロック）
    for (const it of items) {
      const held = await tx
        .select({ seatId: pseats.seatId, status: pseats.status, holdSessionId: pseats.holdSessionId })
        .from(pseats)
        .where(and(eq(pseats.performanceId, it.performanceId), inArray(pseats.seatId, it.seatIds)))
        .orderBy(asc(pseats.seatId))
        .for("update");
      const lost = it.seatIds.filter((id) => {
        const r = held.find((h) => h.seatId === id);
        return !r || r.status !== "held" || r.holdSessionId !== input.sessionId;
      });
      if (lost.length > 0) return { ok: false, reason: "hold_lost", detail: { performanceId: it.performanceId, seatIds: lost } };
    }

    // 4a. 購入の制限(区分ごと。全公演を通算。同じメールアドレスの有効なチケットに、今回の席を足して数える)
    const lim = await checkLimitsForConfirm(tx, { eventId: input.eventId, typeId: input.typeId, categoryId: input.categoryId ?? null, email, items: items.map((it) => ({ performanceId: it.performanceId, count: it.seatIds.length })) });
    if (!lim.ok) return lim;
    // 4b. 公演ごとの枚数上限(公演ごとの受付の設定。種別の制限に加えて適用する)
    for (const it of items) {
      const ph = phases.find((p) => p.performanceId === it.performanceId)!;
      if (ph.perOrderLimit !== null && it.seatIds.length > ph.perOrderLimit) {
        return { ok: false, reason: "per_order_limit", detail: { performanceId: it.performanceId, limit: ph.perOrderLimit } };
      }
      const { limit, current } = await ticketLimitFor(tx, { performanceId: it.performanceId, email, currentPhaseId: ph.phaseId });
      if (limit !== null && current + it.seatIds.length > limit) {
        return { ok: false, reason: "total_limit", detail: { performanceId: it.performanceId, limit, current } };
      }
    }

    // 5. 申込(親)、公演ごとの予約(子)、チケットを作る
    let paymentDueAt: Date | null = null;
    if (unitPriceYen > 0) {
      for (const it of items) {
        const due = await computePaymentDueAt(tx, it.performanceId);
        if (!paymentDueAt || due < paymentDueAt) paymentDueAt = due;
      }
    }
    const orderId = newId("ticketOrder");
    const manageToken = randomToken();
    let reservationCode = newReservationCode();
    for (let attempt = 0; ; attempt++) {
      const exists = await tx.select({ id: ticketOrders.id }).from(ticketOrders).where(eq(ticketOrders.reservationCode, reservationCode));
      if (exists.length === 0) break;
      if (attempt >= 5) throw new Error("予約番号を採番できませんでした");
      reservationCode = newReservationCode();
    }
    await tx.insert(ticketOrders).values({
      id: orderId,
      eventId: input.eventId,
      email,
      categoryId: lim.categoryId,
      applicantName,
      reservationCode,
      manageTokenHash: sha256Hex(manageToken),
      unitPriceYen,
      paymentStatus: unitPriceYen > 0 ? "unpaid" : "not_required",
      // 同意の記録。有料の申込だけ(上で agreed を確認済み)。時刻は DB の now()
      agreedAt: unitPriceYen > 0 ? sql`now()` : null,
      agreementVersion: unitPriceYen > 0 ? AGREEMENT_VERSION : null,
      paymentDueAt,
    });

    const made = items.map((it) => ({
      performanceId: it.performanceId,
      reservationId: newId("ticketReservation"),
      phaseId: phases.find((p) => p.performanceId === it.performanceId)!.phaseId,
      tickets: it.seatIds.map((seatId) => ({ id: newId("ticketTicket"), seatId, token: randomToken() })),
    }));
    await tx.insert(ticketReservations).values(made.map((m) => ({ id: m.reservationId, orderId, performanceId: m.performanceId, phaseId: m.phaseId })));
    await tx.insert(ticketTickets).values(
      made.flatMap((m) =>
        m.tickets.map((t) => ({
          id: t.id,
          performanceId: m.performanceId,
          seatId: t.seatId,
          reservationId: m.reservationId,
          kind: "reservation" as const,
          token: t.token,
        })),
      ),
    );
    // 座席の在庫を、1 回の更新で「予約済み」にする(往復を減らす)
    const tuples = made.flatMap((m) => m.tickets.map((t) => sql`(${m.performanceId}, ${t.seatId}, ${t.id})`));
    await tx.execute(sql`
      UPDATE ticket_performance_seats s
         SET status = 'reserved', hold_session_id = NULL, hold_expires_at = NULL, ticket_id = v.tid, updated_at = now()
        FROM (VALUES ${sql.join(tuples, sql`, `)}) AS v(pid, sid, tid)
       WHERE s.performance_id = v.pid AND s.seat_id = v.sid`);
    await tx.update(ticketEmailVerifications).set({ consumedAt: sql`now()` }).where(eq(ticketEmailVerifications.id, v.id));

    const seatCount = items.reduce((n, it) => n + it.seatIds.length, 0);
    return {
      ok: true,
      orderId,
      reservationCode,
      manageToken,
      items: made.map((m) => ({ performanceId: m.performanceId, reservationId: m.reservationId, tickets: m.tickets })),
      unitPriceYen,
      seatCount,
      totalYen: unitPriceYen * seatCount,
      paymentStatus: unitPriceYen > 0 ? "unpaid" : "not_required",
      paymentDueAt,
    };
  });
}

export type CancelResult =
  | { ok: true; cancelledSeatIds: string[]; skippedClosed: number }
  | Failure<"not_found" | "closed" | "nothing_to_cancel" | "checked_in">;

/**
 * 予約者によるキャンセル（管理リンクから）。座席単位で、一部の座席だけも可。
 * キャンセルしたチケットは入場に使えなくなり、該当席は再び予約できる。
 * キャンセルの締切は公演ごとに守る(締切を過ぎた公演の座席は、取り消さず skippedClosed に数える。すべて過ぎていれば closed)。
 */
export async function cancelTickets(
  d: TicketDb,
  input: { manageToken: string; ticketIds?: string[] },
): Promise<CancelResult> {
  return inTx<CancelResult>(d, async (tx) => {
    const [o] = await tx
      .select({ id: ticketOrders.id })
      .from(ticketOrders)
      .where(eq(ticketOrders.manageTokenHash, sha256Hex(input.manageToken)));
    if (!o) return { ok: false, reason: "not_found" };

    const targets = await tx
      .select({
        id: ticketTickets.id,
        seatId: ticketTickets.seatId,
        checkedInAt: ticketTickets.checkedInAt,
        closed: sql<boolean>`${ticketPerformances.cancelClosesAt} IS NOT NULL AND ${ticketPerformances.cancelClosesAt} <= now()`,
      })
      .from(ticketTickets)
      .innerJoin(ticketReservations, eq(ticketReservations.id, ticketTickets.reservationId))
      .innerJoin(ticketPerformances, eq(ticketPerformances.id, ticketTickets.performanceId))
      .where(
        and(
          eq(ticketReservations.orderId, o.id),
          eq(ticketTickets.status, "valid"),
          input.ticketIds && input.ticketIds.length > 0 ? inArray(ticketTickets.id, input.ticketIds) : undefined,
        ),
      )
      .orderBy(asc(ticketTickets.id))
      .for("update", { of: ticketTickets });
    if (targets.length === 0) return { ok: false, reason: "nothing_to_cancel" };
    const open = targets.filter((t) => !t.closed);
    if (open.length === 0) return { ok: false, reason: "closed" };
    if (open.some((t) => t.checkedInAt)) return { ok: false, reason: "checked_in" };

    const ids = open.map((t) => t.id);
    await tx
      .update(ticketTickets)
      .set({ status: "cancelled", cancelledAt: sql`now()`, cancelledBy: "customer" })
      .where(inArray(ticketTickets.id, ids));
    await tx
      .update(pseats)
      .set({ status: "available", ticketId: null })
      .where(inArray(pseats.ticketId, ids));
    return { ok: true, cancelledSeatIds: open.map((t) => t.seatId), skippedClosed: targets.length - open.length };
  });
}

export type CheckInResult =
  | { ok: true; ticketId: string; seatId: string; performanceId: string }
  | Failure<"not_found" | "cancelled" | "already_checked_in" | "wrong_performance" | "unpaid">
  | (Failure<"already_checked_in"> & { detail: { checkedInAt: string } });

/**
 * 入場の記録。1 回の条件付き更新で行うため、複数の端末が同時に読み取っても、成功は 1 回だけ。
 * キャンセル済みと、入場済みのチケットは通さない。再入場は不可。
 * 申込に紐づくチケットは、入金が確認できていない(未入金)ものも通さない。管理者の確保席(申込なし)は支払い不要のため通す。
 * 入金の状態は申込で 1 つ。入金済みになれば、申込に含まれる全公演のチケットが入場できる。
 * 未入金の判定も同じ UPDATE の条件に入れるため、受付と入金の操作が競合しても、未入金のまま入場が記録されることはない。
 */
export async function checkInTicket(
  d: TicketDb,
  input: { token: string; performanceId?: string; staffUserId?: string | null },
): Promise<CheckInResult> {
  const updated = await d
    .update(ticketTickets)
    .set({ checkedInAt: sql`now()`, checkedInBy: input.staffUserId ?? null })
    .where(
      and(
        eq(ticketTickets.token, input.token),
        eq(ticketTickets.status, "valid"),
        isNull(ticketTickets.checkedInAt),
        input.performanceId ? eq(ticketTickets.performanceId, input.performanceId) : undefined,
        // UPDATE の対象テーブルの列は、テーブル名を付けて書く(サブクエリ内の列と取り違えないため)
        sql`NOT EXISTS (SELECT 1 FROM ticket_reservations r JOIN ticket_orders o ON o.id = r.order_id WHERE r.id = ticket_tickets.reservation_id AND o.payment_status = 'unpaid')`,
      ),
    )
    .returning({ id: ticketTickets.id, seatId: ticketTickets.seatId, performanceId: ticketTickets.performanceId });
  if (updated[0]) return { ok: true, ticketId: updated[0].id, seatId: updated[0].seatId, performanceId: updated[0].performanceId };

  // 失敗の理由を調べる
  const [t] = await d
    .select({
      status: ticketTickets.status,
      checkedInAt: ticketTickets.checkedInAt,
      performanceId: ticketTickets.performanceId,
      paymentStatus: ticketOrders.paymentStatus,
    })
    .from(ticketTickets)
    .leftJoin(ticketReservations, eq(ticketReservations.id, ticketTickets.reservationId))
    .leftJoin(ticketOrders, eq(ticketOrders.id, ticketReservations.orderId))
    .where(eq(ticketTickets.token, input.token));
  if (!t) return { ok: false, reason: "not_found" };
  if (t.status === "cancelled") return { ok: false, reason: "cancelled" };
  if (input.performanceId && t.performanceId !== input.performanceId) return { ok: false, reason: "wrong_performance" };
  if (!t.checkedInAt && t.paymentStatus === "unpaid") return { ok: false, reason: "unpaid" };
  return {
    ok: false,
    reason: "already_checked_in",
    detail: { checkedInAt: t.checkedInAt?.toISOString() ?? "" },
  };
}
