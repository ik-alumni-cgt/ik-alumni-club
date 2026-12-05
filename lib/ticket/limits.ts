import { sql } from "drizzle-orm";
import type { Failure, TicketDb, TicketTx } from "./db";

/**
 * 購入の制限。受付種別(区分がある種別は、区分)ごとに、次の 3 つを持つ。空(NULL)は、制限なし。
 * - 1 公演あたりの枚数の上限(perPerformance)
 * - 選べる公演数の上限(performances)
 * - 全公演の合計の枚数の上限(total)
 * 同じメールアドレスの有効なチケット(キャンセル済みは数えない。過去の申込を含む)を、全公演を通算して数える。
 * 数える対象は、同じ受付種別で買ったチケット(区分をまたいで通算する)。判定は、席を押さえる操作と、確定の両方で、サーバー側で行う。
 * 別のメールアドレスは別の枠(仕様)。
 */
export type Limits = { perPerformance: number | null; performances: number | null; total: number | null };

export type LimitFailure = Failure<"limit_performances" | "limit_per_performance" | "limit_total" | "category_required" | "invalid_category">;

/** 制限に引っかかったときの、利用者への説明の材料 */
export type LimitDetail = {
  limit: number;
  /** その制限に関わる、いまの枚数(持っているチケットと、確保中の席) */
  count: number;
  /** 問題になった公演(1 公演あたりの上限のとき) */
  performanceId?: string;
  /** すでに席を持っている公演(チケット、または確保中の席) */
  existing: { performanceId: string; title: string; startsAt: string | null; count: number }[];
};

export const NO_LIMITS: Limits = { perPerformance: null, performances: null, total: null };
export const hasAnyLimit = (l: Limits) => l.perPerformance !== null || l.performances !== null || l.total !== null;

/** 種別と、(区分がある種別は)区分から、適用する制限を決める */
export async function loadLimits(
  d: TicketDb | TicketTx,
  input: { typeId: string; categoryId?: string | null },
): Promise<{ ok: true; limits: Limits; categoryId: string | null; categoryName: string | null } | LimitFailure> {
  const [t] = await d.execute<{ pp: number | null; ps: number | null; tt: number | null; n: number }>(sql`
    SELECT t.limit_per_performance AS pp, t.limit_performances AS ps, t.limit_total AS tt,
           (SELECT count(*)::int FROM ticket_phase_categories c WHERE c.type_id = t.id) AS n
      FROM ticket_phase_types t WHERE t.id = ${input.typeId}`);
  if (!t) return { ok: false, reason: "invalid_category" };
  if (t.n === 0) return { ok: true, limits: { perPerformance: t.pp, performances: t.ps, total: t.tt }, categoryId: null, categoryName: null };
  if (!input.categoryId) return { ok: false, reason: "category_required" };
  const [c] = await d.execute<{ id: string; name: string; pp: number | null; ps: number | null; tt: number | null }>(sql`
    SELECT id, name, limit_per_performance AS pp, limit_performances AS ps, limit_total AS tt
      FROM ticket_phase_categories WHERE id = ${input.categoryId} AND type_id = ${input.typeId}`);
  if (!c) return { ok: false, reason: "invalid_category" };
  return { ok: true, limits: { perPerformance: c.pp, performances: c.ps, total: c.tt }, categoryId: c.id, categoryName: c.name };
}

/** 同じメールアドレスが、同じ受付種別で持っている有効なチケット(公演ごと)。過去の申込を含み、キャンセル済みは数えない */
export async function ownedTickets(d: TicketDb | TicketTx, input: { eventId: string; typeId: string; email: string }) {
  const rows = await d.execute<{ performance_id: string; title: string; starts_at: string | Date | null; n: number }>(sql`
    SELECT p.id AS performance_id, p.title, p.starts_at, count(t.id)::int AS n
      FROM ticket_orders o
      JOIN ticket_reservations r ON r.order_id = o.id
      JOIN ticket_phases ph ON ph.id = r.phase_id
      JOIN ticket_tickets t ON t.reservation_id = r.id AND t.status = 'valid'
      JOIN ticket_performances p ON p.id = r.performance_id
     WHERE o.event_id = ${input.eventId} AND o.email = ${input.email} AND ph.type_id = ${input.typeId}
     GROUP BY p.id, p.title, p.starts_at, p.sort_order
     ORDER BY p.sort_order, p.starts_at`);
  return rows.map((r) => ({ performanceId: r.performance_id, title: r.title, startsAt: r.starts_at ? new Date(r.starts_at).toISOString() : null, count: r.n }));
}

/** このセッションが、いま確保している席(公演ごと)。除外する席(今回押さえ直す席)は数えない */
async function heldBySession(d: TicketDb | TicketTx, input: { eventId: string; sessionId: string; excludePerformanceId?: string; excludeSeatIds?: string[] }) {
  const ex = input.excludeSeatIds ?? [];
  const rows = await d.execute<{ performance_id: string; title: string; starts_at: string | Date | null; n: number }>(sql`
    SELECT p.id AS performance_id, p.title, p.starts_at, count(*)::int AS n
      FROM ticket_performance_seats s JOIN ticket_performances p ON p.id = s.performance_id
     WHERE p.event_id = ${input.eventId} AND s.status = 'held' AND s.hold_session_id = ${input.sessionId} AND s.hold_expires_at >= now()
       ${ex.length > 0 && input.excludePerformanceId ? sql`AND NOT (s.performance_id = ${input.excludePerformanceId} AND s.seat_id IN (${sql.join(ex.map((x) => sql`${x}`), sql`, `)}))` : sql``}
     GROUP BY p.id, p.title, p.starts_at`);
  return rows.map((r) => ({ performanceId: r.performance_id, title: r.title, startsAt: r.starts_at ? new Date(r.starts_at).toISOString() : null, count: r.n }));
}

