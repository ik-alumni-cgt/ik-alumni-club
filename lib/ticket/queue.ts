import { and, eq, sql } from "drizzle-orm";
import { ticketWaitingEntries } from "@/db/schemas/ticket";
import { newId } from "@/lib/ticket/id";
import type { TicketDb } from "./db";

const q = ticketWaitingEntries;

/** 離脱とみなすまでの無通信の秒数。待っている人は、画面が数秒おきに状態を取りに来る */
export const QUEUE_STALE_SECONDS = 60;

export type QueueStatus =
  | { state: "none" }
  | { state: "waiting"; position: number; ahead: number }
  | { state: "admitted"; admitExpiresAt: Date };

/**
 * 待合室に入る(イベント単位。状態は返さない。状態は、待合室の画面が取りに来る。往復の回数を減らすため)。入室順は seq(全体で単調増加)。同じセッションが再び入っても、順番は変わらない(再接続)。
 * 期限切れ(expired)から戻る場合は、後ろに並び直す(離脱した人が元の順番を持ち続けないため)。
 */
export async function enterQueue(d: TicketDb, input: { eventId: string; sessionId: string }) {
  // 1 回の問い合わせで行う。初めて: 追加。期限切れ、完了からの再入室: 新しい連番で並び直す(seq = DEFAULT で、連番を振り直す)。待機中、許可済み: 何もしない
  await d.execute(sql`
    INSERT INTO ticket_waiting_entries (id, event_id, session_id)
    VALUES (${newId("ticketWaitingEntry")}, ${input.eventId}, ${input.sessionId})
    ON CONFLICT (event_id, session_id) DO UPDATE
       SET seq = DEFAULT, status = 'waiting', admitted_at = NULL, admit_expires_at = NULL, last_seen_at = now(), created_at = now()
     WHERE ticket_waiting_entries.status IN ('expired', 'done')`);
}

/** 待合室に入り、いまの状態を返す(検証などで使う)。入室の操作だけなら、往復の少ない enterQueue を使う */
export async function joinQueue(d: TicketDb, input: { eventId: string; sessionId: string }) {
  await enterQueue(d, input);
  return queueStatus(d, input);
}

/**
 * 待合室の状態を返す。呼ばれるたびに、入室許可の枠を進める(専用の常駐処理を持たない)。
 * - 入室許可の有効期限は、状態の確認や操作のたびに延びる(使っている人は外されない。すでに切れたものは延ばさない)。
 * - 画面を閉じた人(無通信)と、許可の期限が切れた人は、枠から外れる。
 * - 同時に枠を進める処理は 1 つだけ(取れなかった呼び出しは、枠を進めずに状態だけ返す)。
 *
 * DB との往復の回数を減らしている(本番の関数と DB の間は、往復に 100 ミリ秒以上かかることがあるため):
 * - 許可済みで期限内の人(予約の操作中の大半)は、最初の 1 回の UPDATE だけで返す(枠を進める処理は、待っている人の呼び出しが行う)。
 * - それ以外は 3 回の問い合わせ(自分の記録と、許可済みの確認。枠を進める。順番の取得)。枠を進める処理は 1 つの文にまとめ、
 *   その文の中でアドバイザリロックを取る(文の終わりまでロックが続くため、同時に進めるのは 1 つだけ)。
 */
export async function queueStatus(
  d: TicketDb,
  input: { eventId: string; sessionId: string },
): Promise<QueueStatus> {
  const pid = input.eventId;
  const sid = input.sessionId;

  // 1. 自分の存在を記録し(離脱の検知)、許可済みで期限内なら期限を延ばす。許可済みで期限内なら、これで終わり(速い経路)。
  //    期限が切れた許可は延ばさない(使っていた人だけを延ばす)
  const [mine] = await d.execute<{ status: string; valid: boolean; admit_expires_at: Date | string | null }>(sql`
    UPDATE ticket_waiting_entries
       SET last_seen_at = now(),
           admit_expires_at = CASE WHEN status = 'admitted' AND admit_expires_at >= now()
             THEN now() + make_interval(secs => COALESCE((SELECT queue_admit_ttl_seconds FROM ticket_events WHERE id = ${pid}), 300))
             ELSE admit_expires_at END
     WHERE event_id = ${pid} AND session_id = ${sid} AND status IN ('waiting', 'admitted')
    RETURNING status, (status = 'admitted' AND admit_expires_at >= now()) AS valid, admit_expires_at`);
  if (mine?.valid) return { state: "admitted", admitExpiresAt: new Date(mine.admit_expires_at!) };

  // 2. 枠を進める(期限切れと離脱を外し、空いた枠の分だけ、入室順に許可する)。ロックが取れなければ何もしない
  await d.execute(sql`
    WITH lk AS (SELECT pg_try_advisory_xact_lock(hashtext(${"ticket-queue:" + pid})) AS ok),
    swept AS (
      UPDATE ticket_waiting_entries SET status = 'expired'
       WHERE event_id = ${pid} AND (SELECT ok FROM lk)
         AND ((status = 'admitted' AND admit_expires_at < now())
           OR (status = 'waiting' AND last_seen_at < now() - make_interval(secs => ${QUEUE_STALE_SECONDS})))
      RETURNING id)
    UPDATE ticket_waiting_entries SET status = 'admitted', admitted_at = now(),
           admit_expires_at = now() + make_interval(secs => COALESCE((SELECT queue_admit_ttl_seconds FROM ticket_events WHERE id = ${pid}), 300))
     WHERE id IN (
       SELECT id FROM ticket_waiting_entries
        WHERE event_id = ${pid} AND status = 'waiting' AND (SELECT ok FROM lk)
          AND last_seen_at >= now() - make_interval(secs => ${QUEUE_STALE_SECONDS})
        ORDER BY seq
        LIMIT GREATEST(0, COALESCE((SELECT queue_max_active FROM ticket_events WHERE id = ${pid}), 0)
              - (SELECT count(*) FROM ticket_waiting_entries WHERE event_id = ${pid} AND status = 'admitted' AND admit_expires_at >= now())))`);

  // 3. 自分の状態と、前に並んでいる人数
  const [me] = await d.execute<{ status: string; seq: string | number; admit_expires_at: Date | string | null; ahead: number }>(sql`
    SELECT m.status, m.seq, m.admit_expires_at,
           (SELECT count(*)::int FROM ticket_waiting_entries w WHERE w.event_id = ${pid} AND w.status = 'waiting' AND w.seq < m.seq) AS ahead
      FROM ticket_waiting_entries m
     WHERE m.event_id = ${pid} AND m.session_id = ${sid}`);
  if (!me || me.status === "expired" || me.status === "done") return { state: "none" };
  if (me.status === "admitted") return { state: "admitted", admitExpiresAt: new Date(me.admit_expires_at!) };
  return { state: "waiting", position: me.ahead + 1, ahead: me.ahead };
}

/** 予約の確定後などに、枠を空ける */
export async function leaveQueue(d: TicketDb, input: { eventId: string; sessionId: string }) {
  await d
    .update(q)
    .set({ status: "done" })
    .where(and(eq(q.eventId, input.eventId), eq(q.sessionId, input.sessionId)));
}

/** 入室許可を持っているか(状態の確認だけ。枠を進めない) */
export async function isAdmitted(d: TicketDb, input: { eventId: string; sessionId: string }) {
  const [row] = await d
    .select({ ok: sql<boolean>`${q.status} = 'admitted' AND ${q.admitExpiresAt} >= now()` })
    .from(q)
    .where(and(eq(q.eventId, input.eventId), eq(q.sessionId, input.sessionId)));
  return !!row?.ok;
}
