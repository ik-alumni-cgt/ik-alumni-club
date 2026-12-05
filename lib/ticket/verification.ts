import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { ticketEmailVerifications } from "@/db/schemas/ticket";
import { newId } from "@/lib/ticket/id";
import type { Failure, TicketDb } from "./db";
import { hashVerificationCode, newVerificationCode, normalizeEmail, safeEqualHex } from "./tokens";

/** 認証コードの有効期限（秒）。仮押さえと同じ 10 分 */
export const VERIFICATION_TTL_SECONDS = 600;
/** 1 つのコードで許す失敗回数(lib/ticket/queries.ts の getPerformanceView の、コード送信済みの判定にも、同じ値 5 を使っている) */
export const VERIFICATION_MAX_ATTEMPTS = 5;
/** 同じセッションが 10 分間に発行できるコードの数 */
export const VERIFICATION_MAX_ISSUES = 5;
/**
 * 同じメールアドレス宛てに、10 分間に発行できるコードの数(セッションを変えても数える)。
 * 他人のメールアドレスへ、認証コードのメールを大量に送らせる悪用を防ぐ。
 */
export const VERIFICATION_MAX_ISSUES_PER_EMAIL = 10;

export type IssueResult =
  | { ok: true; verificationId: string; email: string; code: string; expiresAt: Date }
  | Failure<"invalid_email" | "too_many">;

/**
 * 認証コードを発行する。コードの平文は、メール送信のために呼び出し側へ返す（DB にはハッシュだけを保存する）。
 * 同じセッション、同じメールアドレスで未使用のコードは、新しいものを出すと無効にする。
 */
export async function issueEmailVerification(
  d: TicketDb,
  input: { eventId: string; sessionId: string; email: string },
): Promise<IssueResult> {
  const email = normalizeEmail(input.email);
  if (!email) return { ok: false, reason: "invalid_email" };

  return d.transaction(async (tx): Promise<IssueResult> => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"ticket-verify:" + input.sessionId}))`);

    const [{ count }] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(ticketEmailVerifications)
      .where(
        and(
          eq(ticketEmailVerifications.sessionId, input.sessionId),
          sql`${ticketEmailVerifications.createdAt} > now() - make_interval(secs => ${VERIFICATION_TTL_SECONDS})`,
        ),
      );
    if (count >= VERIFICATION_MAX_ISSUES) return { ok: false, reason: "too_many" };

    // 同じメールアドレス宛ての発行数は、セッションをまたいで数える(同じメールアドレスへの同時の発行は直列にする)
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"ticket-verify-email:" + email}))`);
    const [{ count: emailCount }] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(ticketEmailVerifications)
      .where(
        and(
          eq(ticketEmailVerifications.email, email),
          sql`${ticketEmailVerifications.createdAt} > now() - make_interval(secs => ${VERIFICATION_TTL_SECONDS})`,
        ),
      );
    if (emailCount >= VERIFICATION_MAX_ISSUES_PER_EMAIL) return { ok: false, reason: "too_many" };

    await tx
      .update(ticketEmailVerifications)
      .set({ consumedAt: sql`now()` })
      .where(
        and(
          eq(ticketEmailVerifications.sessionId, input.sessionId),
          eq(ticketEmailVerifications.email, email),
          isNull(ticketEmailVerifications.consumedAt),
        ),
      );

    const id = newId("ticketEmailVerification");
    const code = newVerificationCode();
    const [row] = await tx
      .insert(ticketEmailVerifications)
      .values({
        id,
        eventId: input.eventId,
        sessionId: input.sessionId,
        email,
        codeHash: hashVerificationCode(id, code),
        expiresAt: sql`now() + make_interval(secs => ${VERIFICATION_TTL_SECONDS})`,
      })
      .returning({ expiresAt: ticketEmailVerifications.expiresAt });
    return { ok: true, verificationId: id, email, code, expiresAt: row.expiresAt };
  });
}

/**
 * このセッションで、コードを送信済みで、まだ有効(未使用、期限内、失敗回数の上限未満)なものの、メールアドレス。
 * 画面を読み込み直しても、コード入力の段階から再開できるようにするため。メールアドレスは、本人のセッション(署名付き Cookie の ID)にだけ返す。
 */
