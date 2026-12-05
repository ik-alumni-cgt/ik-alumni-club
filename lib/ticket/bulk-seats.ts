import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { ticketPerformances, ticketPerformanceSeats, ticketSeatLabels, ticketSeats } from "@/db/schemas/ticket";
import { recordAuditLog } from "@/lib/ticket/audit";
import type { TicketDb } from "./db";
import * as admin from "./admin";
import { SEAT_NOTE_MAX, cleanSeatNote, seatLabel } from "./labels";

/**
 * 確保席と予約不可席の一括処理(scripts/ticket-bulk-seats.ts)の中身。
 * CSV は、区画、列、番号の 3 列と、任意の 4 列目以降(事務局用のメモ。配布先の呼び名など。4 列目以降をまとめて 1 つのメモにする)を読む。
 * 区切りは、カンマ、タブ、スペースのどれでもよい(表計算ソフトからの貼り付けにも使える)。
 * メモにカンマを含めたいときは、タブ区切りにする(1 行にタブが 3 つ以上あるときは、タブだけを区切りとして扱う)。
 * メモは、確認の画面の出力、監査ログ、エラーの表示には出さない(個人情報を扱わないため。メモの本文は、管理画面の確保席の一覧にだけ出る)。
 * 管理画面の一括登録(確認、実行の 2 段階)も、この中身を使う(reviewBulk、runBulk)。
 */

const SECTION_ALIASES: Record<string, "1-2F" | "3F" | "4F"> = {
  "1-2f": "1-2F",
  "1・2階": "1-2F",
  "1,2階": "1-2F",
  "1階": "1-2F",
  "2階": "1-2F",
  "3f": "3F",
  "3階": "3F",
  "4f": "4F",
  "4階": "4F",
};

export type SeatRow = { line: number; section: "1-2F" | "3F" | "4F"; row: number; no: number; note: string | null };
export type RejectedRow = { line: number; cells: string[]; reason: string };

const clip = (s: string) => (s.length > 12 ? `${s.slice(0, 12)}...` : s);
const int = (s: string, suffix: string) => {
  const t = s.normalize("NFKC").trim().replace(new RegExp(`${suffix}$`), "");
  return /^\d{1,4}$/.test(t) ? Number(t) : null;
};

/** 区切り: カンマ(前後のスペースを含む)、タブ、または 1 つ以上のスペース */
const SEPARATOR = /\s*[,，\t]\s*|\s+/;

/** 1 行を、区画、列、番号と、メモ(4 列目以降)に分ける。タブが 2 つ以上(3 列以上)あるときは、タブだけで区切る */
function splitLine(t: string): { cells: string[]; note: string } {
  const tabs = t.split("\t");
  if (tabs.length >= 3 && !/[\s,，]/.test(tabs[0].trim())) {
    return { cells: tabs.slice(0, 3).map((c) => c.trim()), note: tabs.slice(3).map((c) => c.trim()).filter(Boolean).join(" ") };
  }
  const cells: string[] = [];
  let rest = t;
  while (cells.length < 3) {
    const m = SEPARATOR.exec(rest);
    if (!m) {
      cells.push(rest.trim());
      rest = "";
      break;
    }
    cells.push(rest.slice(0, m.index).trim());
    rest = rest.slice(m.index + m[0].length);
  }
  while (cells.length > 0 && cells[cells.length - 1] === "") cells.pop();
  return { cells, note: rest.trim() };
}

/** 一覧を読む。見出し行(区画、列、番号)、空行、# で始まる行は読み飛ばす。読めない行は、行番号と理由(と、先頭 3 列の短い内容)を返す */
export function parseSeatCsv(text: string): { rows: SeatRow[]; rejected: RejectedRow[]; duplicates: number } {
  const rows: SeatRow[] = [];
  const rejected: RejectedRow[] = [];
  const seen = new Set<string>();
  let duplicates = 0;
  text
    .replace(/^﻿/, "")
    .split(/\r?\n/)
    .forEach((raw, i) => {
      const line = i + 1;
      const t = raw.trim();
      if (!t || t.startsWith("#")) return;
      const { cells, note: rawNote } = splitLine(t);
      if (cells[0] === "区画" && cells[1] === "列") return;
      if (cells.length < 3) return void rejected.push({ line, cells: cells.map(clip), reason: "列が足りません(区画、列、番号の 3 列が必要です)" });
      const section = SECTION_ALIASES[cells[0].normalize("NFKC").toLowerCase().replace(/\s+/g, "")] ?? SECTION_ALIASES[cells[0].toLowerCase().replace(/\s+/g, "")];
      const row = int(cells[1], "列");
      const no = int(cells[2], "番");
      if (!section) return void rejected.push({ line, cells: cells.map(clip), reason: "区画を読み取れません(例: 1・2階、3階、4階)" });
      if (row === null || no === null || row < 1 || no < 1) return void rejected.push({ line, cells: cells.map(clip), reason: "列または番号を読み取れません" });
      const note = cleanSeatNote(rawNote);
      if (note === "too_long") return void rejected.push({ line, cells: cells.map(clip), reason: `メモが ${SEAT_NOTE_MAX} 字を超えています` });
      const key = `${section}/${row}/${no}`;
      if (seen.has(key)) return void duplicates++;
      seen.add(key);
      rows.push({ line, section, row, no, note });
    });
  return { rows, rejected, duplicates };
}

