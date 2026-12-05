import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { bankFromRow } from "./payment-info"
import { ticketEvents, ticketOrders, ticketPerformanceSeats, ticketPaymentNotices, ticketPerformances, ticketPhases, ticketPhaseTypes, ticketReservations, ticketSeatLabels, ticketSeats, ticketTickets } from "@/db/schemas/ticket";
import { ticketNumber } from "./paper-ticket/qr";

export type SeatStatusCode = "a" | "m" | "h" | "r"; // 空き / 自分が仮押さえ中 / 他の人が仮押さえ中 / 予約済み

/** 座席表の状態。予約不可席は含めない（利用者に公開しない）。期限切れの仮押さえは空きとして返す */
export async function getSeatStatuses(performanceId: string, sessionId: string | null) {
  const rows = await db
    .select({
      seatId: ticketPerformanceSeats.seatId,
      code: sql<SeatStatusCode | null>`CASE
        WHEN ${ticketPerformanceSeats.status} = 'available' THEN 'a'
        WHEN ${ticketPerformanceSeats.status} = 'held' AND ${ticketPerformanceSeats.holdExpiresAt} < now() THEN 'a'
        WHEN ${ticketPerformanceSeats.status} = 'held' AND ${ticketPerformanceSeats.holdSessionId} = ${sessionId ?? ""} THEN 'm'
        WHEN ${ticketPerformanceSeats.status} = 'held' THEN 'h'
        WHEN ${ticketPerformanceSeats.status} IN ('reserved','admin_held') THEN 'r'
        ELSE NULL END`,
      holdExpiresAt: ticketPerformanceSeats.holdExpiresAt,
      mine: sql<boolean>`${ticketPerformanceSeats.status} = 'held' AND ${ticketPerformanceSeats.holdSessionId} = ${sessionId ?? ""} AND ${ticketPerformanceSeats.holdExpiresAt} >= now()`,
    })
    .from(ticketPerformanceSeats)
    .where(eq(ticketPerformanceSeats.performanceId, performanceId));
  const statuses: Record<string, SeatStatusCode> = {};
  // 予約不可席(利用者に表示しない席)。座席表の席のうち、この一覧にある席は描画しない
  const hidden: string[] = [];
  let myExpiresAt: Date | null = null;
  for (const r of rows) {
    if (!r.code) {
      hidden.push(r.seatId);
      continue;
    }
    statuses[r.seatId] = r.code;
    if (r.mine && r.holdExpiresAt && (!myExpiresAt || r.holdExpiresAt < myExpiresAt)) myExpiresAt = r.holdExpiresAt;
  }
  return { statuses, hidden, myExpiresAt: myExpiresAt?.toISOString() ?? null };
}

const layoutCache = new Map<string, Promise<SeatLayoutRow[]>>();
type SeatLayoutRow = { id: string; section: "1-2F" | "3F" | "4F"; row: number; no: number; x: number; y: number; r: number; w: boolean; area: string };

/**
 * 座席の位置（原本）。座席の位置は途中で変えない(予約済みの席と食い違うため)ので、サーバーのインスタンスごとに、最初の 1 回だけ DB から読み、以後は保持する。
 * 毎回 1,338 席を DB から取ると、遠い DB との往復と転送の分だけ、座席選択の表示が遅くなる。
 */
export function getSeatLayout(hallId = "thl_kcb-main"): Promise<SeatLayoutRow[]> {
  let cached = layoutCache.get(hallId);
  if (!cached) {
    cached = db
      .select({
        id: ticketSeats.id,
        section: ticketSeats.section,
        row: ticketSeats.rowNo,
        no: ticketSeats.seatNo,
        x: ticketSeats.x,
        y: ticketSeats.y,
        r: ticketSeats.rotation,
        w: ticketSeats.isWheelchair,
        area: ticketSeats.area,
      })
      .from(ticketSeats)
      .where(eq(ticketSeats.hallId, hallId))
      .then((rows) => {
        if (rows.length === 0) layoutCache.delete(hallId); // 取り込み前の空の結果は、保持しない
        return rows as SeatLayoutRow[];
      })
      .catch((e) => {
        layoutCache.delete(hallId);
        throw e;
      });
    layoutCache.set(hallId, cached);
  }
  return cached;
}

