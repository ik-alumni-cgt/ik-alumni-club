import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { ticketAttempts, ticketEmailVerifications, ticketEvents, ticketEventStats, ticketHalls, ticketGateStaff, ticketMailLogs, ticketOrderNotes, ticketOrders, ticketPaymentNotices, ticketPerformanceSeats, ticketPerformances, ticketPhaseCategories, ticketPhases, ticketPhaseTypes, ticketReservations, ticketSeatLabels, ticketSeats, ticketTickets, ticketWaitingEntries } from "@/db/schemas/ticket";
import { users } from "@/db/schemas/auth";
import { recordAuditLog } from "@/lib/ticket/audit";
import { newId } from "@/lib/ticket/id";
import { KCB_MAIN_HALL_ID } from "@/lib/ticket-seat-data";
import { inTx, type Failure, type TicketDb, type TicketTx } from "./db";
import { deliver, deliverBatch } from "./deliver";
import { CONTACT_GUIDE_MAX, PAYMENT_GUIDE_MAX, cleanSeatNote, seatLabel } from "./labels";
import { adminCancelMail, announcementMail, paymentConfirmedMail, reminderMail, reservationMail } from "./mail";
import { cleanOrderNote, maskEmail } from "./inquiry";
import { bankFromRow, cleanBankInput } from "./payment-info";
import { defaultSeatLabelRows } from "./seat-labels";
import { hashPassphrase, normalizeEmail, randomToken, sha256Hex } from "./tokens";
import { ENTRY_HEADING_MAX, ENTRY_TEXT_MAX, findPassphraseOwners, LINK_KEY_PATTERN } from "./entry";
import { randomBytes } from "node:crypto";

/** 公開リンクの既定のキー(短いランダムな文字列。種別名のローマ字は使わない) */
const newLinkKey = () => randomBytes(5).toString("hex");

/**
 * 管理者向けの処理。すべて orgId(ログイン中の管理者の団体)で対象を絞り、他の団体のイベントは扱えない。
 * 呼び出し側(ページ、サーバーアクション)が requireTicketAdmin() で得た orgId を渡す。
 */

const pseats = ticketPerformanceSeats;
/** 会場名が引けないときの表示 */
const DEFAULT_HALL_NAME = "柏市民文化会館 大ホール";
/** 新しいイベントに、最初から作っておく受付種別(管理画面で、追加、名前の変更、並べ替え、削除ができる) */
export const DEFAULT_PHASE_TYPES = ["一般"];
/** 1 つのイベントに作れる受付種別の数の上限 */
export const MAX_PHASE_TYPES = 10;

export async function ownedEvent(d: TicketDb | TicketTx, orgId: string, eventId: string) {
  const [e] = await d
    .select()
    .from(ticketEvents)
    .where(and(eq(ticketEvents.id, eventId), eq(ticketEvents.orgId, orgId)));
  return e ?? null;
}

export async function ownedPerformance(d: TicketDb | TicketTx, orgId: string, performanceId: string) {
  const [row] = await d
    .select({ perf: ticketPerformances, event: ticketEvents })
    .from(ticketPerformances)
    .innerJoin(ticketEvents, eq(ticketEvents.id, ticketPerformances.eventId))
    .where(and(eq(ticketPerformances.id, performanceId), eq(ticketEvents.orgId, orgId)));
  return row ?? null;
}

type NotFound = Failure<"not_found">;

// --- イベントと公演 ---

export async function createEvent(d: TicketDb, orgId: string, name: string, actorUserId: string) {
  const id = newId("ticketEvent");
  await d.transaction(async (tx) => {
    await tx.insert(ticketEvents).values({ id, orgId, hallId: KCB_MAIN_HALL_ID, name: name.trim(), status: "draft" });
    await tx.insert(ticketPhaseTypes).values(
      DEFAULT_PHASE_TYPES.map((n, i) => ({ id: newId("ticketPhaseType"), eventId: id, name: n, sortOrder: i, linkKey: newLinkKey() })),
    );
    // 確保席のラベル(VIP、関係者、紙申込分)。管理画面で、追加、変更、並べ替え、削除ができる
    await tx.insert(ticketSeatLabels).values(defaultSeatLabelRows(id));
  });
  await recordAuditLog({ actorUserId, orgId, action: "ticket_event.create", targetType: "ticket_events", targetId: id });
  return id;
}

export async function updateEvent(
  d: TicketDb,
  orgId: string,
  eventId: string,
  input: { name: string; status: "draft" | "open" },
  actorUserId: string,
): Promise<{ ok: true } | NotFound | Failure<"closed">> {
  const e = await ownedEvent(d, orgId, eventId);
  if (!e) return { ok: false, reason: "not_found" };
  if (e.status === "closed") return { ok: false, reason: "closed" };
  await d.update(ticketEvents).set({ name: input.name.trim(), status: input.status }).where(eq(ticketEvents.id, eventId));
  await recordAuditLog({ actorUserId, orgId, action: "ticket_event.update", targetType: "ticket_events", targetId: eventId, detail: { status: input.status } });
  return { ok: true };
}

type PerfInput = {
  title: string;
  description?: string | null;
  doorsAt?: Date | null;
  startsAt?: Date | null;
  endsAt?: Date | null;
  reservationClosesAt?: Date | null;
  cancelClosesAt?: Date | null;
};

/** 公演を作る。イベントの受付種別ごとの設定(開始日時は未設定)と、会場の全座席の在庫(空き)も作る */
export async function createPerformance(
  d: TicketDb,
  orgId: string,
  eventId: string,
  input: PerfInput,
  actorUserId: string,
): Promise<{ ok: true; performanceId: string } | NotFound | Failure<"closed">> {
  const event = await ownedEvent(d, orgId, eventId);
  if (!event) return { ok: false, reason: "not_found" };
  if (event.status === "closed") return { ok: false, reason: "closed" };

  const id = newId("ticketPerformance");
  await d.transaction(async (tx) => {
    const [{ n }] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(ticketPerformances)
      .where(eq(ticketPerformances.eventId, eventId));
    await tx.insert(ticketPerformances).values({
      id,
      eventId,
      title: input.title.trim(),
      description: input.description?.trim() || null,
      sortOrder: n,
      doorsAt: input.doorsAt ?? null,
      startsAt: input.startsAt ?? null,
      endsAt: input.endsAt ?? null,
      reservationClosesAt: input.reservationClosesAt ?? null,
      cancelClosesAt: input.cancelClosesAt ?? null,
    });
    // イベントの全受付種別について、この公演の設定の行を作る(開始日時は未設定=受付不可)
    const types = await tx.select({ id: ticketPhaseTypes.id }).from(ticketPhaseTypes).where(eq(ticketPhaseTypes.eventId, eventId));
    if (types.length > 0) {
      await tx.insert(ticketPhases).values(types.map((t) => ({ id: newId("ticketPhase"), performanceId: id, typeId: t.id })));
    }
    await tx.execute(sql`
      INSERT INTO ticket_performance_seats (id, performance_id, seat_id, status)
      SELECT 'tps_' || ${id} || '_' || id, ${id}, id, 'available'
      FROM ticket_seats WHERE hall_id = ${event.hallId}`);
  });
  await recordAuditLog({ actorUserId, orgId, action: "ticket_performance.create", targetType: "ticket_performances", targetId: id });
  return { ok: true, performanceId: id };
}

export async function updatePerformance(
  d: TicketDb,
  orgId: string,
  performanceId: string,
  input: PerfInput & {
    status: "draft" | "published" | "cancelled";
    holdSeatLimit: number;
  },
  actorUserId: string,
): Promise<{ ok: true } | NotFound | Failure<"closed">> {
  const row = await ownedPerformance(d, orgId, performanceId);
  if (!row) return { ok: false, reason: "not_found" };
  if (row.event.status === "closed") return { ok: false, reason: "closed" };
  await d
    .update(ticketPerformances)
    .set({
      title: input.title.trim(),
      description: input.description?.trim() || null,
      doorsAt: input.doorsAt ?? null,
      startsAt: input.startsAt ?? null,
      endsAt: input.endsAt ?? null,
      reservationClosesAt: input.reservationClosesAt ?? null,
      cancelClosesAt: input.cancelClosesAt ?? null,
      status: input.status,
      holdSeatLimit: input.holdSeatLimit,
    })
    .where(eq(ticketPerformances.id, performanceId));
  await recordAuditLog({ actorUserId, orgId, action: "ticket_performance.update", targetType: "ticket_performances", targetId: performanceId, detail: { status: input.status } });
  return { ok: true };
}

/** 公演ごとの受付種別の設定(開始日時、終了日時、枚数上限)。名前と合言葉は、イベントの受付種別(ticket_phase_types)で変える。変更は、再デプロイなしで、すぐ入口の判定に反映される */
export async function updatePhase(
  d: TicketDb,
  orgId: string,
  performanceId: string,
  phaseId: string,
  input: { startsAt: Date | null; endsAt?: Date | null; perOrderLimit: number | null; totalLimit: number | null },
  actorUserId: string,
): Promise<{ ok: true } | NotFound | Failure<"invalid_period">> {
  const row = await ownedPerformance(d, orgId, performanceId);
  if (!row || row.event.status === "closed") return { ok: false, reason: "not_found" };
  const endsAt = input.endsAt ?? null;
  if (input.startsAt && endsAt && endsAt <= input.startsAt) return { ok: false, reason: "invalid_period" };
  const updated = await d
    .update(ticketPhases)
    .set({ startsAt: input.startsAt, endsAt, perOrderLimit: input.perOrderLimit, totalLimit: input.totalLimit })
    .where(and(eq(ticketPhases.id, phaseId), eq(ticketPhases.performanceId, performanceId)))
    .returning({ id: ticketPhases.id });
  if (updated.length === 0) return { ok: false, reason: "not_found" };
  await recordAuditLog({ actorUserId, orgId, action: "ticket_phase.update", targetType: "ticket_performances", targetId: performanceId, detail: { phaseId } });
  return { ok: true };
}

// --- 受付種別(先行受付の区分)の管理 ---

async function ownedType(d: TicketDb | TicketTx, orgId: string, typeId: string) {
  const [row] = await d
    .select({ type: ticketPhaseTypes, event: ticketEvents })
    .from(ticketPhaseTypes)
    .innerJoin(ticketEvents, eq(ticketEvents.id, ticketPhaseTypes.eventId))
    .where(and(eq(ticketPhaseTypes.id, typeId), eq(ticketEvents.orgId, orgId)));
  return row ?? null;
}

const cleanName = (name: string) => name.normalize("NFKC").trim().replace(/\s+/g, " ");

/** 受付種別の一覧(並び順)。合言葉の設定の有無と、予約での使用数(削除の可否の判断)も返す */
export async function listPhaseTypes(d: TicketDb, orgId: string, eventId: string) {
  const e = await ownedEvent(d, orgId, eventId);
  if (!e) return null;
  return d
    .select({
      id: ticketPhaseTypes.id,
      name: ticketPhaseTypes.name,
      sortOrder: ticketPhaseTypes.sortOrder,
      priceYen: ticketPhaseTypes.priceYen,
      hasPassphrase: sql<boolean>`${ticketPhaseTypes.passphraseHash} IS NOT NULL`,
      heading: ticketPhaseTypes.heading,
      guide: ticketPhaseTypes.guide,
      closedMessage: ticketPhaseTypes.closedMessage,
      linkKey: ticketPhaseTypes.linkKey,
      limitPerPerformance: ticketPhaseTypes.limitPerPerformance,
      limitPerformances: ticketPhaseTypes.limitPerformances,
      limitTotal: ticketPhaseTypes.limitTotal,
      used: sql<number>`(SELECT count(*)::int FROM ticket_reservations r JOIN ticket_phases p ON p.id = r.phase_id WHERE p.type_id = ticket_phase_types.id)`,
    })
    .from(ticketPhaseTypes)
    .where(eq(ticketPhaseTypes.eventId, eventId))
    .orderBy(asc(ticketPhaseTypes.sortOrder), asc(ticketPhaseTypes.createdAt));
}