/** 座席の表と突き合わせる。区画と列と番号がすべて一致する席だけを対象にし、一致しない行は理由つきで返す */
export async function resolveSeats(d: TicketDb, hallId: string, rows: SeatRow[]) {
  const found = new Map<string, string>();
  const entries: { seatId: string; line: number; text: string; note: string | null }[] = [];
  const unmatched: RejectedRow[] = [];
  const all = rows.length
    ? await d.select({ id: ticketSeats.id, section: ticketSeats.section, rowNo: ticketSeats.rowNo, seatNo: ticketSeats.seatNo }).from(ticketSeats).where(eq(ticketSeats.hallId, hallId))
    : [];
  const byKey = new Map(all.map((s) => [`${s.rowNo}/${s.seatNo}`, s]));
  for (const r of rows) {
    const s = byKey.get(`${r.row}/${r.no}`);
    if (!s) unmatched.push({ line: r.line, cells: [r.section, String(r.row), String(r.no)], reason: "その列と番号の席が、会場にありません" });
    else if (s.section !== r.section) unmatched.push({ line: r.line, cells: [r.section, String(r.row), String(r.no)], reason: `区画が違います(その席は ${s.section} です)` });
    else if (!found.has(s.id)) {
      found.set(s.id, `${r.section}/${r.row}/${r.no}`);
      entries.push({ seatId: s.id, line: r.line, text: seatLabel({ section: r.section, rowNo: r.row, seatNo: r.no }), note: r.note });
    }
  }
  return { seatIds: [...found.keys()], unmatched, entries };
}

export type Mode = "block" | "hold";

/** 公演ごとの内訳。処理できる席と、スキップされる席(理由別)を数える。実行はしない */
export async function classifySeats(d: TicketDb, performanceId: string, seatIds: string[], mode: Mode) {
  const rows = seatIds.length
    ? await d
        .select({
          seatId: ticketPerformanceSeats.seatId,
          status: ticketPerformanceSeats.status,
          expired: sql<boolean>`${ticketPerformanceSeats.holdExpiresAt} IS NOT NULL AND ${ticketPerformanceSeats.holdExpiresAt} < now()`,
        })
        .from(ticketPerformanceSeats)
        .where(and(eq(ticketPerformanceSeats.performanceId, performanceId), inArray(ticketPerformanceSeats.seatId, seatIds)))
        .orderBy(asc(ticketPerformanceSeats.seatId))
    : [];
  const out = { targets: 0, alreadyDone: 0, reserved: 0, held: 0, otherState: 0 };
  for (const r of rows) {
    if (r.status === "available" || (r.status === "held" && r.expired)) out.targets++;
    else if ((mode === "block" && r.status === "blocked") || (mode === "hold" && r.status === "admin_held")) out.alreadyDone++;
    else if (r.status === "reserved") out.reserved++;
    else if (r.status === "held") out.held++;
    else out.otherState++; // 予約不可席に確保席を発券する、確保席を予約不可席にする、など
  }
  return out;
}

/** 実行。block は予約不可席(setSeatsBlocked)、hold は管理者の確保席の発券(issueAdminTickets。メールは送らない。ラベルを付けられる) */
export async function applyBulk(d: TicketDb, orgId: string, actorUserId: string, performanceId: string, seatIds: string[], mode: Mode, label?: { id: string; name: string }, note?: { common?: string | null; bySeat?: ReadonlyMap<string, string> }) {
  const res = mode === "block" ? await admin.setSeatsBlocked(d, orgId, performanceId, seatIds, true, actorUserId) : await admin.issueAdminTickets(d, orgId, performanceId, seatIds, actorUserId, label?.id, note);
  if (!res.ok) throw new Error("処理に失敗しました(公演が見つからないか、イベントが終了しているか、ラベルが正しくありません)");
  const done = mode === "block" ? (res as { changed: number }).changed : (res as { tickets: unknown[] }).tickets.length;
  // ラベルの名前は、監査ログにも残す(席の位置は書かない)
  await recordAuditLog({ actorUserId, orgId, action: "ticket_seat.bulk", targetType: "ticket_performances", targetId: performanceId, detail: { mode, count: done, ...(label ? { label: label.name } : {}) } });
  return { done, skipped: seatIds.length - done };
}