export async function getTicketView(token: string) {
  const [t] = await db
    .select({
      id: ticketTickets.id,
      token: ticketTickets.token,
      status: ticketTickets.status,
      kind: ticketTickets.kind,
      checkedInAt: ticketTickets.checkedInAt,
      section: ticketSeats.section,
      rowNo: ticketSeats.rowNo,
      seatNo: ticketSeats.seatNo,
      performanceTitle: ticketPerformances.title,
      doorsAt: ticketPerformances.doorsAt,
      startsAt: ticketPerformances.startsAt,
      eventName: ticketEvents.name,
      /** 予約に使った受付種別の名前(管理者が後から変えられるため、表示のたびに引く)。確保席は NULL */
      phaseName: sql<string>`${ticketPhaseTypes.name} || COALESCE(' ' || (SELECT c.name FROM ticket_phase_categories c WHERE c.id = ticket_orders.category_id), '')`,
      contactGuide: ticketEvents.contactGuide,
      paymentStatus: ticketOrders.paymentStatus,
    })
    .from(ticketTickets)
    .innerJoin(ticketSeats, eq(ticketSeats.id, ticketTickets.seatId))
    .innerJoin(ticketPerformances, eq(ticketPerformances.id, ticketTickets.performanceId))
    .innerJoin(ticketEvents, eq(ticketEvents.id, ticketPerformances.eventId))
    .leftJoin(ticketReservations, eq(ticketReservations.id, ticketTickets.reservationId))
    .leftJoin(ticketOrders, eq(ticketOrders.id, ticketReservations.orderId))
    .leftJoin(ticketPhases, eq(ticketPhases.id, ticketReservations.phaseId))
    .leftJoin(ticketPhaseTypes, eq(ticketPhaseTypes.id, ticketPhases.typeId))
    .where(eq(ticketTickets.token, token));
  return t ?? null;
}

/** 予約管理画面の材料。申込(親)と、公演ごとの予約(子)のチケット。金額は 単価 x 全公演の有効な枚数 */
export async function getReservationView(manageTokenHash: string) {
  const [o] = await db
    .select({
      id: ticketOrders.id,
      code: ticketOrders.reservationCode,
      applicantName: ticketOrders.applicantName,
      eventName: ticketEvents.name,
      unitPriceYen: ticketOrders.unitPriceYen,
      paymentStatus: ticketOrders.paymentStatus,
      paymentDueAt: ticketOrders.paymentDueAt,
      paymentGuide: ticketEvents.paymentGuide,
      bankName: ticketEvents.bankName,
      bankBranch: ticketEvents.bankBranch,
      bankAccountType: ticketEvents.bankAccountType,
      bankAccountNumber: ticketEvents.bankAccountNumber,
      bankAccountHolder: ticketEvents.bankAccountHolder,
      contactGuide: ticketEvents.contactGuide,
      overdue: sql<boolean>`${ticketOrders.paymentStatus} = 'unpaid' AND ${ticketOrders.paymentDueAt} IS NOT NULL AND ${ticketOrders.paymentDueAt} < now()`,
      /** お振込みのご連絡(お客様の申告)。なければ NULL。振込日は YYYY-MM-DD */
      noticePayerName: ticketPaymentNotices.payerName,
      noticePaidOn: ticketPaymentNotices.paidOn,
      noticeMemo: ticketPaymentNotices.memo,
      noticeUpdatedAt: ticketPaymentNotices.updatedAt,
      /** 振込日の入力の範囲(日本時間の、申込の日から、今日まで) */
      orderedOn: sql<string>`to_char(${ticketOrders.createdAt} AT TIME ZONE 'Asia/Tokyo', 'YYYY-MM-DD')`,
      today: sql<string>`to_char(now() AT TIME ZONE 'Asia/Tokyo', 'YYYY-MM-DD')`,
    })
    .from(ticketOrders)
    .innerJoin(ticketEvents, eq(ticketEvents.id, ticketOrders.eventId))
    .leftJoin(ticketPaymentNotices, eq(ticketPaymentNotices.orderId, ticketOrders.id))
    .where(eq(ticketOrders.manageTokenHash, manageTokenHash));
  if (!o) return null;
  const rows = await db
    .select({
      id: ticketTickets.id,
      token: ticketTickets.token,
      status: ticketTickets.status,
      checkedInAt: ticketTickets.checkedInAt,
      section: ticketSeats.section,
      rowNo: ticketSeats.rowNo,
      seatNo: ticketSeats.seatNo,
      performanceId: ticketPerformances.id,
      performanceTitle: ticketPerformances.title,
      sortOrder: ticketPerformances.sortOrder,
      startsAt: ticketPerformances.startsAt,
      cancelClosed: sql<boolean>`${ticketPerformances.cancelClosesAt} IS NOT NULL AND ${ticketPerformances.cancelClosesAt} <= now()`,
      phaseName: sql<string>`${ticketPhaseTypes.name} || COALESCE(' ' || (SELECT c.name FROM ticket_phase_categories c WHERE c.id = ticket_orders.category_id), '')`,
    })
    .from(ticketReservations)
    .innerJoin(ticketOrders, eq(ticketOrders.id, ticketReservations.orderId))
    .innerJoin(ticketTickets, eq(ticketTickets.reservationId, ticketReservations.id))
    .innerJoin(ticketSeats, eq(ticketSeats.id, ticketTickets.seatId))
    .innerJoin(ticketPerformances, eq(ticketPerformances.id, ticketReservations.performanceId))
    .innerJoin(ticketPhases, eq(ticketPhases.id, ticketReservations.phaseId))
    .innerJoin(ticketPhaseTypes, eq(ticketPhaseTypes.id, ticketPhases.typeId))
    .where(eq(ticketReservations.orderId, o.id))
    .orderBy(asc(ticketPerformances.sortOrder), asc(ticketPerformances.startsAt), asc(ticketSeats.rowNo), asc(ticketSeats.seatNo));
  const groups: { performanceId: string; title: string; startsAt: Date | null; cancelClosed: boolean; tickets: typeof rows }[] = [];
  for (const r of rows) {
    let g = groups.find((x) => x.performanceId === r.performanceId);
    if (!g) groups.push((g = { performanceId: r.performanceId, title: r.performanceTitle, startsAt: r.startsAt, cancelClosed: r.cancelClosed, tickets: [] }));
    g.tickets.push(r);
  }
  const validCount = rows.filter((t) => t.status === "valid").length;
  return { ...o, bank: bankFromRow(o), phaseName: rows[0]?.phaseName ?? "", groups, validCount, totalYen: o.unitPriceYen * validCount };
}

