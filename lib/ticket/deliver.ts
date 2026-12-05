import { eq, inArray, sql } from "drizzle-orm";
import { ticketMailLogs, ticketPerformances } from "@/db/schemas/ticket";
import { newId } from "@/lib/ticket/id";
import type { TicketDb } from "./db";
import { Resend } from "resend";
import { isDeliveryOk, isProductionEnv, mailFrom, sendMail, type MailBody } from "./mail";

type Kind = typeof ticketMailLogs.$inferSelect["kind"];

/**
 * メールを送り、配信履歴(ticket_mail_logs)に残す。本文は保存しない。
 * リマインドは (order_id, performance_id, kind) が一意なので、二重に送られない(すでに記録があれば何もしない)。
 * 戻り値の sent は「送信を依頼できた」こと。失敗は履歴に error を残し、例外にしない。
 */
export async function deliver(
  d: TicketDb,
  input: {
    performanceId: string;
    orderId?: string | null;
    kind: Kind;
    to: string;
    mail: MailBody;
    batchId?: string;
  },
): Promise<{ sent: boolean; skipped?: boolean; error?: string }> {
  const [perf] = await d
    .select({ eventId: ticketPerformances.eventId })
    .from(ticketPerformances)
    .where(eq(ticketPerformances.id, input.performanceId));
  if (!perf) return { sent: false, error: "performance_not_found" };

  const id = newId("ticketMailLog");
  const inserted = await d
    .insert(ticketMailLogs)
    .values({
      id,
      eventId: perf.eventId,
      performanceId: input.performanceId,
      orderId: input.orderId ?? null,
      kind: input.kind,
      batchId: input.batchId ?? null,
      toEmail: input.to,
    })
    .onConflictDoNothing()
    .returning({ id: ticketMailLogs.id });
  if (inserted.length === 0) return { sent: false, skipped: true };

  try {
    const res = await sendMail({ to: input.to, ...input.mail });
    const ok = isDeliveryOk(res);
    await d
      .update(ticketMailLogs)
      .set({ status: ok ? "sent" : "failed", sentAt: ok ? sql`now()` : null, error: ok ? null : (res as { error?: string }).error ?? "send_failed" })
      .where(eq(ticketMailLogs.id, id));
    return ok ? { sent: true } : { sent: false, error: (res as { error?: string }).error };
  } catch (e) {
    const error = e instanceof Error ? e.message : "send_failed";
    await d.update(ticketMailLogs).set({ status: "failed", error }).where(eq(ticketMailLogs.id, id));
    return { sent: false, error };
  }
}

export type BatchItem = { orderId?: string | null; to: string; mail: MailBody };

/** 配信サービスの一括送信の 1 回あたりの上限(Resend は 100 通)と、送信レートに合わせた待ち時間 */
const CHUNK = 100;
const CHUNK_WAIT_MS = 600;

/**
 * 同じ公演の多数のメール(一斉案内、前日リマインド)を、一括で送る。
 * - 先に配信履歴(queued)をまとめて記録する。リマインドは (order_id, performance_id, kind) が一意なので、記録できなかったもの
 *   (すでに送信済み)は、送らずにスキップする。
 * - 送信は 100 通ずつの一括送信(デモ表示のときは、送信箱に 1 通ずつ出す)。失敗は、その塊の履歴に error を残す。
 * 数百から千通の送信でも、関数の実行時間に収まる(1 通ずつ間隔を空ける方式では、収まらない)。
 */
export async function deliverBatch(
  d: TicketDb,
  input: { performanceId: string; kind: Kind; batchId?: string; items: BatchItem[] },
): Promise<{ queued: number; sent: number; failed: number; skipped: number }> {
  const [perf] = await d
    .select({ eventId: ticketPerformances.eventId })
    .from(ticketPerformances)
    .where(eq(ticketPerformances.id, input.performanceId));
  if (!perf || input.items.length === 0) return { queued: 0, sent: 0, failed: 0, skipped: input.items.length };

  const rows = input.items.map((item) => ({
    id: newId("ticketMailLog"),
    eventId: perf.eventId,
    performanceId: input.performanceId,
    orderId: item.orderId ?? null,
    kind: input.kind,
    batchId: input.batchId ?? null,
    toEmail: item.to,
  }));
  const queued: { id: string; item: BatchItem }[] = [];
  for (let i = 0; i < rows.length; i += 500) {
    const part = rows.slice(i, i + 500);
    const inserted = await d.insert(ticketMailLogs).values(part).onConflictDoNothing().returning({ id: ticketMailLogs.id });
    const ok = new Set(inserted.map((r) => r.id));
    part.forEach((r, k) => ok.has(r.id) && queued.push({ id: r.id, item: input.items[i + k] }));
  }

  let sent = 0;
  let failed = 0;
  const apiKey = process.env.RESEND_API_KEY;
  const real = !!apiKey;

  for (let i = 0; i < queued.length; i += CHUNK) {
    const chunk = queued.slice(i, i + CHUNK);
    const ids = chunk.map((c) => c.id);
    let error: string | null = null;
    try {
      if (real) {
        const res = await new Resend(apiKey).batch.send(
          chunk.map((c) => ({ from: mailFrom(), to: c.item.to, subject: c.item.mail.subject, text: c.item.mail.text, ...(c.item.mail.html ? { html: c.item.mail.html } : {}) })),
        );
        if (res.error) error = res.error.message ?? "batch_failed";
      } else if (!apiKey && isProductionEnv()) {
        // 本番でキーが未設定: 送信せず、失敗として記録する(本文と宛先はログに出さない)
        error = "no_api_key";
      } else {
        // 送信設定なし(開発と検証): ログに 1 通ずつ出す
        for (const c of chunk) await sendMail({ to: c.item.to, ...c.item.mail });
      }
    } catch (e) {
      error = e instanceof Error ? e.message : "batch_failed";
    }
    await d
      .update(ticketMailLogs)
      .set(error ? { status: "failed", error } : { status: "sent", sentAt: sql`now()` })
      .where(inArray(ticketMailLogs.id, ids));
    if (error) failed += chunk.length;
    else sent += chunk.length;
    if (real && i + CHUNK < queued.length) await new Promise((r) => setTimeout(r, CHUNK_WAIT_MS));
  }
  return { queued: queued.length, sent, failed, skipped: input.items.length - queued.length };
}