/** 受付種別を追加する。既存の全公演に、設定の行(開始日時は未設定=受付不可)も足す */
export async function addPhaseType(
  d: TicketDb,
  orgId: string,
  eventId: string,
  name: string,
  actorUserId: string,
): Promise<{ ok: true; typeId: string } | NotFound | Failure<"invalid_name" | "duplicate" | "too_many">> {
  const n = cleanName(name);
  if (n.length < 1 || n.length > 30) return { ok: false, reason: "invalid_name" };
  return inTx(d, async (tx) => {
    const e = await ownedEvent(tx, orgId, eventId);
    if (!e || e.status === "closed") return { ok: false, reason: "not_found" } as NotFound;
    // 同じイベントでの同時の追加を直列にする(上限と重複の判定のため)
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"ticket-phase-types:" + eventId}))`);
    const types = await tx.select({ id: ticketPhaseTypes.id, name: ticketPhaseTypes.name, sortOrder: ticketPhaseTypes.sortOrder }).from(ticketPhaseTypes).where(eq(ticketPhaseTypes.eventId, eventId));
    if (types.length >= MAX_PHASE_TYPES) return { ok: false, reason: "too_many" } as const;
    if (types.some((t) => t.name.toLowerCase() === n.toLowerCase())) return { ok: false, reason: "duplicate" } as const;
    const id = newId("ticketPhaseType");
    await tx.insert(ticketPhaseTypes).values({ id, eventId, name: n, sortOrder: Math.max(-1, ...types.map((t) => t.sortOrder)) + 1, linkKey: newLinkKey() });
    const perfs = await tx.select({ id: ticketPerformances.id }).from(ticketPerformances).where(eq(ticketPerformances.eventId, eventId));
    if (perfs.length > 0) {
      await tx.insert(ticketPhases).values(perfs.map((p) => ({ id: newId("ticketPhase"), performanceId: p.id, typeId: id })));
    }
    await recordAuditLog({ actorUserId, orgId, action: "ticket_phase_type.add", targetType: "ticket_events", targetId: eventId, detail: { name: n } }, tx);
    return { ok: true, typeId: id } as const;
  });
}

/** 受付種別の名前を変える(予約済みの人の予約にも、新しい名前が表示される) */
export async function renamePhaseType(
  d: TicketDb,
  orgId: string,
  typeId: string,
  name: string,
  actorUserId: string,
): Promise<{ ok: true } | NotFound | Failure<"invalid_name" | "duplicate">> {
  const n = cleanName(name);
  if (n.length < 1 || n.length > 30) return { ok: false, reason: "invalid_name" };
  const row = await ownedType(d, orgId, typeId);
  if (!row || row.event.status === "closed") return { ok: false, reason: "not_found" };
  const others = await d.select({ name: ticketPhaseTypes.name }).from(ticketPhaseTypes).where(and(eq(ticketPhaseTypes.eventId, row.event.id), sql`${ticketPhaseTypes.id} <> ${typeId}`));
  if (others.some((o) => o.name.toLowerCase() === n.toLowerCase())) return { ok: false, reason: "duplicate" };
  await d.update(ticketPhaseTypes).set({ name: n }).where(eq(ticketPhaseTypes.id, typeId));
  await recordAuditLog({ actorUserId, orgId, action: "ticket_phase_type.rename", targetType: "ticket_events", targetId: row.event.id, detail: { name: n } });
  return { ok: true };
}

/** 表示順を 1 つ上げる、または下げる(隣と入れ替える)。受付の優先度ではなく、表示の順序 */
export async function movePhaseType(
  d: TicketDb,
  orgId: string,
  typeId: string,
  direction: "up" | "down",
): Promise<{ ok: true } | NotFound> {
  return inTx(d, async (tx) => {
    const row = await ownedType(tx, orgId, typeId);
    if (!row || row.event.status === "closed") return { ok: false, reason: "not_found" } as NotFound;
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"ticket-phase-types:" + row.event.id}))`);
    const list = await tx
      .select({ id: ticketPhaseTypes.id })
      .from(ticketPhaseTypes)
      .where(eq(ticketPhaseTypes.eventId, row.event.id))
      .orderBy(asc(ticketPhaseTypes.sortOrder), asc(ticketPhaseTypes.createdAt));
    const i = list.findIndex((t) => t.id === typeId);
    const j = direction === "up" ? i - 1 : i + 1;
    if (i < 0 || j < 0 || j >= list.length) return { ok: true } as const;
    [list[i], list[j]] = [list[j], list[i]];
    for (let k = 0; k < list.length; k++) {
      await tx.update(ticketPhaseTypes).set({ sortOrder: k }).where(eq(ticketPhaseTypes.id, list[k].id));
    }
    return { ok: true } as const;
  });
}

/**
 * 受付種別を削除する。すでに予約に使われている種別は削除できない(名前の変更、または、開始日時を空欄にして無効にする)。
 * 最後の 1 つは削除できない(受付できる種別がなくなるため)。
 */
export async function deletePhaseType(
  d: TicketDb,
  orgId: string,
  typeId: string,
  actorUserId: string,
): Promise<{ ok: true } | NotFound | Failure<"in_use" | "last_one">> {
  return inTx(d, async (tx) => {
    const row = await ownedType(tx, orgId, typeId);
    if (!row || row.event.status === "closed") return { ok: false, reason: "not_found" } as NotFound;
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"ticket-phase-types:" + row.event.id}))`);
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(ticketPhaseTypes).where(eq(ticketPhaseTypes.eventId, row.event.id));
    if (n <= 1) return { ok: false, reason: "last_one" } as const;
    const [{ used }] = await tx
      .select({ used: sql<number>`count(*)::int` })
      .from(ticketReservations)
      .innerJoin(ticketPhases, eq(ticketPhases.id, ticketReservations.phaseId))
      .where(eq(ticketPhases.typeId, typeId));
    if (used > 0) return { ok: false, reason: "in_use", detail: { used } } as const;
    await tx.delete(ticketPhases).where(eq(ticketPhases.typeId, typeId));
    await tx.delete(ticketPhaseCategories).where(eq(ticketPhaseCategories.typeId, typeId));
    await tx.delete(ticketPhaseTypes).where(eq(ticketPhaseTypes.id, typeId));
    await recordAuditLog({ actorUserId, orgId, action: "ticket_phase_type.delete", targetType: "ticket_events", targetId: row.event.id, detail: { name: row.type.name } }, tx);
    return { ok: true } as const;
  });
}

/**
 * 合言葉の設定。種別ごとに共通(イベントの全公演で同じ)。null で合言葉なし。後から変えても、予約済みの人には影響しない。
 * 入口(/ticket)は、パスワードで受付種別を 1 つに決めるため、終了していない全イベントの種別(イベントをまたぐ)で、同じパスワードは設定できない(duplicate)。
 */
export async function setPassphrase(
  d: TicketDb,
  orgId: string,
  typeId: string,
  passphrase: string | null,
  actorUserId: string,
): Promise<{ ok: true } | NotFound | Failure<"duplicate" | "too_short">> {
  const row = await ownedType(d, orgId, typeId);
  if (!row || row.event.status === "closed") return { ok: false, reason: "not_found" };
  const value = passphrase && passphrase.trim() ? passphrase : null;
  if (value && value.normalize("NFKC").trim().length < 1) return { ok: false, reason: "too_short" };
  if (value) {
    const dup = await findPassphraseOwners(d, value, "live", typeId);
    if (dup.length > 0) return { ok: false, reason: "duplicate" };
  }
  const hash = value ? await hashPassphrase(value) : null;
  await d.update(ticketPhaseTypes).set({ passphraseHash: hash }).where(eq(ticketPhaseTypes.id, typeId));
  // 合言葉そのものは記録しない
  await recordAuditLog({ actorUserId, orgId, action: "ticket_passphrase.set", targetType: "ticket_events", targetId: row.event.id, detail: { name: row.type.name, cleared: hash === null } });
  return { ok: true };
}

/**
 * 受付種別の画面の文言と公開リンクを設定する(入室後の見出し、案内文、期間外のメッセージ、リンクキー)。空欄は未設定(既定の文言)。
 * リンクキーは、半角英数字とハイフン(1 から 40 文字)、イベント内で一意。公開リンクは、合言葉なしの種別だけで有効。
 */
export async function setTypeTexts(
  d: TicketDb,
  orgId: string,
  typeId: string,
  input: { heading: string; guide: string; closedMessage: string; linkKey: string },
  actorUserId: string,
): Promise<{ ok: true } | NotFound | Failure<"too_long" | "invalid_link_key" | "duplicate_link_key">> {
  const row = await ownedType(d, orgId, typeId);
  if (!row || row.event.status === "closed") return { ok: false, reason: "not_found" };
  const clean = (v: string) => v.replace(/\r\n/g, "\n").trim();
  const heading = clean(input.heading), guide = clean(input.guide), closedMessage = clean(input.closedMessage);
  if (heading.length > ENTRY_HEADING_MAX || guide.length > ENTRY_TEXT_MAX || closedMessage.length > ENTRY_TEXT_MAX) return { ok: false, reason: "too_long" };
  const linkKey = input.linkKey.trim();
  if (linkKey && !LINK_KEY_PATTERN.test(linkKey)) return { ok: false, reason: "invalid_link_key" };
  if (linkKey) {
    const dup = await d
      .select({ id: ticketPhaseTypes.id })
      .from(ticketPhaseTypes)
      .where(and(eq(ticketPhaseTypes.eventId, row.event.id), eq(ticketPhaseTypes.linkKey, linkKey), sql`${ticketPhaseTypes.id} <> ${typeId}`));
    if (dup.length > 0) return { ok: false, reason: "duplicate_link_key" };
  }
  await d
    .update(ticketPhaseTypes)
    .set({ heading: heading || null, guide: guide || null, closedMessage: closedMessage || null, linkKey: linkKey || null })
    .where(eq(ticketPhaseTypes.id, typeId));
  await recordAuditLog({ actorUserId, orgId, action: "ticket_phase_type.texts", targetType: "ticket_events", targetId: row.event.id, detail: { name: row.type.name } });
  return { ok: true };
}

/** 入口(/ticket)の見出しとお知らせ文を設定する(空欄は、既定の見出し、お知らせなし) */
export async function setEntryTexts(
  d: TicketDb,
  orgId: string,
  eventId: string,
  input: { heading: string; notice: string },
  actorUserId: string,
): Promise<{ ok: true } | NotFound | Failure<"closed" | "too_long">> {
  const e = await ownedEvent(d, orgId, eventId);
  if (!e) return { ok: false, reason: "not_found" };
  if (e.status === "closed") return { ok: false, reason: "closed" };
  const heading = input.heading.trim(), notice = input.notice.replace(/\r\n/g, "\n").trim();
  if (heading.length > ENTRY_HEADING_MAX || notice.length > ENTRY_TEXT_MAX) return { ok: false, reason: "too_long" };
  await d.update(ticketEvents).set({ entryHeading: heading || null, entryNotice: notice || null }).where(eq(ticketEvents.id, eventId));
  await recordAuditLog({ actorUserId, orgId, action: "ticket_entry_texts.set", targetType: "ticket_events", targetId: eventId });
  return { ok: true };
}

/** 待合室の設定(イベント単位): 同時に案内する人数と、案内後の有効時間(秒) */
export async function setQueueSettings(
  d: TicketDb,
  orgId: string,
  eventId: string,
  input: { queueMaxActive: number; queueAdmitTtlSeconds: number },
  actorUserId: string,
): Promise<{ ok: true } | NotFound | Failure<"closed" | "invalid">> {
  const e = await ownedEvent(d, orgId, eventId);
  if (!e) return { ok: false, reason: "not_found" };
  if (e.status === "closed") return { ok: false, reason: "closed" };
  if (![input.queueMaxActive, input.queueAdmitTtlSeconds].every((n) => Number.isInteger(n) && n > 0)) return { ok: false, reason: "invalid" };
  await d.update(ticketEvents).set({ queueMaxActive: input.queueMaxActive, queueAdmitTtlSeconds: input.queueAdmitTtlSeconds }).where(eq(ticketEvents.id, eventId));
  await recordAuditLog({ actorUserId, orgId, action: "ticket_queue.set", targetType: "ticket_events", targetId: eventId, detail: { ...input } });
  return { ok: true };
}

// --- 購入の制限と、区分(自己申告のサブカテゴリ) ---

/** 制限の入力の検証: 空は制限なし(null)、1 以上の整数。不正は undefined */
export function cleanLimit(v: number | null | undefined): number | null | undefined {
  if (v === null || v === undefined) return null;
  return Number.isInteger(v) && v > 0 && v <= 100000 ? v : undefined;
}

export type LimitInput = { perPerformance: number | null; performances: number | null; total: number | null };

function cleanLimits(l: LimitInput): LimitInput | null {
  const [a, b, c] = [cleanLimit(l.perPerformance), cleanLimit(l.performances), cleanLimit(l.total)];
  return a === undefined || b === undefined || c === undefined ? null : { perPerformance: a, performances: b, total: c };
}

/**
 * 受付種別の購入の制限を設定する(区分がない種別で使う。区分がある種別は、区分ごとの制限を使う)。
 * 同じメールアドレスの有効なチケットを、全公演で通算して判定する。変更は、すぐ反映される(予約済みのチケットは、そのまま)。
 */
export async function setTypeLimits(
  d: TicketDb,
  orgId: string,
  typeId: string,
  limits: LimitInput,
  actorUserId: string,
): Promise<{ ok: true } | NotFound | Failure<"invalid_limit">> {
  const l = cleanLimits(limits);
  if (!l) return { ok: false, reason: "invalid_limit" };
  const row = await ownedType(d, orgId, typeId);
  if (!row || row.event.status === "closed") return { ok: false, reason: "not_found" };
  await d.update(ticketPhaseTypes).set({ limitPerPerformance: l.perPerformance, limitPerformances: l.performances, limitTotal: l.total }).where(eq(ticketPhaseTypes.id, typeId));
  await recordAuditLog({ actorUserId, orgId, action: "ticket_limits.set", targetType: "ticket_events", targetId: row.event.id, detail: { name: row.type.name, ...l } });
  return { ok: true };
}

/** 区分の一覧(種別ごと。並び順)。使用数(申込の数)も返す(削除の可否の判断) */
export async function listCategories(d: TicketDb, orgId: string, eventId: string) {
  const e = await ownedEvent(d, orgId, eventId);
  if (!e) return null;
  return d
    .select({
      id: ticketPhaseCategories.id,
      typeId: ticketPhaseCategories.typeId,
      name: ticketPhaseCategories.name,
      sortOrder: ticketPhaseCategories.sortOrder,
      limitPerPerformance: ticketPhaseCategories.limitPerPerformance,
      limitPerformances: ticketPhaseCategories.limitPerformances,
      limitTotal: ticketPhaseCategories.limitTotal,
      used: sql<number>`(SELECT count(*)::int FROM ticket_orders o WHERE o.category_id = ticket_phase_categories.id)`,
    })
    .from(ticketPhaseCategories)
    .innerJoin(ticketPhaseTypes, eq(ticketPhaseTypes.id, ticketPhaseCategories.typeId))
    .where(eq(ticketPhaseTypes.eventId, eventId))
    .orderBy(asc(ticketPhaseCategories.sortOrder), asc(ticketPhaseCategories.createdAt));
}

async function ownedCategory(d: TicketDb | TicketTx, orgId: string, categoryId: string) {
  const [row] = await d
    .select({ category: ticketPhaseCategories, type: ticketPhaseTypes, event: ticketEvents })
    .from(ticketPhaseCategories)
    .innerJoin(ticketPhaseTypes, eq(ticketPhaseTypes.id, ticketPhaseCategories.typeId))
    .innerJoin(ticketEvents, eq(ticketEvents.id, ticketPhaseTypes.eventId))
    .where(and(eq(ticketPhaseCategories.id, categoryId), eq(ticketEvents.orgId, orgId)));
  return row ?? null;
}

/** 区分の最大数(1 つの種別) */
export const MAX_CATEGORIES = 6;

/** 区分を追加する(例: 後援会に、個人会員、法人会員)。区分ごとの制限を持つ。区分がある種別は、入室後に区分を選んでもらう */
export async function addCategory(
  d: TicketDb,
  orgId: string,
  typeId: string,
  input: { name: string; limits: LimitInput },
  actorUserId: string,
): Promise<{ ok: true; categoryId: string } | NotFound | Failure<"invalid_name" | "duplicate" | "too_many" | "invalid_limit">> {
  const n = cleanName(input.name);
  if (n.length < 1 || n.length > 30) return { ok: false, reason: "invalid_name" };
  const l = cleanLimits(input.limits);
  if (!l) return { ok: false, reason: "invalid_limit" };
  return inTx(d, async (tx) => {
    const row = await ownedType(tx, orgId, typeId);
    if (!row || row.event.status === "closed") return { ok: false, reason: "not_found" } as NotFound;
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"ticket-categories:" + typeId}))`);
    const list = await tx.select({ name: ticketPhaseCategories.name, sortOrder: ticketPhaseCategories.sortOrder }).from(ticketPhaseCategories).where(eq(ticketPhaseCategories.typeId, typeId));
    if (list.length >= MAX_CATEGORIES) return { ok: false, reason: "too_many" } as const;
    if (list.some((c) => c.name.toLowerCase() === n.toLowerCase())) return { ok: false, reason: "duplicate" } as const;
    const id = newId("ticketPhaseCategory");
    await tx.insert(ticketPhaseCategories).values({ id, typeId, name: n, sortOrder: Math.max(-1, ...list.map((c) => c.sortOrder)) + 1, limitPerPerformance: l.perPerformance, limitPerformances: l.performances, limitTotal: l.total });
    await recordAuditLog({ actorUserId, orgId, action: "ticket_category.add", targetType: "ticket_events", targetId: row.event.id, detail: { type: row.type.name, name: n, ...l } }, tx);
    return { ok: true, categoryId: id } as const;
  });
}

