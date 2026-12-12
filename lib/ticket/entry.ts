import { sql } from "drizzle-orm";
import type { TicketDb, TicketTx } from "./db";
import { RESERVABLE_NOW_RAW } from "./phases";
import { verifyPassphrase } from "./tokens";
import type { Limits } from "./limits";

/**
 * 入口の流れ(パスワードと販売期間で、入れる人と画面を決める)の、問い合わせ。
 * - /ticket はパスワードの入口。パスワードで、開いているイベントの受付種別が 1 つ決まる。
 * - パスワードなしの種別は、公開リンク(/ticket/open/<リンクキー>)から入る。
 * - 入室の Cookie(イベントと種別)は、入室の証明にすぎない。受付期間は、操作のたびに、DB の now() で確かめる。
 */

export const DEFAULT_ENTRY_HEADING = "チケット予約";
/** 開いているイベントがないとき(コードを、イベントの設定より先に反映した場合を含む)の入口の文言 */
export const DEFAULT_WAIT_NOTICE = "販売開始まで、しばらくお待ちください。";
export const DEFAULT_CLOSED_MESSAGE = "ただいま受付期間外です。";
export const defaultTypeHeading = (typeName: string) => `${typeName}の方のお申し込み`;

/** 入口の見出しとお知らせ文の最大文字数 */
export const ENTRY_HEADING_MAX = 60;
export const ENTRY_TEXT_MAX = 1000;
/** リンクキー: 半角英数字とハイフン(1 から 40 文字) */
export const LINK_KEY_PATTERN = /^[A-Za-z0-9-]{1,40}$/;

const date = (v: string | Date | null | undefined) => (v ? new Date(v) : null);

/**
 * パスワードを入力する前に表示する内容。開いているイベントのうち、最後に作られたものから取る。
 * 0 件(DB が空を含む)のときは、既定の見出しと、「販売開始まで、しばらくお待ちください。」を返す(例外にしない)。
 */
export async function getEntryLanding(d: TicketDb | TicketTx): Promise<{ heading: string; notice: string | null; hasOpenEvent: boolean; eventName: string | null }> {
  const rows = await d.execute<{ entry_heading: string | null; entry_notice: string | null; name: string }>(
    sql`SELECT entry_heading, entry_notice, name FROM ticket_events WHERE status = 'open' ORDER BY created_at DESC LIMIT 1`,
  );
  const e = rows[0];
  if (!e) return { heading: DEFAULT_ENTRY_HEADING, notice: DEFAULT_WAIT_NOTICE, hasOpenEvent: false, eventName: null };
  return { heading: e.entry_heading?.trim() || DEFAULT_ENTRY_HEADING, notice: e.entry_notice?.trim() || null, hasOpenEvent: true, eventName: e.name };
}

/**
 * パスワードが一致する受付種別を探す。scryptの照合は、対象のすべての種別に対して行い(早期終了しない)、時間差で、どの種別があるかを推測させない。
 * scope = "open": 開いているイベントの種別(入口)。"live": 終了していないイベントの種別(管理画面の、保存時の重複の確認)。
 */
export async function findPassphraseOwners(
  d: TicketDb | TicketTx,
  passphrase: string,
  scope: "open" | "live",
  excludeTypeId?: string,
): Promise<{ typeId: string; eventId: string }[]> {
  const rows = await d.execute<{ id: string; event_id: string; hash: string }>(sql`
    SELECT t.id, t.event_id, t.passphrase_hash AS hash
      FROM ticket_phase_types t JOIN ticket_events e ON e.id = t.event_id
     WHERE t.passphrase_hash IS NOT NULL
       AND ${scope === "open" ? sql`e.status = 'open'` : sql`e.status <> 'closed'`}
       ${excludeTypeId ? sql`AND t.id <> ${excludeTypeId}` : sql``}
     ORDER BY e.created_at DESC, t.sort_order`);
  const results = await Promise.all(rows.map((r) => verifyPassphrase(passphrase, r.hash)));
  return rows.filter((_, i) => results[i]).map((r) => ({ typeId: r.id, eventId: r.event_id }));
}

export type TypeEntry = {
  event: { id: string; name: string };
  type: { id: string; name: string; heading: string; guide: string | null; closedMessage: string; priceYen: number; hasPassphrase: boolean };
  /** 区分(自己申告)。区分がない種別は空 */
  categories: { id: string; name: string; limits: Limits }[];
  /** 選んでいる区分(Cookie の値が、この種別の区分のときだけ)。区分がある種別で未選択は null */
  category: { id: string; name: string; limits: Limits } | null;
  /** 適用される購入の制限(区分がある種別は、選んだ区分の制限。未選択は、制限なし) */
  limits: Limits;
  /** その種別で、いま受付中の公演(受付前、終了、非公開は含まない) */
  performances: PerformanceEntry[];
  /** いずれかの公演が受付中 */
  inPeriod: boolean;
  admitted: boolean;
  pendingEmail: string | null;
  /** コード送信済みのメールアドレスが、コードの入力で確認済みか */
  emailVerified: boolean;
};