// --- 管理画面の一括登録(確認と実行の 2 段階) ---

export const BULK_MAX_ROWS = 2000;
export const BULK_MAX_TEXT = 100_000;

export type SkipKind = "already_done" | "reserved" | "held" | "other_state" | "missing";
export type SkippedSeat = { line: number; text: string; kind: SkipKind; reason: string };

const SKIP_REASON: Record<Mode, Record<SkipKind, string>> = {
  hold: {
    already_done: "すでに確保席として登録済みです(スキップします)",
    reserved: "すでに予約済みです",
    held: "利用者が確保中です(確保の時間が過ぎてから、もう一度、登録してください)",
    other_state: "予約不可席です(先に、座席の画面で、予約不可を解除してください)",
    missing: "この公演に、その席がありません",
  },
  block: {
    already_done: "すでに予約不可席です(スキップします)",
    reserved: "すでに予約済みです",
    held: "利用者が確保中です(確保の時間が過ぎてから、もう一度、登録してください)",
    other_state: "確保席として登録済みです(取り消してから、予約不可にしてください)",
    missing: "この公演に、その席がありません",
  },
};

/** 公演ごとの内訳(席ごとに、登録できるか、できない理由は何か)。実行はしない */
async function classifyDetailed(d: TicketDb, performanceId: string, entries: { seatId: string; line: number; text: string }[], mode: Mode) {
  const rows = entries.length
    ? await d
        .select({
          seatId: ticketPerformanceSeats.seatId,
          status: ticketPerformanceSeats.status,
          expired: sql<boolean>`${ticketPerformanceSeats.holdExpiresAt} IS NOT NULL AND ${ticketPerformanceSeats.holdExpiresAt} < now()`,
        })
        .from(ticketPerformanceSeats)
        .where(and(eq(ticketPerformanceSeats.performanceId, performanceId), inArray(ticketPerformanceSeats.seatId, entries.map((e) => e.seatId))))
    : [];
  const byId = new Map(rows.map((r) => [r.seatId, r]));
  let targets = 0;
  const skipped: SkippedSeat[] = [];
  for (const e of entries) {
    const r = byId.get(e.seatId);
    const kind: SkipKind | null = !r
      ? "missing"
      : r.status === "available" || (r.status === "held" && r.expired)
        ? null
        : (mode === "block" && r.status === "blocked") || (mode === "hold" && r.status === "admin_held")
          ? "already_done"
          : r.status === "reserved"
            ? "reserved"
            : r.status === "held"
              ? "held"
              : "other_state";
    if (!kind) targets++;
    else skipped.push({ line: e.line, text: e.text, kind, reason: SKIP_REASON[mode][kind] });
  }
  return { targets, skipped };
}

export type BulkReview = {
  /** 席として読めた行数(重複を除く)と、重複して除いた行数 */
  readRows: number;
  duplicates: number;
  /** 読めなかった行、会場に席がなかった行(行番号と理由) */
  rejected: RejectedRow[];
  /** 行ごとのメモが付いている席の数(メモの本文は返さない) */
  notedRows: number;
  performances: { id: string; title: string; targets: number; skipped: SkippedSeat[] }[];
};
export type BulkFailure = "not_found" | "no_performance" | "empty" | "too_large" | "label_required" | "invalid_label" | "invalid_note";

type BulkInput = { eventId: string; performanceIds: string[] | "all"; text: string; mode: Mode; labelId?: string; /** 1 回の登録の共通メモ(任意。行ごとのメモが優先) */ note?: string };

type Plan = { review: BulkReview; seatIds: string[]; label?: { id: string; name: string }; note: { common: string | null; bySeat: Map<string, string> } };