/** 区分の名前と制限を変更する(すぐ反映される。予約済みのチケットは、そのまま) */
export async function updateCategory(
  d: TicketDb,
  orgId: string,
  categoryId: string,
  input: { name: string; limits: LimitInput },
  actorUserId: string,
): Promise<{ ok: true } | NotFound | Failure<"invalid_name" | "duplicate" | "invalid_limit">> {
  const n = cleanName(input.name);
  if (n.length < 1 || n.length > 30) return { ok: false, reason: "invalid_name" };
  const l = cleanLimits(input.limits);
  if (!l) return { ok: false, reason: "invalid_limit" };
  const row = await ownedCategory(d, orgId, categoryId);
  if (!row || row.event.status === "closed") return { ok: false, reason: "not_found" };
  const others = await d.select({ name: ticketPhaseCategories.name }).from(ticketPhaseCategories).where(and(eq(ticketPhaseCategories.typeId, row.type.id), sql`${ticketPhaseCategories.id} <> ${categoryId}`));
  if (others.some((o) => o.name.toLowerCase() === n.toLowerCase())) return { ok: false, reason: "duplicate" };
  await d.update(ticketPhaseCategories).set({ name: n, limitPerPerformance: l.perPerformance, limitPerformances: l.performances, limitTotal: l.total }).where(eq(ticketPhaseCategories.id, categoryId));
  await recordAuditLog({ actorUserId, orgId, action: "ticket_category.update", targetType: "ticket_events", targetId: row.event.id, detail: { type: row.type.name, name: n, ...l } });
  return { ok: true };
}

