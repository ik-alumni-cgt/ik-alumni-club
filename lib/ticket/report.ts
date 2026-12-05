import { and, asc, eq, sql } from "drizzle-orm";
import { ticketPerformanceSeats, ticketPerformances } from "@/db/schemas/ticket";
import { ownedEvent } from "./admin";
import type { TicketDb } from "./db";
import { fmtShortDate, fmtTime } from "./labels";

/**
 * 売れ行きのレポート(公演ごとの席数の集計)。読み取りだけ。お名前、メールアドレス、予約番号は、取得も表示もしない。
 * 数は、いまの時点のもの。取り消し済みのチケットは数えない。
 */

export type SalesCounts = {
  /** 公演の全座席 */
  total: number;
  /** 空き(期限切れの仮押さえを含む) */
  available: number;
  /** 手続き中(期限内の仮押さえ) */
  held: number;
  /** 管理者の確保席 */
  adminHeld: number;
  blocked: number;
  /** お客様の申込の席 = paid + unpaid + free */
  paid: number;
  unpaid: number;
  free: number;
  /** 申込の席のうち、直近 24 時間に申し込まれたもの */
  recent: number;
  /** 入金済みと未入金の金額(申込時の単価 x 有効な席) */
  paidYen: number;
  unpaidYen: number;
};

export type SalesPerformance = SalesCounts & {
  performanceId: string;
  title: string;
  startsAt: Date | null;
  status: "draft" | "published" | "cancelled";
  /** どれかの受付種別で、受付の開始日時を過ぎている */
  opened: boolean;
  /** 申込日ごとの席数(日付の範囲は、全公演の合計と同じ) */
  daily: SalesDay[];
  /** 受付種別(区分があれば区分まで)ごとの申込の席 */
  byType: { name: string; seats: number }[];
};

/** 申込日(日本時間の YYYY-MM-DD)ごとの席数。入金の状態は、いまの状態 */
export type SalesDay = { date: string; paid: number; unpaid: number; free: number };

export type SalesReport = { eventName: string; closed: boolean; generatedAt: Date; performances: SalesPerformance[]; totals: SalesCounts; daily: SalesDay[] };

const ymd = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" });

/** 最初の申込日から今日まで、申込のない日を 0 で埋める */
export function fillDays(rows: SalesDay[], now: Date, from?: string): SalesDay[] {
  const first = from ?? rows.reduce<string | undefined>((a, r) => (!a || r.date < a ? r.date : a), undefined);
  if (!first) return [];
  const by = new Map(rows.map((r) => [r.date, r]));
  const last = ymd.format(now);
  const out: SalesDay[] = [];
  for (let t = Date.parse(`${first}T00:00:00Z`); ; t += 86_400_000) {
    const date = new Date(t).toISOString().slice(0, 10);
    out.push(by.get(date) ?? { date, paid: 0, unpaid: 0, free: 0 });
    if (date >= last) return out;
  }
}

const KEYS = ["total", "available", "held", "adminHeld", "blocked", "paid", "unpaid", "free", "recent", "paidYen", "unpaidYen"] as const;

export const soldSeats = (c: SalesCounts) => c.paid + c.unpaid + c.free;

