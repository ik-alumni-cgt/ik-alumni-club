import { and, asc, eq, sql } from "drizzle-orm";
import { ticketEvents, ticketSeatLabels, ticketTickets } from "@/db/schemas/ticket";
import { recordAuditLog } from "@/lib/ticket/audit";
import { newId } from "@/lib/ticket/id";
import { inTx, type Failure, type TicketDb, type TicketTx } from "./db";

/**
 * 確保席のラベル(VIP、関係者、紙申込分など)の管理。イベントごとに持つ。
 * すべて orgId(ログイン中の管理者の団体)で絞り、他の団体のイベントのラベルは扱えない。
 * チケットには label_id だけを持たせる。名前の変更は、表示のたびに引くため、発券済みのチケットにも反映される。
 */

/** 新しいイベントに、最初から作っておくラベル */
export const DEFAULT_SEAT_LABELS = ["VIP", "関係者", "紙申込分"];
/** 1 つのイベントに作れるラベルの数の上限 */
export const MAX_SEAT_LABELS = 20;
export const SEAT_LABEL_NAME_MAX = 20;

type NotFound = Failure<"not_found">;

/** 新しいイベントの既定のラベルの行(createEvent、デモの作成で使う) */
export function defaultSeatLabelRows(eventId: string) {
  return DEFAULT_SEAT_LABELS.map((name, i) => ({ id: newId("ticketSeatLabel"), eventId, name, sortOrder: i }));
}

export const cleanSeatLabelName = (name: string) => name.normalize("NFKC").trim().replace(/\s+/g, " ");
const validName = (n: string) => [...n].length >= 1 && [...n].length <= SEAT_LABEL_NAME_MAX;

async function ownedEventRow(d: TicketDb | TicketTx, orgId: string, eventId: string) {
  const [e] = await d.select({ id: ticketEvents.id, status: ticketEvents.status }).from(ticketEvents).where(and(eq(ticketEvents.id, eventId), eq(ticketEvents.orgId, orgId)));
  return e ?? null;
}

async function ownedLabel(d: TicketDb | TicketTx, orgId: string, labelId: string) {
  const [row] = await d
    .select({ label: ticketSeatLabels, event: { id: ticketEvents.id, status: ticketEvents.status } })
    .from(ticketSeatLabels)
    .innerJoin(ticketEvents, eq(ticketEvents.id, ticketSeatLabels.eventId))
    .where(and(eq(ticketSeatLabels.id, labelId), eq(ticketEvents.orgId, orgId)));
  return row ?? null;
}