/** 区分の表示順を 1 つ上げる、または下げる */
export async function moveCategory(d: TicketDb, orgId: string, categoryId: string, direction: "up" | "down"): Promise<{ ok: true } | NotFound> {
  return inTx(d, async (tx) => {
    const row = await ownedCategory(tx, orgId, categoryId);
    if (!row || row.event.status === "closed") return { ok: false, reason: "not_found" } as NotFound;
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"ticket-categories:" + row.type.id}))`);
    const list = await tx.select({ id: ticketPhaseCategories.id }).from(ticketPhaseCategories).where(eq(ticketPhaseCategories.typeId, row.type.id)).orderBy(asc(ticketPhaseCategories.sortOrder), asc(ticketPhaseCategories.createdAt));
    const i = list.findIndex((c) => c.id === categoryId);
    const j = direction === "up" ? i - 1 : i + 1;
    if (i < 0 || j < 0 || j >= list.length) return { ok: true } as const;
    [list[i], list[j]] = [list[j], list[i]];
    for (let k = 0; k < list.length; k++) await tx.update(ticketPhaseCategories).set({ sortOrder: k }).where(eq(ticketPhaseCategories.id, list[k].id));
    return { ok: true } as const;
  });
}

/** 区分を削除する。すでに申込に使われた区分は削除できない(名前を変えるか、制限を変える) */
export async function deleteCategory(d: TicketDb, orgId: string, categoryId: string, actorUserId: string): Promise<{ ok: true } | NotFound | Failure<"in_use">> {
  return inTx(d, async (tx) => {
    const row = await ownedCategory(tx, orgId, categoryId);
    if (!row || row.event.status === "closed") return { ok: false, reason: "not_found" } as NotFound;
    const [{ used }] = await tx.select({ used: sql<number>`count(*)::int` }).from(ticketOrders).where(eq(ticketOrders.categoryId, categoryId));
    if (used > 0) return { ok: false, reason: "in_use", detail: { used } } as const;
    await tx.delete(ticketPhaseCategories).where(eq(ticketPhaseCategories.id, categoryId));
    await recordAuditLog({ actorUserId, orgId, action: "ticket_category.delete", targetType: "ticket_events", targetId: row.event.id, detail: { type: row.type.name, name: row.category.name } }, tx);
    return { ok: true } as const;
  });
}

/**
 * 販売スケジュール(種別 x 公演の表)。開始日時、終了日時、状態(受付中、受付前、終了、未設定)を、DB の now() で判定して返す。
 * 状態は、入口の判定と同じ条件(公演の公開、受付締切を含む)。
 */
export async function getScheduleView(d: TicketDb, orgId: string, eventId: string) {
  const e = await ownedEvent(d, orgId, eventId);
  if (!e) return null;
  const rows = await d.execute<{
    type_id: string; type_name: string; has_pass: boolean; link_key: string | null;
    performance_id: string; title: string; perf_status: string; phase_id: string;
    starts_at: string | Date | null; ends_at: string | Date | null; status: "open" | "before" | "ended" | "unset" | "unavailable";
  }>(sql`
    SELECT t.id AS type_id, t.name AS type_name, (t.passphrase_hash IS NOT NULL) AS has_pass, t.link_key,
           p.id AS performance_id, p.title, p.status AS perf_status, ph.id AS phase_id, ph.starts_at, ph.ends_at,
           CASE
             WHEN ph.starts_at IS NULL THEN 'unset'
             WHEN p.status <> 'published' THEN 'unavailable'
             WHEN ph.starts_at > now() THEN 'before'
             WHEN (ph.ends_at IS NOT NULL AND ph.ends_at <= now()) OR (p.reservation_closes_at IS NOT NULL AND p.reservation_closes_at <= now()) THEN 'ended'
             ELSE 'open' END AS status
      FROM ticket_phase_types t
      JOIN ticket_phases ph ON ph.type_id = t.id
      JOIN ticket_performances p ON p.id = ph.performance_id
     WHERE t.event_id = ${eventId}
     ORDER BY t.sort_order, t.created_at, p.sort_order, p.starts_at`);
  const date = (v: string | Date | null) => (v ? new Date(v) : null);
  return rows.map((r) => ({
    typeId: r.type_id, typeName: r.type_name, hasPassphrase: r.has_pass, linkKey: r.link_key,
    performanceId: r.performance_id, title: r.title, performanceStatus: r.perf_status, phaseId: r.phase_id,
    startsAt: date(r.starts_at), endsAt: date(r.ends_at), status: r.status,
  }));
}

/** 種別の価格(1 枚あたり、円)の上限。入力ミス(桁の間違い)を防ぐ */
export const MAX_PRICE_YEN = 1_000_000;

/**
 * 種別の価格(円)を設定する。0 は無料(振込の案内を出さない)。
 * 予約済みの人には影響しない(予約時点の単価を、予約に保存しているため)。
 */
export async function setPhaseTypePrice(
  d: TicketDb,
  orgId: string,
  typeId: string,
  priceYen: number,
  actorUserId: string,
): Promise<{ ok: true } | NotFound | Failure<"invalid_price">> {
  if (!Number.isInteger(priceYen) || priceYen < 0 || priceYen > MAX_PRICE_YEN) return { ok: false, reason: "invalid_price" };
  const row = await ownedType(d, orgId, typeId);
  if (!row || row.event.status === "closed") return { ok: false, reason: "not_found" };
  await d.update(ticketPhaseTypes).set({ priceYen }).where(eq(ticketPhaseTypes.id, typeId));
  await recordAuditLog({ actorUserId, orgId, action: "ticket_price.set", targetType: "ticket_events", targetId: row.event.id, detail: { name: row.type.name, priceYen } });
  return { ok: true };
}

/** 振込先の「補足」(自由な文章。空欄は未設定)を設定する。口座の情報はコードに持たず、イベントごとに管理画面で入力する */
export async function setPaymentGuide(
  d: TicketDb,
  orgId: string,
  eventId: string,
  guide: string,
  actorUserId: string,
): Promise<{ ok: true } | NotFound | Failure<"closed" | "too_long">> {
  const text = guide.replace(/\r\n/g, "\n").trim();
  if (text.length > PAYMENT_GUIDE_MAX) return { ok: false, reason: "too_long" };
  const e = await ownedEvent(d, orgId, eventId);
  if (!e) return { ok: false, reason: "not_found" };
  if (e.status === "closed") return { ok: false, reason: "closed" };
  await d.update(ticketEvents).set({ paymentGuide: text || null }).where(eq(ticketEvents.id, eventId));
  // 案内文そのものは記録しない(口座の情報を含むため)
  await recordAuditLog({ actorUserId, orgId, action: "ticket_payment_guide.set", targetType: "ticket_events", targetId: eventId, detail: { cleared: !text } });
  return { ok: true };
}

/**
 * 振込先の口座の項目(銀行名、支店名、口座の種類、口座番号、口座名義)を設定する。すべて空欄にすると、未設定に戻す。
 * 一部だけの入力は受け付けない(incomplete)。口座の値そのものは、監査ログに残さない。
 */
export async function setBankAccount(
  d: TicketDb,
  orgId: string,
  eventId: string,
  input: { bankName: string; branchName: string; accountType: string; accountNumber: string; accountHolder: string },
  actorUserId: string,
): Promise<{ ok: true } | NotFound | Failure<"closed" | "incomplete" | "invalid_type" | "invalid_number" | "too_long">> {
  const c = cleanBankInput(input);
  if (!c.ok) return { ok: false, reason: c.reason };
  const e = await ownedEvent(d, orgId, eventId);
  if (!e) return { ok: false, reason: "not_found" };
  if (e.status === "closed") return { ok: false, reason: "closed" };
  await d
    .update(ticketEvents)
    .set({
      bankName: c.bank?.bankName ?? null,
      bankBranch: c.bank?.branchName ?? null,
      bankAccountType: c.bank?.accountType ?? null,
      bankAccountNumber: c.bank?.accountNumber ?? null,
      bankAccountHolder: c.bank?.accountHolder ?? null,
    })
    .where(eq(ticketEvents.id, eventId));
  await recordAuditLog({ actorUserId, orgId, action: "ticket_bank_account.set", targetType: "ticket_events", targetId: eventId, detail: { cleared: !c.bank } });
  return { ok: true };
}

/** 問い合わせ先の案内文を設定する(空欄は未設定)。事務局のメールアドレスなどは、コードに持たず、イベントごとに管理画面で入力する */
export async function setContactGuide(
  d: TicketDb,
  orgId: string,
  eventId: string,
  guide: string,
  actorUserId: string,
): Promise<{ ok: true } | NotFound | Failure<"closed" | "too_long">> {
  const text = guide.replace(/\r\n/g, "\n").trim();
  if (text.length > CONTACT_GUIDE_MAX) return { ok: false, reason: "too_long" };
  const e = await ownedEvent(d, orgId, eventId);
  if (!e) return { ok: false, reason: "not_found" };
  if (e.status === "closed") return { ok: false, reason: "closed" };
  await d.update(ticketEvents).set({ contactGuide: text || null }).where(eq(ticketEvents.id, eventId));
  // 案内文そのもの(連絡先)は記録しない
  await recordAuditLog({ actorUserId, orgId, action: "ticket_contact_guide.set", targetType: "ticket_events", targetId: eventId, detail: { cleared: !text } });
  return { ok: true };
}

// --- 座席の管理(予約不可席、確保席) ---

/** 予約不可席(関係者席など)の設定と解除。仮押さえ中、予約済みの席は変えない(skipped に入る) */
export async function setSeatsBlocked(
  d: TicketDb,
  orgId: string,
  performanceId: string,
  seatIds: string[],
  blocked: boolean,
  actorUserId: string,
): Promise<{ ok: true; changed: number; skipped: string[] } | NotFound> {
  return inTx(d, async (tx) => {
    const row = await ownedPerformance(tx, orgId, performanceId);
    if (!row || row.event.status === "closed") return { ok: false, reason: "not_found" } as NotFound;
    const rows = await tx
      .select({
        seatId: pseats.seatId,
        status: pseats.status,
        expired: sql<boolean>`${pseats.holdExpiresAt} IS NOT NULL AND ${pseats.holdExpiresAt} < now()`,
      })
      .from(pseats)
      .where(and(eq(pseats.performanceId, performanceId), inArray(pseats.seatId, seatIds)))
      .orderBy(asc(pseats.seatId))
      .for("update");
    const can = (r: (typeof rows)[number]) =>
      blocked ? r.status === "available" || (r.status === "held" && r.expired) : r.status === "blocked";
    const targets = rows.filter(can).map((r) => r.seatId);
    if (targets.length > 0) {
      await tx
        .update(pseats)
        .set(blocked ? { status: "blocked", holdSessionId: null, holdExpiresAt: null } : { status: "available" })
        .where(and(eq(pseats.performanceId, performanceId), inArray(pseats.seatId, targets)));
    }
    await recordAuditLog(
      { actorUserId, orgId, action: blocked ? "ticket_seat.block" : "ticket_seat.unblock", targetType: "ticket_performances", targetId: performanceId, detail: { count: targets.length } },
      tx,
    );
    return { ok: true, changed: targets.length, skipped: seatIds.filter((id) => !targets.includes(id)) } as const;
  });
}

/**
 * 管理者の確保席の発券。メールアドレスなしで、座席ごとの QR チケットを発行する(予約者情報を入力する代理予約は設けない)。
 * 空きの席だけが対象。仮押さえ中、予約済み、予約不可席は発券できない(skipped に入る)。
 * labelId は、確保席のラベル(任意。そのイベントのラベルだけ指定できる)。
 * note は、事務局用のメモ(任意。common は全席の共通、bySeat は席ごと。席ごとが優先)。200 字を超えるときは invalid_note で、何も発券しない。
 */
export async function issueAdminTickets(
  d: TicketDb,
  orgId: string,
  performanceId: string,
  seatIds: string[],
  actorUserId: string,
  labelId?: string | null,
  note?: { common?: string | null; bySeat?: ReadonlyMap<string, string> },
): Promise<{ ok: true; tickets: { id: string; seatId: string; token: string }[]; skipped: string[] } | NotFound | Failure<"invalid_label" | "invalid_note">> {
  const common = cleanSeatNote(note?.common);
  if (common === "too_long") return { ok: false, reason: "invalid_note" };
  const noteOf = new Map<string, string | null>();
  for (const [seatId, raw] of note?.bySeat ?? []) {
    const c = cleanSeatNote(raw);
    if (c === "too_long") return { ok: false, reason: "invalid_note" };
    if (c) noteOf.set(seatId, c);
  }
  return inTx(d, async (tx) => {
    const row = await ownedPerformance(tx, orgId, performanceId);
    if (!row || row.event.status === "closed") return { ok: false, reason: "not_found" } as NotFound;
    let labelName: string | undefined;
    if (labelId) {
      const [l] = await tx.select({ name: ticketSeatLabels.name }).from(ticketSeatLabels).where(and(eq(ticketSeatLabels.id, labelId), eq(ticketSeatLabels.eventId, row.event.id)));
      if (!l) return { ok: false, reason: "invalid_label" } as const;
      labelName = l.name;
    }
    const rows = await tx
      .select({
        seatId: pseats.seatId,
        status: pseats.status,
        expired: sql<boolean>`${pseats.holdExpiresAt} IS NOT NULL AND ${pseats.holdExpiresAt} < now()`,
      })
      .from(pseats)
      .where(and(eq(pseats.performanceId, performanceId), inArray(pseats.seatId, seatIds)))
      .orderBy(asc(pseats.seatId))
      .for("update");
    const targets = rows.filter((r) => r.status === "available" || (r.status === "held" && r.expired)).map((r) => r.seatId);
    const tickets = targets.map((seatId) => ({ id: newId("ticketTicket"), seatId, token: randomToken() }));
    if (tickets.length > 0) {
      await tx.insert(ticketTickets).values(
        tickets.map((t) => ({ id: t.id, performanceId, seatId: t.seatId, reservationId: null, kind: "admin" as const, labelId: labelId || null, note: noteOf.get(t.seatId) ?? common, token: t.token })),
      );
      for (const t of tickets) {
        await tx
          .update(pseats)
          .set({ status: "admin_held", holdSessionId: null, holdExpiresAt: null, ticketId: t.id })
          .where(and(eq(pseats.performanceId, performanceId), eq(pseats.seatId, t.seatId)));
      }
    }
    await recordAuditLog({ actorUserId, orgId, action: "ticket.admin_issue", targetType: "ticket_performances", targetId: performanceId, detail: { count: tickets.length, ...(labelName ? { label: labelName } : {}), ...(tickets.some((t) => noteOf.get(t.seatId) ?? common) ? { withNote: tickets.filter((t) => noteOf.get(t.seatId) ?? common).length } : {}) } }, tx);
    return { ok: true, tickets, skipped: seatIds.filter((id) => !targets.includes(id)) } as const;
  });
}

/**
 * 確保席のメモを設定する(事務局用。note が null、または空なら消す)。管理者の確保席(kind = admin)だけが対象で、取り消し済みの席も変えられる。
 * 団体の絞り込みは、チケットの公演のイベントの団体で行う(他の団体のチケットは変えられない)。
 * 監査ログには、変えた席の数だけを残す(メモの本文は入れない)。
 */
export async function setTicketNotes(
  d: TicketDb,
  orgId: string,
  performanceId: string,
  ticketIds: string[],
  rawNote: string | null,
  actorUserId: string,
): Promise<{ ok: true; changed: number } | NotFound | Failure<"invalid_note" | "nothing_selected">> {
  const note = cleanSeatNote(rawNote);
  if (note === "too_long") return { ok: false, reason: "invalid_note" };
  if (ticketIds.length === 0) return { ok: false, reason: "nothing_selected" };
  return inTx(d, async (tx) => {
    const row = await ownedPerformance(tx, orgId, performanceId);
    if (!row) return { ok: false, reason: "not_found" } as NotFound;
    const targets = await tx
      .select({ id: ticketTickets.id })
      .from(ticketTickets)
      .where(and(eq(ticketTickets.performanceId, performanceId), eq(ticketTickets.kind, "admin"), inArray(ticketTickets.id, ticketIds.slice(0, 1000))))
      .orderBy(asc(ticketTickets.id))
      .for("update");
    if (targets.length === 0) return { ok: false, reason: "not_found" } as NotFound;
    await tx.update(ticketTickets).set({ note }).where(inArray(ticketTickets.id, targets.map((t) => t.id)));
    await recordAuditLog({ actorUserId, orgId, action: "ticket_seat.note", targetType: "ticket_performances", targetId: performanceId, detail: { count: targets.length, cleared: note === null } }, tx);
    return { ok: true, changed: targets.length } as const;
  });
}

// --- 予約の一覧と取り消し ---

/** お名前の同一判定のキー(NFKC、空白除去、大文字小文字を区別しない) */
export const nameKey = (name: string) => name.normalize("NFKC").replace(/\s+/g, "").toLowerCase();

/** LIKE の特殊文字(% _ \\)を、文字そのものとして検索するための退避 */
const likeEscape = (v: string) => v.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * 予約の一覧(公演ごと)。この公演を含む申込を、申込単位で返す。q を渡すと、予約番号、メールアドレス、お名前の部分一致(大文字小文字を区別しない)で絞り込む。
 * 申込が複数の公演にまたがるときは、申込全体の席数(orderSeats)、公演数(orderPerformances)、合計金額(単価 x 申込全体の有効な席数)も返す。
 * 期限切れは、未入金で期限(DB の now())を過ぎたもの。tickets は、この公演の座席だけ。
 */
export async function listReservations(d: TicketDb, orgId: string, performanceId: string, q?: string, categoryId?: string) {
  const row = await ownedPerformance(d, orgId, performanceId);
  if (!row) return null;
  const needle = q?.trim();
  const O = ticketOrders;
  const rs = await d
    .select({
      id: O.id,
      reservationId: ticketReservations.id,
      email: O.email,
      applicantName: O.applicantName,
      code: O.reservationCode,
      phaseName: sql<string>`${ticketPhaseTypes.name} || COALESCE(' ' || (SELECT c.name FROM ticket_phase_categories c WHERE c.id = ticket_orders.category_id), '')`,
      categoryId: O.categoryId,
      categoryName: sql<string | null>`(SELECT c.name FROM ticket_phase_categories c WHERE c.id = ticket_orders.category_id)`,
      createdAt: O.createdAt,
      unitPriceYen: O.unitPriceYen,
      paymentStatus: O.paymentStatus,
      paymentDueAt: O.paymentDueAt,
      paidAt: O.paidAt,
      // 入金確認メールの送信の状況(メールログから引く)。テーブル名は、列名の取り違えを避けるため直接書く
      confirmMailSent: sql<boolean>`EXISTS (SELECT 1 FROM ticket_mail_logs m WHERE m.order_id = ticket_orders.id AND m.kind = 'payment_confirmed' AND m.status = 'sent')`,
      confirmMailFailed: sql<boolean>`EXISTS (SELECT 1 FROM ticket_mail_logs m WHERE m.order_id = ticket_orders.id AND m.kind = 'payment_confirmed' AND m.status = 'failed')`,
      agreedAt: O.agreedAt,
      agreementVersion: O.agreementVersion,
      // お振込みのご連絡(お客様の申告。申込につき最新の 1 件)。なければ NULL
      noticePayerName: ticketPaymentNotices.payerName,
      noticePaidOn: ticketPaymentNotices.paidOn,
      noticeMemo: ticketPaymentNotices.memo,
      noticeUpdatedAt: ticketPaymentNotices.updatedAt,
      overdue: sql<boolean>`${O.paymentStatus} = 'unpaid' AND ${O.paymentDueAt} IS NOT NULL AND ${O.paymentDueAt} < now()`,
      orderSeats: sql<number>`(SELECT count(*)::int FROM ticket_tickets t JOIN ticket_reservations r2 ON r2.id = t.reservation_id WHERE r2.order_id = ticket_orders.id AND t.status = 'valid')`,
      orderPerformances: sql<number>`(SELECT count(*)::int FROM ticket_reservations r2 WHERE r2.order_id = ticket_orders.id)`,
    })
    .from(ticketReservations)
    .innerJoin(O, eq(O.id, ticketReservations.orderId))
    .innerJoin(ticketPhases, eq(ticketPhases.id, ticketReservations.phaseId))
    .innerJoin(ticketPhaseTypes, eq(ticketPhaseTypes.id, ticketPhases.typeId))
    .leftJoin(ticketPaymentNotices, eq(ticketPaymentNotices.orderId, O.id))
    .where(
      and(
        eq(ticketReservations.performanceId, performanceId),
        categoryId ? eq(O.categoryId, categoryId) : undefined,
        needle
          ? sql`(${O.reservationCode} ILIKE ${`%${likeEscape(needle)}%`} OR ${O.email} ILIKE ${`%${likeEscape(needle)}%`} OR ${O.applicantName} ILIKE ${`%${likeEscape(needle)}%`})`
          : undefined,
      ),
    )
    .orderBy(desc(O.createdAt));
  const ts = await d
    .select({
      id: ticketTickets.id,
      reservationId: ticketTickets.reservationId,
      kind: ticketTickets.kind,
      token: ticketTickets.token,
      labelId: ticketTickets.labelId,
      labelName: ticketSeatLabels.name,
      // 事務局用のメモ(確保席だけ。予約のチケットは常に NULL)。管理画面だけで使う
      note: ticketTickets.note,
      status: ticketTickets.status,
      cancelledBy: ticketTickets.cancelledBy,
      checkedInAt: ticketTickets.checkedInAt,
      section: ticketSeats.section,
      rowNo: ticketSeats.rowNo,
      seatNo: ticketSeats.seatNo,
    })
    .from(ticketTickets)
    .innerJoin(ticketSeats, eq(ticketSeats.id, ticketTickets.seatId))
    .leftJoin(ticketSeatLabels, eq(ticketSeatLabels.id, ticketTickets.labelId))
    .where(eq(ticketTickets.performanceId, performanceId))
    .orderBy(asc(ticketSeats.rowNo), asc(ticketSeats.seatNo));
  // 内部メモ(お客様には見せない。古い順)。この一覧の申込の分だけ引く
  const orderIds = [...new Set(rs.map((r) => r.id))];
  const noteRows = orderIds.length
    ? await d
        .select({ id: ticketOrderNotes.id, orderId: ticketOrderNotes.orderId, body: ticketOrderNotes.body, createdAt: ticketOrderNotes.createdAt, actorName: users.name })
        .from(ticketOrderNotes)
        .leftJoin(users, eq(users.id, ticketOrderNotes.actorUserId))
        .where(inArray(ticketOrderNotes.orderId, orderIds))
        .orderBy(asc(ticketOrderNotes.createdAt))
    : [];
  // 同姓同名の目印: 同じイベント(公演をまたぐ。団体は ownedPerformance で確認済み)の中で、整形後のお名前が同じ申込の数
  const eventNames = await d.select({ name: O.applicantName }).from(O).where(eq(O.eventId, row.event.id));
  const nameCounts = new Map<string, number>();
  for (const n of eventNames) nameCounts.set(nameKey(n.name), (nameCounts.get(nameKey(n.name)) ?? 0) + 1);
  return {
    reservations: rs.map((r) => {
      const tickets = ts.filter((t) => t.reservationId === r.reservationId);
      const validCount = tickets.filter((t) => t.status === "valid").length;
      return { ...r, tickets, validCount, totalYen: r.unitPriceYen * r.orderSeats, sameNameCount: nameCounts.get(nameKey(r.applicantName)) ?? 1, notes: noteRows.filter((n) => n.orderId === r.id) };
    }),
    adminTickets: ts.filter((t) => t.kind === "admin"),
  };
}

/**
 * 入金の状態を変える(銀行の明細と突き合わせた結果を、管理者が手で記録する)。申込全体に効く(全公演)。
 * paid = true で「入金済み」(入金日時を記録。**チケットを発行**し、発行のメールを送る)、false で「未入金に戻す」(発行を取り消す。入場済みのチケットがあるときは、できない)。支払い不要(単価 0)の申込は変えられない。
 * 団体の絞り込みは、申込 → イベントの団体で行う。すでにその状態なら、何も変えず成功とする(二重クリックの対策)。
 */
export async function setPaymentStatus(
  d: TicketDb,
  orgId: string,
  orderId: string,
  paid: boolean,
  actorUserId: string,
): Promise<{ ok: true; changed: boolean; mail: "sent" | "failed" | "none" } | NotFound | Failure<"not_required" | "checked_in">> {
  const res = await inTx(d, async (tx) => {
    const [r] = await tx
      .select({ id: ticketOrders.id, status: ticketOrders.paymentStatus, eventId: ticketOrders.eventId })
      .from(ticketOrders)
      .innerJoin(ticketEvents, eq(ticketEvents.id, ticketOrders.eventId))
      .where(and(eq(ticketOrders.id, orderId), eq(ticketEvents.orgId, orgId)))
      .for("update", { of: ticketOrders });
    if (!r) return { ok: false, reason: "not_found" } as NotFound;
    if (r.status === "not_required") return { ok: false, reason: "not_required" } as const;
    const target = paid ? "paid" : "unpaid";
    if (r.status === target) return { ok: true, changed: false } as const;
    // 入金の確認で、チケットを発行する。発行を取り消す(未入金に戻す)のは、入場済みのチケットがないときだけ
    if (!paid) {
      const used = await tx.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM ticket_tickets t JOIN ticket_reservations r ON r.id = t.reservation_id WHERE r.order_id = ${orderId} AND t.checked_in_at IS NOT NULL`);
      if ((used[0]?.n ?? 0) > 0) return { ok: false, reason: "checked_in" } as const;
    }
    await tx
      .update(ticketOrders)
      .set({ paymentStatus: target, paidAt: paid ? sql`now()` : null })
      .where(eq(ticketOrders.id, orderId));
    await recordAuditLog(
      { actorUserId, orgId, action: paid ? "ticket_payment.mark_paid" : "ticket_payment.mark_unpaid", targetType: "ticket_events", targetId: r.eventId, detail: { orderId } },
      tx,
    );
    return { ok: true, changed: true } as const;
  });
  if (!res.ok) return res;
  // 未入金から入金済みに変わったときだけ、確認メールを(申込で 1 通)送る。送信の失敗は、入金済みの状態に影響させない(戻さない)。
  if (!(res.changed && paid)) return { ok: true, changed: res.changed, mail: "none" };
  const mail = await sendPaymentConfirmed(d, orderId);
  return { ok: true, changed: true, mail };
}