/** 予約番号からチケットを引く（QR が出せない人の代替受付）。公演を指定して、他の公演のチケットを出さない */
export async function findTicketsByReservationCode(code: string, performanceId: string) {
  return db
    .select({
      token: ticketTickets.token,
      status: ticketTickets.status,
      /** 申込の入金状態。未入金の申込のチケットは、まだ発行されていない(受付では、入場させない) */
      paymentStatus: ticketOrders.paymentStatus,
      checkedInAt: ticketTickets.checkedInAt,
      section: ticketSeats.section,
      rowNo: ticketSeats.rowNo,
      seatNo: ticketSeats.seatNo,
      phaseName: sql<string>`${ticketPhaseTypes.name} || COALESCE(' ' || (SELECT c.name FROM ticket_phase_categories c WHERE c.id = ticket_orders.category_id), '')`,
    })
    .from(ticketOrders)
    .innerJoin(ticketReservations, eq(ticketReservations.orderId, ticketOrders.id))
    .innerJoin(ticketTickets, eq(ticketTickets.reservationId, ticketReservations.id))
    .innerJoin(ticketSeats, eq(ticketSeats.id, ticketTickets.seatId))
    .innerJoin(ticketPhases, eq(ticketPhases.id, ticketReservations.phaseId))
    .innerJoin(ticketPhaseTypes, eq(ticketPhaseTypes.id, ticketPhases.typeId))
    .where(and(eq(ticketOrders.reservationCode, code.trim().toUpperCase()), eq(ticketTickets.performanceId, performanceId)))
    .orderBy(asc(ticketSeats.rowNo), asc(ticketSeats.seatNo));
}

/**
 * 確保席の予約番号(紙のチケットに印字した数字 8 桁)からチケットを引く(QR が読めないときの代替受付)。
 * 番号は DB に持たないため、指定の公演の確保席を読んで、トークンから計算して照らし合わせる。取り消し済みも返す(受付で、状態を表示する)。
 */
export async function findAdminTicketsByNumber(number: string, performanceId: string) {
  const rows = await db
    .select({
      token: ticketTickets.token,
      status: ticketTickets.status,
      checkedInAt: ticketTickets.checkedInAt,
      section: ticketSeats.section,
      rowNo: ticketSeats.rowNo,
      seatNo: ticketSeats.seatNo,
      labelName: ticketSeatLabels.name,
    })
    .from(ticketTickets)
    .innerJoin(ticketSeats, eq(ticketSeats.id, ticketTickets.seatId))
    .leftJoin(ticketSeatLabels, eq(ticketSeatLabels.id, ticketTickets.labelId))
    .where(and(eq(ticketTickets.performanceId, performanceId), eq(ticketTickets.kind, "admin")))
    .orderBy(asc(ticketSeats.rowNo), asc(ticketSeats.seatNo));
  const target = number.trim();
  return rows
    .filter((r) => ticketNumber(r.token) === target)
    .map(({ labelName, ...r }) => ({ ...r, paymentStatus: null, phaseName: labelName ? `確保席 ${labelName}` : "確保席" }));
}
