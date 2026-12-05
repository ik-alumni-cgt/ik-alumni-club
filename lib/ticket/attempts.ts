import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { ticketAttempts } from "@/db/schemas/ticket";
import { newId } from "@/lib/ticket/id";
import { sha256Hex } from "./tokens";

type Kind = typeof ticketAttempts.$inferSelect["kind"];

/** 制限の単位。IP とセッションのどちらも使えないときは、共通のキーにする（まとめて制限される） */
export function attemptKey(ip: string | null, sessionId: string | null) {
  return sha256Hex(`${ip ?? "-"}|${sessionId ?? "-"}`).slice(0, 32);
}

/** 直近 windowSeconds 秒の失敗が max 回以上なら true */
export async function isBlocked(kind: Kind, key: string, max = 10, windowSeconds = 600) {
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(ticketAttempts)
    .where(
      and(
        eq(ticketAttempts.kind, kind),
        eq(ticketAttempts.key, key),
        eq(ticketAttempts.success, false),
        sql`${ticketAttempts.createdAt} > now() - make_interval(secs => ${windowSeconds})`,
      ),
    );
  return n >= max;
}

export async function recordAttempt(kind: Kind, key: string, success: boolean) {
  // 成功の記録は、どこにも使わない(制限は、失敗の回数だけで判定する)。本番の関数と DB の間は往復が遅いため、書かない
  if (success) return;
  await db.insert(ticketAttempts).values({ id: newId("ticketAttempt"), kind, key, success });
}

/**
 * 失敗の回数を確かめ、上限に達していなければ、1 回分の記録を足す(1 回の問い合わせ)。上限に達していれば true(記録しない)。
 * 待合室への入室のように、毎回記録して回数を制限する操作に使う(isBlocked と recordAttempt の 2 回の問い合わせを、1 回にまとめる)。
 */
export async function consumeAttempt(kind: Kind, key: string, max: number, windowSeconds: number) {
  const [row] = await db.execute<{ blocked: boolean }>(sql`
    WITH c AS (
      SELECT count(*)::int AS n FROM ticket_attempts
       WHERE kind = ${kind} AND key = ${key} AND success = false AND created_at > now() - make_interval(secs => ${windowSeconds})),
    ins AS (
      INSERT INTO ticket_attempts (id, kind, key, success)
      SELECT ${newId("ticketAttempt")}, ${kind}, ${key}, false WHERE (SELECT n FROM c) < ${max}
      RETURNING id)
    SELECT (SELECT n FROM c) >= ${max} AS blocked`);
  return row.blocked;
}

/** 合言葉の入力の前の確認(入室許可の有無と、失敗の回数が上限か)を、1 回の問い合わせで行う */
export async function passphraseGate(input: { performanceId: string; sessionId: string; key: string; max?: number; windowSeconds?: number }) {
  const max = input.max ?? 10;
  const windowSeconds = input.windowSeconds ?? 600;
  const [row] = await db.execute<{ admitted: boolean; blocked: boolean }>(sql`
    SELECT EXISTS (SELECT 1 FROM ticket_waiting_entries w WHERE w.performance_id = ${input.performanceId} AND w.session_id = ${input.sessionId}
                    AND w.status = 'admitted' AND w.admit_expires_at >= now()) AS admitted,
           (SELECT count(*)::int FROM ticket_attempts WHERE kind = 'passphrase' AND key = ${input.key} AND success = false
              AND created_at > now() - make_interval(secs => ${windowSeconds})) >= ${max} AS blocked`);
  return row;
}