/** チケット発行のメールを作って送る(入金確認メール。申込で 1 通。全公演の座席と QR のリンク)。有効な座席がない申込(すべて取り消し済み)には送らない(none) */
async function sendPaymentConfirmed(d: TicketDb, orderId: string): Promise<"sent" | "failed" | "none"> {
  try {
    const [o] = await d
      .select({
        email: ticketOrders.email,
        code: ticketOrders.reservationCode,
        eventName: ticketEvents.name,
        hallName: ticketHalls.name,
        contactGuide: ticketEvents.contactGuide,
      })
      .from(ticketOrders)
      .innerJoin(ticketEvents, eq(ticketEvents.id, ticketOrders.eventId))
      .leftJoin(ticketHalls, eq(ticketHalls.id, ticketEvents.hallId))
      .where(eq(ticketOrders.id, orderId));
    if (!o) return "none";
    const rows = await d
      .select({
        performanceId: ticketPerformances.id,
        title: ticketPerformances.title,
        description: ticketPerformances.description,
        doorsAt: ticketPerformances.doorsAt,
        startsAt: ticketPerformances.startsAt,
        endsAt: ticketPerformances.endsAt,
        sortOrder: ticketPerformances.sortOrder,
        phaseName: sql<string>`${ticketPhaseTypes.name} || COALESCE(' ' || (SELECT c.name FROM ticket_phase_categories c WHERE c.id = ticket_orders.category_id), '')`,
        token: ticketTickets.token,
        section: ticketSeats.section,
        rowNo: ticketSeats.rowNo,
        seatNo: ticketSeats.seatNo,
      })
      .from(ticketReservations)
      .innerJoin(ticketOrders, eq(ticketOrders.id, ticketReservations.orderId))
      .innerJoin(ticketTickets, eq(ticketTickets.reservationId, ticketReservations.id))
      .innerJoin(ticketSeats, eq(ticketSeats.id, ticketTickets.seatId))
      .innerJoin(ticketPerformances, eq(ticketPerformances.id, ticketReservations.performanceId))
      .innerJoin(ticketPhases, eq(ticketPhases.id, ticketReservations.phaseId))
      .innerJoin(ticketPhaseTypes, eq(ticketPhaseTypes.id, ticketPhases.typeId))
      .where(and(eq(ticketReservations.orderId, orderId), eq(ticketTickets.status, "valid")))
      .orderBy(asc(ticketPerformances.sortOrder), asc(ticketPerformances.startsAt), asc(ticketSeats.rowNo), asc(ticketSeats.seatNo));
    if (rows.length === 0) return "none";
    const performances: Parameters<typeof paymentConfirmedMail>[0]["performances"] = [];
    for (const r of rows) {
      let g = performances.find((x) => x.title === r.title && x.startsAt?.getTime() === r.startsAt?.getTime());
      if (!g) performances.push((g = { title: r.title, description: r.description, doorsAt: r.doorsAt, startsAt: r.startsAt, endsAt: r.endsAt, tickets: [] }));
      g.tickets.push({ label: seatLabel(r), token: r.token });
    }
    const out = await deliver(d, {
      performanceId: rows[0].performanceId,
      orderId,
      kind: "payment_confirmed",
      to: o.email,
      mail: paymentConfirmedMail({
        eventName: o.eventName,
        hallName: o.hallName ?? DEFAULT_HALL_NAME,
        reservationCode: o.code,
        phaseName: rows[0].phaseName,
        performances,
        contactGuide: o.contactGuide,
      }),
    });
    return out.sent ? "sent" : "failed";
  } catch {
    return "failed";
  }
}

// --- お客様からの問い合わせ対応(メールの再送、メールアドレスの修正、内部メモ) ---

/**
 * 申込の確認メール(申込受付、振込案内)を作り直して送る。管理リンクは、DB にハッシュしかなく、元のリンクを復元できないため、
 * 新しい管理リンクを発行して(トークンを入れ替えて)、そのリンクをメールに載せる。以前のメールの管理リンクは、使えなくなる。
 * 送信に失敗したときは、トークンを元に戻す(以前のリンクが、使えないままにならないように)。
 */