/** 確認と実行で、同じ判定をするための共通部分(実行のときも、サーバーで、もう一度、判定する) */
async function plan(
  d: TicketDb,
  orgId: string,
  input: BulkInput,
): Promise<{ ok: true; plan: Plan } | { ok: false; reason: BulkFailure }> {
  if (input.text.length > BULK_MAX_TEXT) return { ok: false, reason: "too_large" };
  const common = cleanSeatNote(input.note);
  if (common === "too_long") return { ok: false, reason: "invalid_note" };
  const tp = await targetPerformances(d, orgId, input.eventId);
  if (!tp || tp.event.status === "closed") return { ok: false, reason: "not_found" };
  const perfs = input.performanceIds === "all" ? tp.performances : tp.performances.filter((p) => (input.performanceIds as string[]).includes(p.id));
  if (perfs.length === 0) return { ok: false, reason: "no_performance" };
  let label: { id: string; name: string } | undefined;
  if (input.mode === "hold") {
    if (!input.labelId) return { ok: false, reason: "label_required" };
    const [l] = await d.select({ id: ticketSeatLabels.id, name: ticketSeatLabels.name }).from(ticketSeatLabels).where(and(eq(ticketSeatLabels.id, input.labelId), eq(ticketSeatLabels.eventId, input.eventId)));
    if (!l) return { ok: false, reason: "invalid_label" };
    label = l;
  }
  const parsed = parseSeatCsv(input.text);
  if (parsed.rows.length + parsed.rejected.length === 0) return { ok: false, reason: "empty" };
  if (parsed.rows.length + parsed.rejected.length > BULK_MAX_ROWS) return { ok: false, reason: "too_large" };
  const resolved = await resolveSeats(d, tp.event.hallId, parsed.rows);
  const rejected = [...parsed.rejected, ...resolved.unmatched].sort((a, b) => a.line - b.line);
  const performances = [];
  for (const p of perfs) {
    const c = await classifyDetailed(d, p.id, resolved.entries, input.mode);
    performances.push({ id: p.id, title: p.title, ...c });
  }
  const bySeat = new Map<string, string>();
  for (const e of resolved.entries) if (e.note) bySeat.set(e.seatId, e.note);
  return { ok: true, plan: { review: { readRows: parsed.rows.length, duplicates: parsed.duplicates, rejected, notedRows: bySeat.size, performances }, seatIds: resolved.seatIds, label, note: { common, bySeat } } };
}

/** 確認(何も作らない)。登録できる席の数、できない行と理由、スキップされる席を返す */
export async function reviewBulk(d: TicketDb, orgId: string, input: BulkInput): Promise<{ ok: true; review: BulkReview } | { ok: false; reason: BulkFailure }> {
  const r = await plan(d, orgId, input);
  return r.ok ? { ok: true, review: r.plan.review } : r;
}

/**
 * 実行。確認と同じ判定を、サーバーで、もう一度して(画面の確認の結果は信用しない)、登録できる席だけを登録する。
 * 同じ内容で、もう一度、実行しても、二重には発券されない(すでに確保済みの席は、スキップされる)。
 */
export async function runBulk(
  d: TicketDb,
  orgId: string,
  actorUserId: string,
  input: BulkInput,
): Promise<{ ok: true; review: BulkReview; results: { performanceId: string; title: string; done: number; skipped: number }[] } | { ok: false; reason: BulkFailure }> {
  const r = await plan(d, orgId, input);
  if (!r.ok) return r;
  const results = [];
  for (const p of r.plan.review.performances) {
    if (p.targets === 0) {
      results.push({ performanceId: p.id, title: p.title, done: 0, skipped: p.skipped.length });
      continue;
    }
    const res = await applyBulk(d, orgId, actorUserId, p.id, r.plan.seatIds, input.mode, r.plan.label, r.plan.note);
    results.push({ performanceId: p.id, title: p.title, done: res.done, skipped: p.skipped.length + (p.targets - res.done) });
  }
  return { ok: true, review: r.plan.review, results };
}

/** 対象の公演(--performance 省略時は、イベントの全公演)。団体の絞り込みをして、他の団体のイベントは扱えない */
export async function targetPerformances(d: TicketDb, orgId: string, eventId: string, performanceId?: string) {
  const event = await admin.ownedEvent(d, orgId, eventId);
  if (!event) return null;
  const perfs = await d.select({ id: ticketPerformances.id, title: ticketPerformances.title }).from(ticketPerformances).where(eq(ticketPerformances.eventId, eventId)).orderBy(asc(ticketPerformances.sortOrder));
  const list = performanceId ? perfs.filter((p) => p.id === performanceId) : perfs;
  if (performanceId && list.length === 0) return null;
  return { event, performances: list };
}