export type PerformanceEntry = {
  id: string;
  title: string;
  description: string | null;
  doorsAt: Date | null;
  startsAt: Date | null;
  endsAt: Date | null;
  holdSeatLimit: number;
  holdSeconds: number;
  phaseId: string;
  perOrderLimit: number | null;
  totalLimit: number | null;
  /** 空席数(withAvailability を指定したときだけ。画面には目安の言葉で出す) */
  available: number | null;
};

/**
 * 入室後の画面(種別向け)の材料を、1 回の問い合わせで取る(本番の関数と DB の間は、往復が遅いため)。
 * 種別の見出し、案内文、期間外のメッセージ、受付中の公演の一覧、(セッションを渡したときは)入室許可の有無と、コード送信済みのメールアドレス。
 * イベントと種別が一致しない、イベントが公開中でないときは null。
 */
export async function getTypeEntry(
  d: TicketDb | TicketTx,
  input: { eventId: string; typeId: string; categoryId?: string | null; sessionId?: string | null; withAvailability?: boolean },
): Promise<TypeEntry | null> {
  const sid = input.sessionId ?? null;
  const [row] = await d.execute<{
    event_id: string; event_name: string; event_status: string;
    type_id: string; name: string; heading: string | null; guide: string | null; closed_message: string | null; price_yen: number; has_pass: boolean;
    performances: {
      id: string; title: string; description: string | null; doorsAt: string | null; startsAt: string | null; endsAt: string | null;
      holdSeatLimit: number; holdSeconds: number; phaseId: string; perOrderLimit: number | null; totalLimit: number | null; available: number | null;
    }[];
    admitted: boolean; pending_email: string | null; email_verified: boolean;
    lpp: number | null; lps: number | null; ltt: number | null;
    categories: { id: string; name: string; pp: number | null; ps: number | null; tt: number | null }[];
  }>(sql`
    SELECT e.id AS event_id, e.name AS event_name, e.status AS event_status,
           t.id AS type_id, t.name, t.heading, t.guide, t.closed_message, t.price_yen, (t.passphrase_hash IS NOT NULL) AS has_pass,
           COALESCE((SELECT json_agg(json_build_object(
                       'id', p.id, 'title', p.title, 'description', p.description, 'doorsAt', p.doors_at, 'startsAt', p.starts_at, 'endsAt', p.ends_at,
                       'holdSeatLimit', p.hold_seat_limit, 'holdSeconds', p.hold_seconds, 'phaseId', ph.id,
                       'perOrderLimit', ph.per_order_limit, 'totalLimit', ph.total_limit,
                       'available', ${input.withAvailability
                         ? sql`(SELECT count(*)::int FROM ticket_performance_seats s WHERE s.performance_id = p.id AND (s.status = 'available' OR (s.status = 'held' AND s.hold_expires_at < now())))`
                         : sql`NULL::int`}
                     ) ORDER BY p.sort_order, p.starts_at)
                     FROM ticket_phases ph JOIN ticket_performances p ON p.id = ph.performance_id
                    WHERE ph.type_id = t.id AND ${sql.raw(RESERVABLE_NOW_RAW)}), '[]'::json) AS performances,
           ${sid ? sql`EXISTS (SELECT 1 FROM ticket_waiting_entries w WHERE w.event_id = e.id AND w.session_id = ${sid} AND w.status = 'admitted' AND w.admit_expires_at >= now())` : sql`false`} AS admitted,
           t.limit_per_performance AS lpp, t.limit_performances AS lps, t.limit_total AS ltt,
           COALESCE((SELECT json_agg(json_build_object('id', c.id, 'name', c.name, 'pp', c.limit_per_performance, 'ps', c.limit_performances, 'tt', c.limit_total) ORDER BY c.sort_order, c.created_at)
                       FROM ticket_phase_categories c WHERE c.type_id = t.id), '[]'::json) AS categories,
           ${sid ? sql`(SELECT v.email FROM ticket_email_verifications v WHERE v.event_id = e.id AND v.session_id = ${sid} AND v.consumed_at IS NULL AND v.expires_at > now() AND v.attempts < 5 ORDER BY v.created_at DESC LIMIT 1)` : sql`NULL::text`} AS pending_email,
           ${sid ? sql`COALESCE((SELECT (v.verified_at IS NOT NULL) FROM ticket_email_verifications v WHERE v.event_id = e.id AND v.session_id = ${sid} AND v.consumed_at IS NULL AND v.expires_at > now() AND v.attempts < 5 ORDER BY v.created_at DESC LIMIT 1), false)` : sql`false`} AS email_verified
      FROM ticket_phase_types t JOIN ticket_events e ON e.id = t.event_id
     WHERE t.id = ${input.typeId} AND e.id = ${input.eventId}`);
  if (!row || row.event_status !== "open") return null;
  const performances: PerformanceEntry[] = row.performances.map((p) => ({
    ...p,
    doorsAt: date(p.doorsAt),
    startsAt: date(p.startsAt),
    endsAt: date(p.endsAt),
  }));
  const categories = row.categories.map((c) => ({ id: c.id, name: c.name, limits: { perPerformance: c.pp, performances: c.ps, total: c.tt } }));
  const category = categories.find((c) => c.id === input.categoryId) ?? null;
  const typeLimits: Limits = { perPerformance: row.lpp, performances: row.lps, total: row.ltt };
  return {
    categories,
    category,
    limits: categories.length > 0 ? (category?.limits ?? { perPerformance: null, performances: null, total: null }) : typeLimits,
    emailVerified: row.email_verified,
    event: { id: row.event_id, name: row.event_name },
    type: {
      id: row.type_id,
      name: row.name,
      heading: row.heading?.trim() || defaultTypeHeading(row.name),
      guide: row.guide?.trim() || null,
      closedMessage: row.closed_message?.trim() || DEFAULT_CLOSED_MESSAGE,
      priceYen: row.price_yen,
      hasPassphrase: row.has_pass,
    },
    performances,
    inPeriod: performances.length > 0,
    admitted: row.admitted,
    pendingEmail: row.pending_email,
  };
}