async function sendReservationMail(d: TicketDb, orderId: string): Promise<"sent" | "failed" | "none"> {
  const [o] = await d
    .select({
      eventId: ticketOrders.eventId,
      email: ticketOrders.email,
      code: ticketOrders.reservationCode,
      applicantName: ticketOrders.applicantName,
      unitPriceYen: ticketOrders.unitPriceYen,
      paymentDueAt: ticketOrders.paymentDueAt,
      oldHash: ticketOrders.manageTokenHash,
      eventName: ticketEvents.name,
      paymentGuide: ticketEvents.paymentGuide,
      contactGuide: ticketEvents.contactGuide,
      bankName: ticketEvents.bankName,
      bankBranch: ticketEvents.bankBranch,
      bankAccountType: ticketEvents.bankAccountType,
      bankAccountNumber: ticketEvents.bankAccountNumber,
      bankAccountHolder: ticketEvents.bankAccountHolder,
    })
    .from(ticketOrders)
    .innerJoin(ticketEvents, eq(ticketEvents.id, ticketOrders.eventId))
    .where(eq(ticketOrders.id, orderId));
  if (!o) return "none";
  const rows = await d
    .select({
      performanceId: ticketPerformances.id,
      title: ticketPerformances.title,
      doorsAt: ticketPerformances.doorsAt,
      startsAt: ticketPerformances.startsAt,
      phaseName: sql<string>`${ticketPhaseTypes.name} || COALESCE(' ' || (SELECT c.name FROM ticket_phase_categories c WHERE c.id = ticket_orders.category_id), '')`,
      section: ticketSeats.section,
      rowNo: ticketSeats.rowNo,
      seatNo: ticketSeats.seatNo,
    })
    .from(ticketReservations)
    .innerJoin(ticketOrders, eq(ticketOrders.id, ticketReservations.orderId))
    .innerJoin(ticketTickets, eq(ticketTickets.reservationId, ticketReservations.id))
    .innerJoin(ticketSeats, eq(ticketSeats.id, ticketTickets.seatId))
    .innerJoin(ticketPerformances, eq(ticketPerformances.id, ticketReservations.performanceId))
    .innerJoin(ticketPhases, eq(ticketPhases.id, ticketReservations.phaseId))
    .innerJoin(ticketPhaseTypes, eq(ticketPhaseTypes.id, ticketPhases.typeId))
    .where(and(eq(ticketReservations.orderId, orderId), eq(ticketTickets.status, "valid")))
    .orderBy(asc(ticketPerformances.sortOrder), asc(ticketPerformances.startsAt), asc(ticketSeats.rowNo), asc(ticketSeats.seatNo));
  if (rows.length === 0) return "none";
  const performances: Parameters<typeof reservationMail>[0]["performances"] = [];
  for (const r of rows) {
    let g = performances.find((x) => x.title === r.title && x.startsAt?.getTime() === r.startsAt?.getTime());
    if (!g) performances.push((g = { title: r.title, doorsAt: r.doorsAt, startsAt: r.startsAt, seatLabels: [] }));
    g.seatLabels.push(seatLabel(r));
  }
  const manageToken = randomToken();
  const newHash = sha256Hex(manageToken);
  await d.update(ticketOrders).set({ manageTokenHash: newHash }).where(eq(ticketOrders.id, orderId));
  try {
    const out = await deliver(d, {
      performanceId: rows[0].performanceId,
      orderId,
      kind: "confirmation",
      to: o.email,
      mail: reservationMail({
        eventName: o.eventName,
        performances,
        reservationCode: o.code,
        manageToken,
        applicantName: o.applicantName,
        phaseName: rows[0].phaseName,
        unitPriceYen: o.unitPriceYen,
        paymentDueAt: o.paymentDueAt,
        bank: bankFromRow(o),
        paymentGuide: o.paymentGuide,
        contactGuide: o.contactGuide,
      }),
    });
    if (out.sent) return "sent";
  } catch {
    // 下で、トークンを戻す
  }
  await d.update(ticketOrders).set({ manageTokenHash: o.oldHash }).where(and(eq(ticketOrders.id, orderId), eq(ticketOrders.manageTokenHash, newHash)));
  return "failed";
}

/**
 * 管理者が、お客様へのメールを再送する(メール未達、紛失の問い合わせ対応)。
 * - confirmation: 申込受付、振込案内のメール(未入金、または支払い不要の申込だけ。入金済みは already_paid。チケットが必要なときは、チケット発行のメールを使う)。管理リンクが新しくなる。
 * - payment_confirmed: チケット発行のメール(入金済みの申込だけ。それ以外は not_paid)。
 * 有効な座席がない申込(すべて取り消し済み)は、no_tickets。送信の失敗は、failed(配信履歴に残る)。
 * 監査ログには、送信先のメールアドレスを残さない(申込の ID と、結果だけ)。
 */
export async function resendOrderMail(
  d: TicketDb,
  orgId: string,
  orderId: string,
  kind: "confirmation" | "payment_confirmed",
  actorUserId: string,
): Promise<{ ok: true; mail: "sent" | "failed" } | NotFound | Failure<"not_paid" | "already_paid" | "no_tickets">> {
  const [o] = await d
    .select({ status: ticketOrders.paymentStatus, eventId: ticketOrders.eventId })
    .from(ticketOrders)
    .innerJoin(ticketEvents, eq(ticketEvents.id, ticketOrders.eventId))
    .where(and(eq(ticketOrders.id, orderId), eq(ticketEvents.orgId, orgId)));
  if (!o) return { ok: false, reason: "not_found" };
  if (kind === "payment_confirmed" && o.status !== "paid") return { ok: false, reason: "not_paid" };
  if (kind === "confirmation" && o.status === "paid") return { ok: false, reason: "already_paid" };
  const mail = kind === "payment_confirmed" ? await sendPaymentConfirmed(d, orderId) : await sendReservationMail(d, orderId);
  if (mail === "none") return { ok: false, reason: "no_tickets" };
  await recordAuditLog({ actorUserId, orgId, action: "ticket_mail.resend", targetType: "ticket_events", targetId: o.eventId, detail: { orderId, kind, result: mail, ...(kind === "confirmation" ? { manageLinkRenewed: mail === "sent" } : {}) } });
  return { ok: true, mail };
}

/**
 * 申込のメールアドレスを修正する(入力の間違い、メール未達の対応)。
 * - 形式を確かめ(小文字に正規化)、同じイベントの、他の申込と同じアドレスは duplicate(購入の制限は、メールアドレスごとに合算するため、別の申込のアドレスへ寄せられない)。
 * - 変更しない(同じアドレス)ときは、changed: false の成功。
 * - メールの認証(ticket_email_verifications)には触れない(認証済み扱いは、そのまま)。過去の配信履歴の宛先は、書き換えない。
 * - 監査ログには、旧と新のアドレスを、マスクして残す(例: a***@example.com)。
 * 修正のあと、お客様へ届け直すには、メールの再送を使う。
 */
export async function updateOrderEmail(
  d: TicketDb,
  orgId: string,
  orderId: string,
  rawEmail: string,
  actorUserId: string,
): Promise<{ ok: true; changed: boolean } | NotFound | Failure<"invalid_email" | "duplicate">> {
  const email = normalizeEmail(rawEmail);
  if (!email) return { ok: false, reason: "invalid_email" };
  return inTx(d, async (tx) => {
    const [o] = await tx
      .select({ id: ticketOrders.id, email: ticketOrders.email, eventId: ticketOrders.eventId })
      .from(ticketOrders)
      .innerJoin(ticketEvents, eq(ticketEvents.id, ticketOrders.eventId))
      .where(and(eq(ticketOrders.id, orderId), eq(ticketEvents.orgId, orgId)))
      .for("update", { of: ticketOrders });
    if (!o) return { ok: false, reason: "not_found" } as NotFound;
    if (o.email === email) return { ok: true, changed: false } as const;
    const [dup] = await tx
      .select({ id: ticketOrders.id })
      .from(ticketOrders)
      .where(and(eq(ticketOrders.eventId, o.eventId), eq(ticketOrders.email, email), sql`${ticketOrders.id} <> ${orderId}`))
      .limit(1);
    if (dup) return { ok: false, reason: "duplicate" } as const;
    await tx.update(ticketOrders).set({ email }).where(eq(ticketOrders.id, orderId));
    await recordAuditLog(
      { actorUserId, orgId, action: "ticket_order.update_email", targetType: "ticket_events", targetId: o.eventId, detail: { orderId, from: maskEmail(o.email), to: maskEmail(email) } },
      tx,
    );
    return { ok: true, changed: true } as const;
  });
}

/**
 * 申込の内部メモを追記する(お客様には見せない。複数件。日時と記録者が残る。編集、削除はしない)。
 * 返金を銀行で行ったなど、事務局の対応の記録に使う(システムでは返金処理をしない)。監査ログには、本文を残さない。
 */
export async function addOrderNote(
  d: TicketDb,
  orgId: string,
  orderId: string,
  rawBody: string,
  actorUserId: string,
): Promise<{ ok: true; noteId: string } | NotFound | Failure<"empty" | "too_long">> {
  const clean = cleanOrderNote(rawBody);
  if (!clean.ok) return clean;
  return inTx(d, async (tx) => {
    const [o] = await tx
      .select({ eventId: ticketOrders.eventId })
      .from(ticketOrders)
      .innerJoin(ticketEvents, eq(ticketEvents.id, ticketOrders.eventId))
      .where(and(eq(ticketOrders.id, orderId), eq(ticketEvents.orgId, orgId)));
    if (!o) return { ok: false, reason: "not_found" } as NotFound;
    const noteId = newId("ticketOrderNote");
    await tx.insert(ticketOrderNotes).values({ id: noteId, orderId, body: clean.body, actorUserId });
    await recordAuditLog({ actorUserId, orgId, action: "ticket_order.add_note", targetType: "ticket_events", targetId: o.eventId, detail: { orderId } }, tx);
    return { ok: true, noteId } as const;
  });
}

/**
 * 期限切れの未入金の申込の、取り消し対象。この公演を含む申込のうち、未入金で期限(DB の now())を過ぎたものの、
 * 全公演の、有効かつ未入場のチケット(申込単位で取り消すため、他の公演の座席も含む)。
 */
async function overdueUnpaidTickets(d: TicketDb | TicketTx, performanceId: string) {
  return d
    .select({ id: ticketTickets.id, orderId: ticketReservations.orderId })
    .from(ticketTickets)
    .innerJoin(ticketReservations, eq(ticketReservations.id, ticketTickets.reservationId))
    .innerJoin(ticketOrders, eq(ticketOrders.id, ticketReservations.orderId))
    .where(
      and(
        eq(ticketTickets.status, "valid"),
        isNull(ticketTickets.checkedInAt),
        eq(ticketOrders.paymentStatus, "unpaid"),
        sql`${ticketOrders.paymentDueAt} IS NOT NULL AND ${ticketOrders.paymentDueAt} < now()`,
        sql`EXISTS (SELECT 1 FROM ticket_reservations rp WHERE rp.order_id = ${ticketOrders.id} AND rp.performance_id = ${performanceId})`,
      ),
    );
}

/** 期限切れの未入金の件数(取り消しの前に、画面で見せる)。申込の数と、席の数(申込全体の席) */
export async function countOverdueUnpaid(d: TicketDb, orgId: string, performanceId: string) {
  const row = await ownedPerformance(d, orgId, performanceId);
  if (!row) return null;
  const tickets = await overdueUnpaidTickets(d, performanceId);
  return { reservations: new Set(tickets.map((t) => t.orderId)).size, tickets: tickets.length };
}

/**
 * 期限切れの未入金の申込を取り消す(申込単位。含まれる全公演の有効なチケットを取り消す。予約者へ通知メールが 1 通出る)。入場済みは対象外。
 * expected を渡すと、画面で見せた件数(席数)と、いまの件数が違うときは実行しない(確認のあとに状況が変わった場合の対策)。
 * 注意: 取り消し直前に別の管理者が「入金済み」にした申込は、取り消される可能性がある(同時操作は想定しない)。
 */
export async function cancelOverdueUnpaid(
  d: TicketDb,
  orgId: string,
  performanceId: string,
  actorUserId: string,
  expected?: number,
): Promise<{ ok: true; cancelled: number; notified: number; orders: number } | NotFound | Failure<"nothing_to_cancel" | "count_changed">> {
  const row = await ownedPerformance(d, orgId, performanceId);
  if (!row) return { ok: false, reason: "not_found" };
  const tickets = await overdueUnpaidTickets(d, performanceId);
  if (tickets.length === 0) return { ok: false, reason: "nothing_to_cancel" };
  if (expected !== undefined && expected !== tickets.length) return { ok: false, reason: "count_changed", detail: { current: tickets.length } };
  const res = await cancelTicketsCore(d, orgId, tickets.map((t) => t.id), performanceId, actorUserId);
  return res.ok ? { ...res, orders: new Set(tickets.map((t) => t.orderId)).size } : res;
}