type Row = { performanceId: string; title: string; startsAt: string | null; count: number };

/**
 * 制限の判定(純粋な計算)。existing(すでにある枚数。持っているチケットと確保中の席を、公演ごとに合算したもの)に、adding(今回足す席)を足して、
 * (a) 席を持つ公演の数、(b) 公演ごとの枚数、(c) 全体の枚数が、上限以下かを確かめる。
 */
export function evaluateLimits(limits: Limits, existing: Row[], adding: { performanceId: string; count: number }[]): { ok: true } | LimitFailure {
  const per = new Map<string, number>();
  for (const e of existing) per.set(e.performanceId, (per.get(e.performanceId) ?? 0) + e.count);
  const before = new Map(per);
  for (const a of adding) per.set(a.performanceId, (per.get(a.performanceId) ?? 0) + a.count);
  const detailFor = (limit: number, count: number, performanceId?: string): LimitDetail => ({
    limit,
    count,
    performanceId,
    existing: existing.filter((e) => e.count > 0),
  });
  if (limits.performances !== null) {
    const n = [...per.values()].filter((c) => c > 0).length;
    if (n > limits.performances) return { ok: false, reason: "limit_performances", detail: detailFor(limits.performances, [...before.values()].filter((c) => c > 0).length) as unknown as Record<string, unknown> };
  }
  if (limits.perPerformance !== null) {
    for (const [pid, c] of per) {
      if (c > limits.perPerformance) return { ok: false, reason: "limit_per_performance", detail: detailFor(limits.perPerformance, before.get(pid) ?? 0, pid) as unknown as Record<string, unknown> };
    }
  }
  if (limits.total !== null) {
    const total = [...per.values()].reduce((a, b) => a + b, 0);
    if (total > limits.total) return { ok: false, reason: "limit_total", detail: detailFor(limits.total, [...before.values()].reduce((a, b) => a + b, 0)) as unknown as Record<string, unknown> };
  }
  return { ok: true };
}

/** 席を押さえるときの判定。確保中の席(このセッション)と、確認済みのメールアドレスの有効なチケットを数える */
export async function checkLimitsForHold(
  tx: TicketDb | TicketTx,
  input: { eventId: string; typeId: string; categoryId?: string | null; sessionId: string; performanceId: string; seatIds: string[] },
): Promise<{ ok: true } | LimitFailure> {
  const l = await loadLimits(tx, input);
  if (!l.ok) return l;
  if (!hasAnyLimit(l.limits)) return { ok: true };
  const email = await verifiedEmail(tx, { eventId: input.eventId, sessionId: input.sessionId });
  const owned = email ? await ownedTickets(tx, { eventId: input.eventId, typeId: input.typeId, email }) : [];
  const held = await heldBySession(tx, { eventId: input.eventId, sessionId: input.sessionId, excludePerformanceId: input.performanceId, excludeSeatIds: input.seatIds });
  return evaluateLimits(l.limits, mergeRows([...owned, ...held]), [{ performanceId: input.performanceId, count: input.seatIds.length }]);
}

/** 確定のときの判定。メールアドレスの有効なチケット(キャンセル済みを除く)に、今回の申込の全公演の席を足して数える */
export async function checkLimitsForConfirm(
  tx: TicketDb | TicketTx,
  input: { eventId: string; typeId: string; categoryId?: string | null; email: string; items: { performanceId: string; count: number }[] },
): Promise<{ ok: true; categoryId: string | null } | LimitFailure> {
  const l = await loadLimits(tx, input);
  if (!l.ok) return l;
  if (!hasAnyLimit(l.limits)) return { ok: true, categoryId: l.categoryId };
  const owned = await ownedTickets(tx, input);
  const r = evaluateLimits(l.limits, owned, input.items);
  return r.ok ? { ok: true, categoryId: l.categoryId } : r;
}

function mergeRows(rows: Row[]): Row[] {
  const m = new Map<string, Row>();
  for (const r of rows) {
    const cur = m.get(r.performanceId);
    m.set(r.performanceId, cur ? { ...cur, count: cur.count + r.count } : { ...r });
  }
  return [...m.values()];
}

/** このセッションの、確認済みで、まだ使っていない(期限内の)メールアドレス */
export async function verifiedEmail(d: TicketDb | TicketTx, input: { eventId: string; sessionId: string }): Promise<string | null> {
  const [row] = await d.execute<{ email: string }>(sql`
    SELECT email FROM ticket_email_verifications
     WHERE event_id = ${input.eventId} AND session_id = ${input.sessionId} AND verified_at IS NOT NULL AND consumed_at IS NULL AND expires_at > now()
     ORDER BY created_at DESC LIMIT 1`);
  return row?.email ?? null;
}