/** 入室後の各操作の前の確認(入室許可の有無と、種別の受付期間内か)を、1 回の問い合わせで行う */
export async function entryGate(
  d: TicketDb | TicketTx,
  input: { eventId: string; typeId: string; sessionId: string },
): Promise<{ admitted: boolean; inPeriod: boolean }> {
  const [row] = await d.execute<{ admitted: boolean; in_period: boolean }>(sql`
    SELECT EXISTS (SELECT 1 FROM ticket_waiting_entries w WHERE w.event_id = ${input.eventId} AND w.session_id = ${input.sessionId}
                    AND w.status = 'admitted' AND w.admit_expires_at >= now()) AS admitted,
           EXISTS (SELECT 1 FROM ticket_phases ph JOIN ticket_performances p ON p.id = ph.performance_id JOIN ticket_events e ON e.id = p.event_id
                    WHERE ph.type_id = ${input.typeId} AND e.id = ${input.eventId} AND ${sql.raw(RESERVABLE_NOW_RAW)}) AS in_period`);
  return { admitted: row.admitted, inPeriod: row.in_period };
}

/** 種別の画面の材料のうち、入室の判定だけ(入室許可は見ない)。パスワードの一致、公開リンクのあとの、期間内かどうかの確認に使う */
export async function typePeriodInfo(d: TicketDb | TicketTx, input: { eventId: string; typeId: string }) {
  const entry = await getTypeEntry(d, input);
  return entry ? { name: entry.type.name, heading: entry.type.heading, guide: entry.type.guide, closedMessage: entry.type.closedMessage, inPeriod: entry.inPeriod } : null;
}

/** 公開リンクのキーから、合言葉なしの種別を探す(開いているイベントのうち、最後に作られたもの) */
export async function findOpenLinkType(d: TicketDb | TicketTx, key: string): Promise<{ eventId: string; typeId: string } | null> {
  if (!LINK_KEY_PATTERN.test(key)) return null;
  const rows = await d.execute<{ id: string; event_id: string }>(sql`
    SELECT t.id, t.event_id FROM ticket_phase_types t JOIN ticket_events e ON e.id = t.event_id
     WHERE t.link_key = ${key} AND t.passphrase_hash IS NULL AND e.status = 'open'
     ORDER BY e.created_at DESC LIMIT 1`);
  return rows[0] ? { eventId: rows[0].event_id, typeId: rows[0].id } : null;
}

/** 公開中の一般販売(開いているイベントの、合言葉なしで公開リンクがある種別)のリンクキー。1 件に決まるかを知りたいだけなので、2 件まで */
export async function listOpenLinkKeys(d: TicketDb | TicketTx): Promise<string[]> {
  const rows = await d.execute<{ link_key: string }>(sql`
    SELECT t.link_key FROM ticket_phase_types t JOIN ticket_events e ON e.id = t.event_id
     WHERE t.link_key IS NOT NULL AND t.passphrase_hash IS NULL AND e.status = 'open'
     LIMIT 2`);
  return rows.map((r) => r.link_key);
}

/** 残席の目安の言葉(正確な席数は出さない) */
export function availabilityLabel(available: number | null) {
  if (available === null) return "";
  if (available <= 0) return "満席";
  if (available < 50) return "残りわずか";
  if (available < 200) return "やや少なめ";
  return "余裕あり";
}
