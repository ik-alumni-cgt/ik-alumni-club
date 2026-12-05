import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { ticketEvents, ticketHalls, ticketPerformances, ticketSeatLabels, ticketSeats, ticketTickets } from "@/db/schemas/ticket";
import { TICKET_ORG } from "../org";
import { ownedPerformance } from "../admin";
import type { TicketDb } from "../db";
import { seatLabel } from "../labels";
import { ticketOrigin } from "../mail";
import { ticketNumber } from "./qr";
import { PAPER_MAX_TICKETS } from "./render";
import type { PaperTicketData } from "./types";

/** PDF にする範囲。selected = 選んだ席、label = ラベルで絞った全部(labelId が null は、ラベル未指定の席)、all = 公演の確保席の全部 */
export type PaperScope = { kind: "selected"; ticketIds: string[] } | { kind: "label"; labelId: string | null } | { kind: "all" };

export type PaperLoad =
  | {
      ok: true;
      eventName: string;
      performanceTitle: string;
      startsAt: Date | null;
      /** テンプレートを選ぶための団体の slug */
      orgSlug: string;
      /** ラベルで絞ったときのラベル名(監査ログとファイル名に使う) */
      labelName: string | null;
      /** 取り消し済みを除いた(または含めた)ことで、実際に載せる席 */
      items: PaperTicketData[];
    }
  | { ok: false; reason: "not_found" | "empty" | "too_many"; count?: number };

/**
 * 紙のチケット(PDF)に載せる確保席を、DB から集める。管理者の団体で絞る(他の団体の公演とチケットは、取得できない)。
 * 対象は、この公演の管理者の確保席(kind = admin)だけ。取り消し済みは、includeCancelled のときだけ含める(その場合は、斜線と「無効」が入る)。
 * 並び順: ラベルの並び順(未指定は最後)、区画、列、番号。トークンは、QR の URL と短い識別子にだけ使い、戻り値の中身としては、そのまま渡さない。
 */
export async function loadPaperTickets(d: TicketDb, orgId: string, performanceId: string, scope: PaperScope, opts: { includeCancelled?: boolean } = {}): Promise<PaperLoad> {
  const row = await ownedPerformance(d, orgId, performanceId);
  if (!row) return { ok: false, reason: "not_found" };
  const [hall] = await d.select({ name: ticketHalls.name }).from(ticketHalls).where(eq(ticketHalls.id, row.event.hallId));

  let labelName: string | null = null;
  if (scope.kind === "label" && scope.labelId) {
    // 他のイベントのラベルは使えない
    const [l] = await d.select({ name: ticketSeatLabels.name }).from(ticketSeatLabels).where(and(eq(ticketSeatLabels.id, scope.labelId), eq(ticketSeatLabels.eventId, row.event.id)));
    if (!l) return { ok: false, reason: "not_found" };
    labelName = l.name;
  }

  const where = and(
    eq(ticketTickets.performanceId, performanceId),
    eq(ticketTickets.kind, "admin"),
    opts.includeCancelled ? undefined : eq(ticketTickets.status, "valid"),
    scope.kind === "selected" ? inArray(ticketTickets.id, scope.ticketIds.length ? scope.ticketIds : [""]) : undefined,
    scope.kind === "label" ? (scope.labelId ? eq(ticketTickets.labelId, scope.labelId) : sql`${ticketTickets.labelId} IS NULL`) : undefined,
  );
  const [{ n }] = await d.select({ n: sql<number>`count(*)::int` }).from(ticketTickets).where(where);
  if (n === 0) return { ok: false, reason: "empty" };
  if (n > PAPER_MAX_TICKETS) return { ok: false, reason: "too_many", count: n };

  const rows = await d
    .select({
      token: ticketTickets.token,
      status: ticketTickets.status,
      labelName: ticketSeatLabels.name,
      labelOrder: ticketSeatLabels.sortOrder,
      section: ticketSeats.section,
      rowNo: ticketSeats.rowNo,
      seatNo: ticketSeats.seatNo,
    })
    .from(ticketTickets)
    .innerJoin(ticketSeats, eq(ticketSeats.id, ticketTickets.seatId))
    .leftJoin(ticketSeatLabels, eq(ticketSeatLabels.id, ticketTickets.labelId))
    .where(where)
    .orderBy(sql`${ticketSeatLabels.sortOrder} ASC NULLS LAST`, asc(ticketSeats.section), asc(ticketSeats.rowNo), asc(ticketSeats.seatNo));

  const origin = ticketOrigin();
  const items: PaperTicketData[] = rows.map((r) => ({
    eventName: row.event.name,
    performanceTitle: row.perf.title,
    doorsAt: row.perf.doorsAt,
    startsAt: row.perf.startsAt,
    venueName: hall?.name ?? "柏市民文化会館 大ホール",
    seatText: seatLabel(r),
    labelName: r.labelName,
    ticketNumber: ticketNumber(r.token),
    url: `${origin}/ticket/t/${r.token}`,
    cancelled: r.status === "cancelled",
  }));
  return { ok: true, eventName: row.event.name, performanceTitle: row.perf.title, startsAt: row.perf.startsAt, orgSlug: TICKET_ORG.slug, labelName, items };
}

/** イベントの公演ごとの、確保席の数(有効、取り消し済み)。管理画面の一覧用。団体で絞る */
export async function adminTicketCounts(d: TicketDb, orgId: string, eventId: string) {
  const rows = await d
    .select({ performanceId: ticketTickets.performanceId, status: ticketTickets.status, n: sql<number>`count(*)::int` })
    .from(ticketTickets)
    .innerJoin(ticketPerformances, eq(ticketPerformances.id, ticketTickets.performanceId))
    .innerJoin(ticketEvents, eq(ticketEvents.id, ticketPerformances.eventId))
    .where(and(eq(ticketEvents.id, eventId), eq(ticketEvents.orgId, orgId), eq(ticketTickets.kind, "admin")))
    .groupBy(ticketTickets.performanceId, ticketTickets.status);
  const out = new Map<string, { valid: number; cancelled: number }>();
  for (const r of rows) {
    const c = out.get(r.performanceId) ?? { valid: 0, cancelled: 0 };
    c[r.status] += r.n;
    out.set(r.performanceId, c);
  }
  return out;
}