export async function getSalesReport(d: TicketDb, orgId: string, eventId: string, now = new Date()): Promise<SalesReport | null> {
  const event = await ownedEvent(d, orgId, eventId);
  if (!event) return null;
  const s = ticketPerformanceSeats;
  const seatRows = await d
    .select({
      performanceId: ticketPerformances.id,
      title: ticketPerformances.title,
      startsAt: ticketPerformances.startsAt,
      status: ticketPerformances.status,
      opened: sql<boolean>`EXISTS (SELECT 1 FROM ticket_phases ph WHERE ph.performance_id = ticket_performances.id AND ph.starts_at <= now())`,
      total: sql<number>`count(${s.id})::int`,
      available: sql<number>`count(*) FILTER (WHERE ${s.status} = 'available' OR (${s.status} = 'held' AND ${s.holdExpiresAt} < now()))::int`,
      held: sql<number>`count(*) FILTER (WHERE ${s.status} = 'held' AND ${s.holdExpiresAt} >= now())::int`,
      adminHeld: sql<number>`count(*) FILTER (WHERE ${s.status} = 'admin_held')::int`,
      blocked: sql<number>`count(*) FILTER (WHERE ${s.status} = 'blocked')::int`,
    })
    .from(ticketPerformances)
    .leftJoin(s, eq(s.performanceId, ticketPerformances.id))
    .where(and(eq(ticketPerformances.eventId, eventId)))
    .groupBy(ticketPerformances.id)
    .orderBy(asc(ticketPerformances.sortOrder), asc(ticketPerformances.startsAt));

  const sold = await d.execute<{ performanceId: string; type: string; typeOrder: number; paid: number; unpaid: number; free: number; recent: number; paidYen: number; unpaidYen: number }>(sql`
    SELECT r.performance_id AS "performanceId",
           pt.name || COALESCE(' ' || c.name, '') AS type,
           pt.sort_order AS "typeOrder",
           count(*) FILTER (WHERE o.payment_status = 'paid')::int AS paid,
           count(*) FILTER (WHERE o.payment_status = 'unpaid')::int AS unpaid,
           count(*) FILTER (WHERE o.payment_status = 'not_required')::int AS free,
           count(*) FILTER (WHERE o.created_at >= now() - interval '24 hours')::int AS recent,
           COALESCE(sum(o.unit_price_yen) FILTER (WHERE o.payment_status = 'paid'), 0)::int AS "paidYen",
           COALESCE(sum(o.unit_price_yen) FILTER (WHERE o.payment_status = 'unpaid'), 0)::int AS "unpaidYen"
    FROM ticket_tickets t
    JOIN ticket_reservations r ON r.id = t.reservation_id
    JOIN ticket_orders o ON o.id = r.order_id
    JOIN ticket_phases p ON p.id = r.phase_id
    JOIN ticket_phase_types pt ON pt.id = p.type_id
    LEFT JOIN ticket_phase_categories c ON c.id = o.category_id
    WHERE o.event_id = ${eventId} AND t.status = 'valid'
    GROUP BY r.performance_id, pt.name, pt.sort_order, c.name, c.sort_order
    ORDER BY pt.sort_order, pt.name, c.sort_order NULLS FIRST`);

  const days = await d.execute<SalesDay & { performanceId: string }>(sql`
    SELECT r.performance_id AS "performanceId",
           to_char(o.created_at AT TIME ZONE 'Asia/Tokyo', 'YYYY-MM-DD') AS date,
           count(*) FILTER (WHERE o.payment_status = 'paid')::int AS paid,
           count(*) FILTER (WHERE o.payment_status = 'unpaid')::int AS unpaid,
           count(*) FILTER (WHERE o.payment_status = 'not_required')::int AS free
    FROM ticket_tickets t
    JOIN ticket_reservations r ON r.id = t.reservation_id
    JOIN ticket_orders o ON o.id = r.order_id
    WHERE o.event_id = ${eventId} AND t.status = 'valid'
    GROUP BY 1, 2
    ORDER BY 2`);
  const dayRows = [...days];
  // 全公演の合計(日ごと)と、公演ごとの内訳。日付の範囲は、そろえる
  const sums = new Map<string, SalesDay>();
  for (const x of dayRows) {
    const t = sums.get(x.date) ?? { date: x.date, paid: 0, unpaid: 0, free: 0 };
    sums.set(x.date, { date: x.date, paid: t.paid + x.paid, unpaid: t.unpaid + x.unpaid, free: t.free + x.free });
  }
  const daily = fillDays([...sums.values()], now);
  const dailyOf = (performanceId: string) =>
    daily.length
      ? fillDays(dayRows.filter((x) => x.performanceId === performanceId).map(({ date, paid, unpaid, free }) => ({ date, paid, unpaid, free })), now, daily[0].date)
      : [];

  const performances: SalesPerformance[] = seatRows.map((row) => {
    const mine = [...sold].filter((x) => x.performanceId === row.performanceId);
    const sum = (k: "paid" | "unpaid" | "free" | "recent" | "paidYen" | "unpaidYen") => mine.reduce((n, x) => n + x[k], 0);
    return {
      ...row,
      paid: sum("paid"),
      unpaid: sum("unpaid"),
      free: sum("free"),
      recent: sum("recent"),
      paidYen: sum("paidYen"),
      unpaidYen: sum("unpaidYen"),
      daily: dailyOf(row.performanceId),
      byType: mine.map((x) => ({ name: x.type, seats: x.paid + x.unpaid + x.free })),
    };
  });
  const totals = Object.fromEntries(KEYS.map((k) => [k, performances.reduce((n, p) => n + p[k], 0)])) as SalesCounts;
  return { eventName: event.name, closed: event.status === "closed", generatedAt: now, performances, totals, daily };
}

const num = (n: number) => n.toLocaleString("ja-JP");
const amount = (seats: number, yen: number) => `${num(seats)}枚(${num(yen)}円)`;

export const performanceName = (p: Pick<SalesPerformance, "startsAt" | "title">) => (p.startsAt ? `${fmtShortDate(p.startsAt)}${fmtTime(p.startsAt)}` : p.title);

function performanceLine(p: SalesPerformance) {
  const name = performanceName(p);
  const sold = soldSeats(p);
  const state = p.status === "cancelled" ? "中止" : sold === 0 && !(p.status === "published" && p.opened) ? "受付開始前" : `${num(sold)}枚`;
  return `・${name} ${state}(空席${p.available})`;
}

/** 事務局へ共有するための文章。集計の数だけを書く(個人情報は入らない)。支払い不要の席は、あるときだけ行を足す */
export function formatSalesReport(r: SalesReport) {
  const t = r.totals;
  return [
    "■全体",
    `お申し込み:${amount(soldSeats(t), t.paidYen + t.unpaidYen)}`,
    `・ご入金確認済み:${amount(t.paid, t.paidYen)}`,
    `・ご入金確認待ち:${amount(t.unpaid, t.unpaidYen)}`,
    ...(t.free ? [`・お支払い不要:${num(t.free)}枚`] : []),
    "",
    "■公演別のお申し込み枚数(カッコ内は現在の空席数)",
    ...r.performances.map(performanceLine),
  ].join("\n");
}