/**
 * 管理者による取り消し(この公演の座席)。チケットは入場に使えなくなり、席は再び予約できる。
 * 予約者には、取り消しの通知メールを自動で送る(申込ごとに 1 通。管理者の確保席は、送り先がないため送らない)。入場済みのチケットは取り消せない。
 */
export async function adminCancelTickets(
  d: TicketDb,
  orgId: string,
  performanceId: string,
  ticketIds: string[],
  actorUserId: string,
): Promise<{ ok: true; cancelled: number; notified: number } | NotFound | Failure<"nothing_to_cancel">> {
  return cancelTicketsCore(d, orgId, ticketIds, performanceId, actorUserId, true);
}

async function cancelTicketsCore(
  d: TicketDb,
  orgId: string,
  ticketIds: string[],
  auditPerformanceId: string,
  actorUserId: string,
  onlyThisPerformance = false,
): Promise<{ ok: true; cancelled: number; notified: number } | NotFound | Failure<"nothing_to_cancel">> {
  type Group = { orderId: string; email: string; code: string; eventName: string; contactGuide: string | null; performances: { title: string; seatLabels: string[] }[]; firstPerformanceId: string };
  const result = await inTx<{ ok: true; groups: Group[]; count: number } | NotFound | Failure<"nothing_to_cancel">>(d, async (tx) => {
    const row = await ownedPerformance(tx, orgId, auditPerformanceId);
    if (!row) return { ok: false, reason: "not_found" };
    const targets = await tx
      .select({
        id: ticketTickets.id,
        seatId: ticketTickets.seatId,
        performanceId: ticketTickets.performanceId,
        performanceTitle: ticketPerformances.title,
        orderId: ticketOrders.id,
        email: ticketOrders.email,
        code: ticketOrders.reservationCode,
        section: ticketSeats.section,
        rowNo: ticketSeats.rowNo,
        seatNo: ticketSeats.seatNo,
      })
      .from(ticketTickets)
      .innerJoin(ticketSeats, eq(ticketSeats.id, ticketTickets.seatId))
      .innerJoin(ticketPerformances, eq(ticketPerformances.id, ticketTickets.performanceId))
      .innerJoin(ticketEvents, eq(ticketEvents.id, ticketPerformances.eventId))
      .leftJoin(ticketReservations, eq(ticketReservations.id, ticketTickets.reservationId))
      .leftJoin(ticketOrders, eq(ticketOrders.id, ticketReservations.orderId))
      .where(
        and(
          // 団体の絞り込みは、チケットの公演のイベントの団体で行う(他の団体のチケットは取り消せない)
          eq(ticketEvents.orgId, orgId),
          eq(ticketEvents.id, row.event.id),
          onlyThisPerformance ? eq(ticketTickets.performanceId, auditPerformanceId) : undefined,
          inArray(ticketTickets.id, ticketIds),
          eq(ticketTickets.status, "valid"),
          isNull(ticketTickets.checkedInAt),
        ),
      )
      .orderBy(asc(ticketTickets.id))
      .for("update", { of: ticketTickets });
    if (targets.length === 0) return { ok: false, reason: "nothing_to_cancel" };
    const ids = targets.map((t) => t.id);
    await tx
      .update(ticketTickets)
      .set({ status: "cancelled", cancelledAt: sql`now()`, cancelledBy: "admin" })
      .where(inArray(ticketTickets.id, ids));
    await tx
      .update(pseats)
      .set({ status: "available", ticketId: null })
      .where(inArray(pseats.ticketId, ids));
    await recordAuditLog({ actorUserId, orgId, action: "ticket.admin_cancel", targetType: "ticket_performances", targetId: auditPerformanceId, detail: { count: ids.length } }, tx);

    const groups = new Map<string, Group>();
    for (const t of targets) {
      if (!t.orderId || !t.email || !t.code) continue; // 管理者の確保席は通知先がない
      const g = groups.get(t.orderId) ?? { orderId: t.orderId, email: t.email, code: t.code, eventName: row.event.name, contactGuide: row.event.contactGuide, performances: [], firstPerformanceId: t.performanceId };
      let p = g.performances.find((x) => x.title === t.performanceTitle);
      if (!p) g.performances.push((p = { title: t.performanceTitle, seatLabels: [] }));
      p.seatLabels.push(seatLabel(t));
      groups.set(t.orderId, g);
    }
    return { ok: true, groups: [...groups.values()], count: ids.length };
  });
  if (!result.ok) return result;

  let notified = 0;
  for (const g of result.groups) {
    const r = await deliver(d, {
      performanceId: g.firstPerformanceId,
      orderId: g.orderId,
      kind: "admin_cancel",
      to: g.email,
      batchId: newId("ticketMailLog"),
      mail: adminCancelMail({ title: g.performances.length === 1 ? g.performances[0].title : g.eventName, reservationCode: g.code, performances: g.performances, eventName: g.eventName, contactGuide: g.contactGuide }),
    });
    if (r.sent) notified++;
  }
  return { ok: true, cancelled: result.count, notified };
}

// --- メール(一斉案内、前日リマインド) ---

/**
 * この公演に有効なチケットを持つ申込(公演ごとの予約)。管理者の確保席は含まれない。
 * issuedOnly のときは、チケットを発行済み(入金済み、または支払い不要)の申込だけ(前日リマインドは、QR のリンクを載せるため、未発行の申込には送らない)。
 * 公演の中止や時間変更の一斉案内は、仮押さえ中(未入金)の申込にも送る。
 */
async function recipients(d: TicketDb | TicketTx, performanceId: string, opts?: { issuedOnly?: boolean }) {
  return d
    .select({
      orderId: ticketOrders.id,
      reservationId: ticketReservations.id,
      email: ticketOrders.email,
    })
    .from(ticketReservations)
    .innerJoin(ticketOrders, eq(ticketOrders.id, ticketReservations.orderId))
    .where(
      and(
        eq(ticketReservations.performanceId, performanceId),
        sql`EXISTS (SELECT 1 FROM ticket_tickets t WHERE t.reservation_id = ${ticketReservations.id} AND t.status = 'valid')`,
        opts?.issuedOnly ? sql`${ticketOrders.paymentStatus} <> 'unpaid'` : undefined,
      ),
    )
    .orderBy(asc(ticketOrders.createdAt));
}

/**
 * 公演の中止や時間変更の一斉案内。該当公演の、有効なチケットを持つ予約者(メールアドレスごとに 1 通)に送る。
 * 管理者の確保席の受け取り手には、メールでは届かない(管理者が別の方法で案内する)。
 * 100 通ずつの一括送信で、配信サービスの送信レートと、関数の実行時間に収める。
 */
export async function sendAnnouncement(
  d: TicketDb,
  orgId: string,
  performanceId: string,
  input: { subject: string; body: string },
  actorUserId: string,
): Promise<{ ok: true; recipients: number; sent: number; failed: number } | NotFound> {
  const row = await ownedPerformance(d, orgId, performanceId);
  if (!row || row.event.status === "closed") return { ok: false, reason: "not_found" };
  const rs = await recipients(d, performanceId);
  // 同じメールアドレスの申込が複数あっても 1 通。履歴は最初の申込に紐づける
  const seen = new Set<string>();
  const items = rs.filter((r) => (seen.has(r.email) ? false : (seen.add(r.email), true))).map((r) => ({
    orderId: r.orderId,
    to: r.email,
    mail: announcementMail({ subject: input.subject, body: input.body, eventName: row.event.name, contactGuide: row.event.contactGuide }),
  }));
  const res = await deliverBatch(d, { performanceId, kind: "announcement", batchId: newId("ticketMailLog"), items });
  await recordAuditLog({ actorUserId, orgId, action: "ticket.announce", targetType: "ticket_performances", targetId: performanceId, detail: { recipients: items.length, sent: res.sent, failed: res.failed } });
  return { ok: true, recipients: items.length, sent: res.sent, failed: res.failed };
}

/**
 * 1 公演分のリマインドを送る。同じ申込の同じ公演には 1 回しか送らない(配信履歴の一意制約)。
 * 同じメールアドレスの複数の申込は、申込ごとに送る(チケットのリンクが申込ごとに異なるため)。
 */
export async function sendRemindersForPerformance(d: TicketDb, performanceId: string) {
  const [perf] = await d.select().from(ticketPerformances).where(eq(ticketPerformances.id, performanceId));
  if (!perf) return { recipients: 0, sent: 0, skipped: 0, failed: 0 };
  const rs = await recipients(d, performanceId, { issuedOnly: true });
  const [evInfo] = await d
    .select({ name: ticketEvents.name, contactGuide: ticketEvents.contactGuide, hallName: ticketHalls.name })
    .from(ticketEvents)
    .leftJoin(ticketHalls, eq(ticketHalls.id, ticketEvents.hallId))
    .where(eq(ticketEvents.id, perf.eventId));
  // 有効なチケットを、予約ごとにまとめて取得(予約ごとの問い合わせを避ける)
  const tickets = rs.length
    ? await d
        .select({ reservationId: ticketTickets.reservationId, token: ticketTickets.token, section: ticketSeats.section, rowNo: ticketSeats.rowNo, seatNo: ticketSeats.seatNo })
        .from(ticketTickets)
        .innerJoin(ticketSeats, eq(ticketSeats.id, ticketTickets.seatId))
        .where(and(inArray(ticketTickets.reservationId, rs.map((r) => r.reservationId)), eq(ticketTickets.status, "valid")))
        .orderBy(asc(ticketSeats.rowNo), asc(ticketSeats.seatNo))
    : [];
  const items = rs.map((r) => ({
    orderId: r.orderId,
    to: r.email,
    mail: reminderMail({
      performanceTitle: perf.title,
      doorsAt: perf.doorsAt,
      startsAt: perf.startsAt,
      eventName: evInfo?.name,
      hallName: evInfo?.hallName ?? DEFAULT_HALL_NAME,
      contactGuide: evInfo?.contactGuide ?? null,
      tickets: tickets.filter((t) => t.reservationId === r.reservationId).map((t) => ({ label: seatLabel(t), token: t.token })),
    }),
  }));
  const res = await deliverBatch(d, { performanceId, kind: "reminder", items });
  return { recipients: rs.length, sent: res.sent, skipped: res.skipped, failed: res.failed };
}

/** リマインドの送信時刻(日本時間の時)。暫定で 10 時(要求定義書 ML 02) */
export const REMINDER_HOUR_JST = 10;

/**
 * 前日リマインドの対象公演(開演が、日本時間で明日の公演)に送る。Cron から呼ぶ。
 * 日本時間の 10 時より前は何もしない。同じ日に何回呼んでも、二重には送られない。
 */
export async function sendDueReminders(d: TicketDb) {
  const due = await d
    .select({ id: ticketPerformances.id })
    .from(ticketPerformances)
    .innerJoin(ticketEvents, eq(ticketEvents.id, ticketPerformances.eventId))
    .where(
      and(
        eq(ticketEvents.status, "open"),
        eq(ticketPerformances.status, "published"),
        sql`${ticketPerformances.startsAt} IS NOT NULL`,
        sql`(${ticketPerformances.startsAt} AT TIME ZONE 'Asia/Tokyo')::date = (now() AT TIME ZONE 'Asia/Tokyo')::date + 1`,
        sql`extract(hour from now() AT TIME ZONE 'Asia/Tokyo') >= ${REMINDER_HOUR_JST}`,
      ),
    );
  const results = [];
  for (const p of due) results.push({ performanceId: p.id, ...(await sendRemindersForPerformance(d, p.id)) });
  return results;
}

// --- 受付スタッフ ---

/** 受付スタッフを追加する。IK のサイトに登録済みのアカウントを、メールアドレスで指定する(アカウントは作らない) */
export async function createGateStaff(
  d: TicketDb,
  orgId: string,
  eventId: string,
  input: { email: string },
  actorUserId: string,
): Promise<{ ok: true; email: string } | NotFound | Failure<"invalid_email" | "no_account" | "already_added">> {
  const e = await ownedEvent(d, orgId, eventId);
  if (!e || e.status === "closed") return { ok: false, reason: "not_found" };
  const email = normalizeEmail(input.email);
  if (!email) return { ok: false, reason: "invalid_email" };
  const [user] = await d.execute<{ id: string }>(sql`SELECT id FROM users WHERE lower(email) = ${email}`);
  if (!user) return { ok: false, reason: "no_account" };
  // 受付の権限は 1 人 1 件。すでに登録があるときは追加しない
  const [dup] = await d.select({ id: ticketGateStaff.id }).from(ticketGateStaff).where(eq(ticketGateStaff.userId, user.id)).limit(1);
  if (dup) return { ok: false, reason: "already_added" };
  await d.insert(ticketGateStaff).values({ id: newId("ticketGateStaff"), orgId, eventId, userId: user.id, mustChangePassword: false });
  await recordAuditLog({ actorUserId, orgId, action: "ticket_gate_staff.create", targetType: "users", targetId: user.id });
  return { ok: true, email };
}