export async function findPendingVerificationEmail(d: TicketDb, input: { eventId: string; sessionId: string }): Promise<string | null> {
  const [row] = await d
    .select({ email: ticketEmailVerifications.email })
    .from(ticketEmailVerifications)
    .where(
      and(
        eq(ticketEmailVerifications.eventId, input.eventId),
        eq(ticketEmailVerifications.sessionId, input.sessionId),
        isNull(ticketEmailVerifications.consumedAt),
        sql`${ticketEmailVerifications.expiresAt} > now()`,
        sql`${ticketEmailVerifications.attempts} < ${VERIFICATION_MAX_ATTEMPTS}`,
      ),
    )
    .orderBy(sql`${ticketEmailVerifications.createdAt} DESC`)
    .limit(1);
  return row?.email ?? null;
}

/** 確認済みの状態の有効期限(秒)。席を選ぶ前に確認しても、確定まで、コードを再入力しなくてよいように、確認のときに延ばす */
export const VERIFIED_TTL_SECONDS = 1800;

export type VerifyResult = { ok: true; email: string } | Failure<"no_verification" | "code_expired" | "code_locked" | "invalid_code">;

/**
 * メールアドレスの確認。コードを入力して、確認済みにする(コードは消費しない。消費は、申込の確定のとき)。
 * 席を選ぶ前に確認すると、すでに持っているチケットが数えられ、購入の制限が、席を押さえるときから正しく判定される。
 * 間違えたときは、失敗回数を記録する(上限は確定のときと同じ)。確認済みの期限は、確認のときから 30 分に延びる。
 */
export async function verifyEmailCode(d: TicketDb, input: { eventId: string; sessionId: string; code: string }): Promise<VerifyResult> {
  const [v] = await d
    .select({
      id: ticketEmailVerifications.id,
      email: ticketEmailVerifications.email,
      codeHash: ticketEmailVerifications.codeHash,
      attempts: ticketEmailVerifications.attempts,
      verified: sql<boolean>`${ticketEmailVerifications.verifiedAt} IS NOT NULL`,
      expired: sql<boolean>`${ticketEmailVerifications.expiresAt} <= now()`,
    })
    .from(ticketEmailVerifications)
    .where(and(eq(ticketEmailVerifications.eventId, input.eventId), eq(ticketEmailVerifications.sessionId, input.sessionId), isNull(ticketEmailVerifications.consumedAt)))
    .orderBy(desc(ticketEmailVerifications.createdAt))
    .limit(1);
  if (!v) return { ok: false, reason: "no_verification" };
  if (v.expired) return { ok: false, reason: "code_expired" };
  if (v.verified) return { ok: true, email: v.email };
  if (v.attempts >= VERIFICATION_MAX_ATTEMPTS) return { ok: false, reason: "code_locked" };
  if (!safeEqualHex(v.codeHash, hashVerificationCode(v.id, input.code.trim()))) {
    await d.update(ticketEmailVerifications).set({ attempts: sql`${ticketEmailVerifications.attempts} + 1` }).where(eq(ticketEmailVerifications.id, v.id));
    return { ok: false, reason: "invalid_code" };
  }
  await d
    .update(ticketEmailVerifications)
    .set({ verifiedAt: sql`now()`, expiresAt: sql`now() + make_interval(secs => ${VERIFIED_TTL_SECONDS})` })
    .where(eq(ticketEmailVerifications.id, v.id));
  return { ok: true, email: v.email };
}

/** このセッションのメールアドレスの確認が、いま有効(確認済みで、期限内、未使用)か。確認済みの有効期限が切れたことを、画面が気づくために使う */
export async function isEmailVerified(d: TicketDb, input: { eventId: string; sessionId: string }): Promise<boolean> {
  const [row] = await d
    .select({ ok: sql<boolean>`${ticketEmailVerifications.verifiedAt} IS NOT NULL` })
    .from(ticketEmailVerifications)
    .where(
      and(
        eq(ticketEmailVerifications.eventId, input.eventId),
        eq(ticketEmailVerifications.sessionId, input.sessionId),
        isNull(ticketEmailVerifications.consumedAt),
        sql`${ticketEmailVerifications.expiresAt} > now()`,
        sql`${ticketEmailVerifications.attempts} < ${VERIFICATION_MAX_ATTEMPTS}`,
      ),
    )
    .orderBy(desc(ticketEmailVerifications.createdAt))
    .limit(1);
  return row?.ok ?? false;
}
