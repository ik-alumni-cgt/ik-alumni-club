import { eq, sql } from "drizzle-orm";
import { ticketOrders, ticketPaymentNotices } from "@/db/schemas/ticket";
import { newId } from "@/lib/ticket/id";
import { inTx, type Failure, type TicketDb } from "./db";
import { cleanApplicantName, ORDER_NOTE_MAX, PAYMENT_NOTICE_MEMO_MAX } from "./labels";

/**
 * お客様からの問い合わせ対応(お振込みのご連絡)。
 * 名義に予約番号を付けられない、別の名義で振り込む、といった場合に、お客様が申告し、事務局が、申告と金額、日付で、入金を確認する。
 * 管理者向けの処理(メールの再送、メールアドレスの修正、内部メモ)は、lib/ticket/admin.ts にある。
 */

/** 日付(YYYY-MM-DD)の形式と、実在する日付かを確かめる */
export function isRealDate(v: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

/**
 * 振込日の検証。実在する日付で、申込の日(日本時間)から、今日(日本時間)までなら、整形した値を返す。範囲外は null。
 * YYYY-MM-DD の文字列は、辞書順で日付の順になる。
 */
export function cleanPaidOn(raw: string, orderedOn: string, today: string): string | null {
  const v = raw.trim();
  return isRealDate(v) && v >= orderedOn && v <= today ? v : null;
}

/** メモ(任意)を整える。前後の空白を除く。空は null。上限を超えたら undefined */
export function cleanNoticeMemo(raw: string | null | undefined): string | null | undefined {
  const v = (raw ?? "").replace(/\r\n?/g, "\n").trim();
  if (!v) return null;
  return [...v].length > PAYMENT_NOTICE_MEMO_MAX ? undefined : v;
}

/** 内部メモの本文を整える。空は "empty"、上限超えは "too_long" */
export function cleanOrderNote(raw: string | null | undefined): { ok: true; body: string } | Failure<"empty" | "too_long"> {
  const v = (raw ?? "").replace(/\r\n?/g, "\n").trim();
  if (!v) return { ok: false, reason: "empty" };
  if ([...v].length > ORDER_NOTE_MAX) return { ok: false, reason: "too_long" };
  return { ok: true, body: v };
}

/**
 * お振込みのご連絡を保存する(予約管理ページから。管理リンクのトークンのハッシュで、申込を特定する)。
 * - 未入金の申込だけ受け付ける(入金済み、支払い不要は not_unpaid)。申込の行をロックして確かめるため、入金の確認と同時でも、入金済みのあとに保存されない。
 * - 1 つの申込につき、最新の 1 件だけ保持する(再送信は、上書き。updated: true)。
 * - 振込人名はカタカナ(お申し込みのお名前と同じ検証)。振込日は、申込の日から今日(日本時間)まで。メモは任意、200 字まで。
 * 個人情報(振込人名)は、ログに出さない。
 */
export async function submitPaymentNotice(
  d: TicketDb,
  input: { manageTokenHash: string; payerName: string; paidOn: string; memo?: string | null },
): Promise<{ ok: true; updated: boolean } | Failure<"not_found" | "not_unpaid" | "invalid_name" | "invalid_paid_on" | "memo_too_long">> {
  return inTx(d, async (tx) => {
    const [o] = await tx
      .select({
        id: ticketOrders.id,
        status: ticketOrders.paymentStatus,
        orderedOn: sql<string>`to_char(${ticketOrders.createdAt} AT TIME ZONE 'Asia/Tokyo', 'YYYY-MM-DD')`,
        today: sql<string>`to_char(now() AT TIME ZONE 'Asia/Tokyo', 'YYYY-MM-DD')`,
      })
      .from(ticketOrders)
      .where(eq(ticketOrders.manageTokenHash, input.manageTokenHash))
      .for("update");
    if (!o) return { ok: false, reason: "not_found" } as const;
    if (o.status !== "unpaid") return { ok: false, reason: "not_unpaid" } as const;
    const payerName = cleanApplicantName(input.payerName);
    if (!payerName) return { ok: false, reason: "invalid_name" } as const;
    const paidOn = cleanPaidOn(input.paidOn, o.orderedOn, o.today);
    if (!paidOn) return { ok: false, reason: "invalid_paid_on" } as const;
    const memo = cleanNoticeMemo(input.memo);
    if (memo === undefined) return { ok: false, reason: "memo_too_long" } as const;

    const [existing] = await tx.select({ id: ticketPaymentNotices.id }).from(ticketPaymentNotices).where(eq(ticketPaymentNotices.orderId, o.id));
    if (existing) {
      await tx.update(ticketPaymentNotices).set({ payerName, paidOn, memo, updatedAt: sql`now()` }).where(eq(ticketPaymentNotices.id, existing.id));
      return { ok: true, updated: true } as const;
    }
    await tx.insert(ticketPaymentNotices).values({ id: newId("ticketPaymentNotice"), orderId: o.id, payerName, paidOn, memo });
    return { ok: true, updated: false } as const;
  });
}

/** メールアドレスのマスク(監査ログ用)。ローカル部は先頭 1 文字だけ残し、ドメインは残す。例: a***@example.com */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at <= 0) return "***";
  return `${[...email.slice(0, at)][0]}***${email.slice(at)}`;
}