export async function listGateStaff(d: TicketDb, orgId: string, eventId: string) {
  return d.execute<{ id: string; name: string; email: string }>(sql`
    SELECT g.id, u.name, u.email
      FROM ticket_gate_staff g JOIN users u ON u.id = g.user_id
     WHERE g.org_id = ${orgId} AND (g.event_id = ${eventId} OR g.event_id IS NULL)
     ORDER BY g.created_at`);
}

// --- イベント終了(個人情報の削除) ---

export type CloseCheck = {
  ok: boolean;
  /** 終了していない公演(終演予定を過ぎていない、中止でもない) */
  pending: { id: string; title: string }[];
};

/** 全公演が終了(終演予定を過ぎた、または中止)しているか。終了していない公演があると、イベントは終了できない */
export async function checkEventClosable(d: TicketDb, orgId: string, eventId: string): Promise<CloseCheck | null> {
  const e = await ownedEvent(d, orgId, eventId);
  if (!e) return null;
  const pending = await d
    .select({ id: ticketPerformances.id, title: ticketPerformances.title })
    .from(ticketPerformances)
    .where(
      and(
        eq(ticketPerformances.eventId, eventId),
        sql`${ticketPerformances.status} <> 'cancelled'`,
        // 括弧が必要(AND の中の OR)。終演予定(なければ開演)が未設定、または、まだ過ぎていない公演
        sql`(COALESCE(${ticketPerformances.endsAt}, ${ticketPerformances.startsAt}) IS NULL OR COALESCE(${ticketPerformances.endsAt}, ${ticketPerformances.startsAt}) > now())`,
      ),
    );
  return { ok: pending.length === 0, pending };
}

/**
 * イベント終了。全公演の終了後に、管理者が操作する。1 つのトランザクションで次を行う。
 * 1. 公演ごとの集計(予約枚数、入場者数など)を保存する(先に保存する)。
 * 2. 予約者を識別できる情報(予約、チケット、認証コード、待合室、試行記録、配信履歴、座席の在庫)を削除する。
 * 3. イベントを終了状態にする。
 * 既存の運営アカウント(users、org_staff、受付スタッフ)は削除しない。集計にはメールアドレスなどを含めない。
 */
export async function closeEvent(
  d: TicketDb,
  orgId: string,
  eventId: string,
  actorUserId: string,
): Promise<
  | { ok: true; deleted: { reservations: number; orders: number; tickets: number; mailLogs: number }; stats: number }
  | NotFound
  | Failure<"already_closed" | "performances_pending">
> {
  return inTx(d, async (tx) => {
    const e = await ownedEvent(tx, orgId, eventId);
    if (!e) return { ok: false, reason: "not_found" } as NotFound;
    if (e.status === "closed") return { ok: false, reason: "already_closed" } as const;
    const check = await checkEventClosable(tx as unknown as TicketDb, orgId, eventId);
    if (!check?.ok) return { ok: false, reason: "performances_pending", detail: { pending: check?.pending ?? [] } } as const;

    const perfs = await tx.select({ id: ticketPerformances.id }).from(ticketPerformances).where(eq(ticketPerformances.eventId, eventId));
    const ids = perfs.map((p) => p.id);

    // 1. 集計
    let statCount = 0;
    for (const performanceId of ids) {
      const [c] = await tx
        .select({
          reserved: sql<number>`count(*) FILTER (WHERE ${ticketTickets.kind} = 'reservation' AND ${ticketTickets.status} = 'valid')::int`,
          cancelled: sql<number>`count(*) FILTER (WHERE ${ticketTickets.status} = 'cancelled')::int`,
          adminIssued: sql<number>`count(*) FILTER (WHERE ${ticketTickets.kind} = 'admin' AND ${ticketTickets.status} = 'valid')::int`,
          checkedIn: sql<number>`count(${ticketTickets.checkedInAt})::int`,
        })
        .from(ticketTickets)
        .where(eq(ticketTickets.performanceId, performanceId));
      const [{ reservations }] = await tx
        .select({ reservations: sql<number>`count(*)::int` })
        .from(ticketReservations)
        .where(eq(ticketReservations.performanceId, performanceId));
      const byPhaseRows = await tx
        .select({ kind: ticketPhaseTypes.name, n: sql<number>`count(${ticketTickets.id})::int` })
        .from(ticketReservations)
        .innerJoin(ticketPhases, eq(ticketPhases.id, ticketReservations.phaseId))
        .innerJoin(ticketPhaseTypes, eq(ticketPhaseTypes.id, ticketPhases.typeId))
        .innerJoin(ticketTickets, and(eq(ticketTickets.reservationId, ticketReservations.id), eq(ticketTickets.status, "valid")))
        .where(eq(ticketReservations.performanceId, performanceId))
        .groupBy(ticketPhaseTypes.name);
      await tx
        .insert(ticketEventStats)
        .values({
          id: newId("ticketEventStat"),
          eventId,
          performanceId,
          reservedCount: c.reserved,
          cancelledCount: c.cancelled,
          adminIssuedCount: c.adminIssued,
          checkedInCount: c.checkedIn,
          reservationCount: reservations,
          byPhase: Object.fromEntries(byPhaseRows.map((r) => [r.kind, r.n])),
        })
        .onConflictDoNothing();
      statCount++;
    }

    // 2. 削除(参照される側を後に)
    const delMail = await tx.delete(ticketMailLogs).where(eq(ticketMailLogs.eventId, eventId)).returning({ id: ticketMailLogs.id });
    await tx.delete(ticketEmailVerifications).where(eq(ticketEmailVerifications.eventId, eventId));
    await tx.delete(ticketWaitingEntries).where(eq(ticketWaitingEntries.eventId, eventId));
    await tx.delete(pseats).where(inArray(pseats.performanceId, ids));
    const delTickets = await tx.delete(ticketTickets).where(inArray(ticketTickets.performanceId, ids)).returning({ id: ticketTickets.id });
    const delRes = await tx.delete(ticketReservations).where(inArray(ticketReservations.performanceId, ids)).returning({ id: ticketReservations.id });
    // お振込みのご連絡(振込人名)と内部メモは、申込に紐づく(申込の削除でも消えるが、明示して消す)
    await tx.delete(ticketPaymentNotices).where(sql`${ticketPaymentNotices.orderId} IN (SELECT id FROM ticket_orders WHERE event_id = ${eventId})`);
    await tx.delete(ticketOrderNotes).where(sql`${ticketOrderNotes.orderId} IN (SELECT id FROM ticket_orders WHERE event_id = ${eventId})`);
    // 申込(メールアドレス、お名前を持つ親)も削除する(予約の子を消したあと)
    const delOrders = await tx.delete(ticketOrders).where(eq(ticketOrders.eventId, eventId)).returning({ id: ticketOrders.id });
    // 試行記録(セッション ID や IP のハッシュ)は、イベントに紐づかないため、古いものをまとめて消す
    await tx.delete(ticketAttempts).where(sql`${ticketAttempts.createdAt} < now()`);

    // 3. 終了状態
    await tx.update(ticketEvents).set({ status: "closed", closedAt: sql`now()`, closedBy: actorUserId }).where(eq(ticketEvents.id, eventId));
    await recordAuditLog(
      { actorUserId, orgId, action: "event.close", targetType: "ticket_events", targetId: eventId, detail: { reservations: delRes.length, orders: delOrders.length, tickets: delTickets.length } },
      tx,
    );
    return {
      ok: true,
      deleted: { reservations: delRes.length, orders: delOrders.length, tickets: delTickets.length, mailLogs: delMail.length },
      stats: statCount,
    } as const;
  });
}

// --- 一覧(管理画面用) ---

/*
 * 注意: select の列の中のサブクエリでは、${テーブル.列} がテーブル名なしの列名で出力される(単一テーブルの問い合わせのとき)。
 * サブクエリ内のテーブルにも同じ名前の列(id)があると、誤った列に解決されるため、テーブル名を直接書く。
 */
export async function listEvents(d: TicketDb, orgId: string) {
  return d
    .select({
      id: ticketEvents.id,
      name: ticketEvents.name,
      status: ticketEvents.status,
      performances: sql<number>`(SELECT count(*)::int FROM ticket_performances p WHERE p.event_id = ticket_events.id)`,
    })
    .from(ticketEvents)
    .where(eq(ticketEvents.orgId, orgId))
    .orderBy(desc(ticketEvents.createdAt));
}

export async function getEventAdminView(d: TicketDb, orgId: string, eventId: string) {
  const event = await ownedEvent(d, orgId, eventId);
  if (!event) return null;
  const performances = await d
    .select({
      id: ticketPerformances.id,
      title: ticketPerformances.title,
      status: ticketPerformances.status,
      startsAt: ticketPerformances.startsAt,
      endsAt: ticketPerformances.endsAt,
      reserved: sql<number>`(SELECT count(*)::int FROM ticket_tickets t WHERE t.performance_id = ticket_performances.id AND t.status = 'valid')`,
      checkedIn: sql<number>`(SELECT count(*)::int FROM ticket_tickets t WHERE t.performance_id = ticket_performances.id AND t.checked_in_at IS NOT NULL)`,
    })
    .from(ticketPerformances)
    .where(eq(ticketPerformances.eventId, eventId))
    .orderBy(asc(ticketPerformances.sortOrder));
  const stats = await d.select().from(ticketEventStats).where(eq(ticketEventStats.eventId, eventId));
  return { event, performances, stats };
}

export async function getPerformanceAdminView(d: TicketDb, orgId: string, performanceId: string) {
  const row = await ownedPerformance(d, orgId, performanceId);
  if (!row) return null;
  const phases = await d
    .select({
      id: ticketPhases.id,
      name: ticketPhaseTypes.name,
      startsAt: ticketPhases.startsAt,
      endsAt: ticketPhases.endsAt,
      perOrderLimit: ticketPhases.perOrderLimit,
      totalLimit: ticketPhases.totalLimit,
    })
    .from(ticketPhases)
    .innerJoin(ticketPhaseTypes, eq(ticketPhaseTypes.id, ticketPhases.typeId))
    .where(eq(ticketPhases.performanceId, performanceId))
    .orderBy(asc(ticketPhaseTypes.sortOrder), asc(ticketPhaseTypes.createdAt));
  const [counts] = await d
    .select({
      available: sql<number>`count(*) FILTER (WHERE ${pseats.status} = 'available' OR (${pseats.status} = 'held' AND ${pseats.holdExpiresAt} < now()))::int`,
      blocked: sql<number>`count(*) FILTER (WHERE ${pseats.status} = 'blocked')::int`,
      held: sql<number>`count(*) FILTER (WHERE ${pseats.status} = 'held' AND ${pseats.holdExpiresAt} >= now())::int`,
      reserved: sql<number>`count(*) FILTER (WHERE ${pseats.status} = 'reserved')::int`,
      adminHeld: sql<number>`count(*) FILTER (WHERE ${pseats.status} = 'admin_held')::int`,
    })
    .from(pseats)
    .where(eq(pseats.performanceId, performanceId));
  const mailStats = await d
    .select({ kind: ticketMailLogs.kind, status: ticketMailLogs.status, n: sql<number>`count(*)::int` })
    .from(ticketMailLogs)
    .where(eq(ticketMailLogs.performanceId, performanceId))
    .groupBy(ticketMailLogs.kind, ticketMailLogs.status);
  return { ...row, phases, counts, mailStats };
}

/** 座席の状態(管理画面の座席表用)。予約不可席も含めて返す */
export async function getAdminSeatStatuses(d: TicketDb, performanceId: string) {
  const rows = await d
    .select({
      seatId: pseats.seatId,
      code: sql<string>`CASE
        WHEN ${pseats.status} = 'held' AND ${pseats.holdExpiresAt} < now() THEN 'available'
        ELSE ${pseats.status}::text END`,
    })
    .from(pseats)
    .where(eq(pseats.performanceId, performanceId));
  return Object.fromEntries(rows.map((r) => [r.seatId, r.code])) as Record<string, string>;
}