const lock = (tx: TicketTx, eventId: string) => tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"ticket-seat-labels:" + eventId}))`);

/** ラベルの一覧(並び順)。使用数(チケットの数。取り消し済みを含む)も返す(削除の可否の判断) */
export async function listSeatLabels(d: TicketDb | TicketTx, orgId: string, eventId: string) {
  const e = await ownedEventRow(d, orgId, eventId);
  if (!e) return null;
  return d
    .select({
      id: ticketSeatLabels.id,
      name: ticketSeatLabels.name,
      sortOrder: ticketSeatLabels.sortOrder,
      used: sql<number>`(SELECT count(*)::int FROM ticket_tickets t WHERE t.label_id = ticket_seat_labels.id)`,
    })
    .from(ticketSeatLabels)
    .where(eq(ticketSeatLabels.eventId, eventId))
    .orderBy(asc(ticketSeatLabels.sortOrder), asc(ticketSeatLabels.createdAt));
}

export async function addSeatLabel(
  d: TicketDb,
  orgId: string,
  eventId: string,
  name: string,
  actorUserId: string,
): Promise<{ ok: true; labelId: string } | NotFound | Failure<"invalid_name" | "duplicate" | "too_many">> {
  const n = cleanSeatLabelName(name);
  if (!validName(n)) return { ok: false, reason: "invalid_name" };
  return inTx(d, async (tx) => {
    const e = await ownedEventRow(tx, orgId, eventId);
    if (!e || e.status === "closed") return { ok: false, reason: "not_found" } as NotFound;
    await lock(tx, eventId);
    const list = await tx.select({ name: ticketSeatLabels.name, sortOrder: ticketSeatLabels.sortOrder }).from(ticketSeatLabels).where(eq(ticketSeatLabels.eventId, eventId));
    if (list.length >= MAX_SEAT_LABELS) return { ok: false, reason: "too_many" } as const;
    if (list.some((l) => l.name.toLowerCase() === n.toLowerCase())) return { ok: false, reason: "duplicate" } as const;
    const id = newId("ticketSeatLabel");
    await tx.insert(ticketSeatLabels).values({ id, eventId, name: n, sortOrder: Math.max(-1, ...list.map((l) => l.sortOrder)) + 1 });
    await recordAuditLog({ actorUserId, orgId, action: "ticket_seat_label.add", targetType: "ticket_events", targetId: eventId, detail: { name: n } }, tx);
    return { ok: true, labelId: id } as const;
  });
}

export async function renameSeatLabel(
  d: TicketDb,
  orgId: string,
  labelId: string,
  name: string,
  actorUserId: string,
): Promise<{ ok: true } | NotFound | Failure<"invalid_name" | "duplicate">> {
  const n = cleanSeatLabelName(name);
  if (!validName(n)) return { ok: false, reason: "invalid_name" };
  return inTx(d, async (tx) => {
    const row = await ownedLabel(tx, orgId, labelId);
    if (!row || row.event.status === "closed") return { ok: false, reason: "not_found" } as NotFound;
    await lock(tx, row.event.id);
    const others = await tx.select({ name: ticketSeatLabels.name }).from(ticketSeatLabels).where(and(eq(ticketSeatLabels.eventId, row.event.id), sql`${ticketSeatLabels.id} <> ${labelId}`));
    if (others.some((o) => o.name.toLowerCase() === n.toLowerCase())) return { ok: false, reason: "duplicate" } as const;
    await tx.update(ticketSeatLabels).set({ name: n }).where(eq(ticketSeatLabels.id, labelId));
    await recordAuditLog({ actorUserId, orgId, action: "ticket_seat_label.rename", targetType: "ticket_events", targetId: row.event.id, detail: { name: n } }, tx);
    return { ok: true } as const;
  });
}

/** 表示順を 1 つ上げる、または下げる(隣と入れ替える) */
export async function moveSeatLabel(d: TicketDb, orgId: string, labelId: string, direction: "up" | "down"): Promise<{ ok: true } | NotFound> {
  return inTx(d, async (tx) => {
    const row = await ownedLabel(tx, orgId, labelId);
    if (!row || row.event.status === "closed") return { ok: false, reason: "not_found" } as NotFound;
    await lock(tx, row.event.id);
    const list = await tx.select({ id: ticketSeatLabels.id }).from(ticketSeatLabels).where(eq(ticketSeatLabels.eventId, row.event.id)).orderBy(asc(ticketSeatLabels.sortOrder), asc(ticketSeatLabels.createdAt));
    const i = list.findIndex((l) => l.id === labelId);
    const j = direction === "up" ? i - 1 : i + 1;
    if (i < 0 || j < 0 || j >= list.length) return { ok: true } as const;
    [list[i], list[j]] = [list[j], list[i]];
    for (let k = 0; k < list.length; k++) await tx.update(ticketSeatLabels).set({ sortOrder: k }).where(eq(ticketSeatLabels.id, list[k].id));
    return { ok: true } as const;
  });
}

/** 削除。チケットに使われている(取り消し済みを含む)ラベルは削除できない。名前を変えて使う */
export async function deleteSeatLabel(d: TicketDb, orgId: string, labelId: string, actorUserId: string): Promise<{ ok: true } | NotFound | Failure<"in_use">> {
  return inTx(d, async (tx) => {
    const row = await ownedLabel(tx, orgId, labelId);
    if (!row || row.event.status === "closed") return { ok: false, reason: "not_found" } as NotFound;
    await lock(tx, row.event.id);
    const [{ used }] = await tx.select({ used: sql<number>`count(*)::int` }).from(ticketTickets).where(eq(ticketTickets.labelId, labelId));
    if (used > 0) return { ok: false, reason: "in_use", detail: { used } } as const;
    await tx.delete(ticketSeatLabels).where(eq(ticketSeatLabels.id, labelId));
    await recordAuditLog({ actorUserId, orgId, action: "ticket_seat_label.delete", targetType: "ticket_events", targetId: row.event.id, detail: { name: row.label.name } }, tx);
    return { ok: true } as const;
  });
}

/**
 * 初期設定用: イベントのラベルを、指定の名前の一覧に置き換える(まだ使われていないラベルだけが対象)。
 * 既存と同じ名前は残し、なければ追加し、一覧にないものは削除する。
 */
export async function replaceSeatLabels(d: TicketDb, orgId: string, eventId: string, names: string[], actorUserId: string): Promise<{ ok: true } | NotFound | Failure<"invalid_name" | "duplicate" | "too_many" | "in_use">> {
  const cleaned = names.map(cleanSeatLabelName);
  if (cleaned.some((n) => !validName(n))) return { ok: false, reason: "invalid_name" };
  if (new Set(cleaned.map((n) => n.toLowerCase())).size !== cleaned.length) return { ok: false, reason: "duplicate" };
  if (cleaned.length > MAX_SEAT_LABELS) return { ok: false, reason: "too_many" };
  const current = await listSeatLabels(d, orgId, eventId);
  if (!current) return { ok: false, reason: "not_found" };
  for (const c of current) {
    if (cleaned.some((n) => n.toLowerCase() === c.name.toLowerCase())) continue;
    const r = await deleteSeatLabel(d, orgId, c.id, actorUserId);
    if (!r.ok) return r;
  }
  for (const n of cleaned) {
    if (current.some((c) => c.name.toLowerCase() === n.toLowerCase())) continue;
    const r = await addSeatLabel(d, orgId, eventId, n, actorUserId);
    if (!r.ok) return r;
  }
  // 並び順を、指定の順にそろえる
  const now = (await listSeatLabels(d, orgId, eventId)) ?? [];
  for (const l of now) {
    const idx = cleaned.findIndex((n) => n.toLowerCase() === l.name.toLowerCase());
    if (idx >= 0 && idx !== l.sortOrder) await d.update(ticketSeatLabels).set({ sortOrder: idx }).where(eq(ticketSeatLabels.id, l.id));
  }
  return { ok: true };
}
