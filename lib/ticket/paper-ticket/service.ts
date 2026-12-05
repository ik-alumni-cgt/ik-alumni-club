import { recordAuditLog } from "@/lib/ticket/audit";
import type { TicketDb } from "../db";
import { paperFileName } from "./filename";
import { loadPaperTickets, type PaperLoad, type PaperScope } from "./load";
import { renderPaperTicketPdf } from "./render";
import { templatesFor } from "./templates";

/**
 * 紙のチケット(PDF)を作り、取得の記録(監査ログ)を残す。ルートハンドラ(認証と入出力)から呼ぶ。
 * 団体の絞り込みは、loadPaperTickets で行う(他の団体の公演とチケットは、取得できない)。
 * 監査ログには、操作(表示、ダウンロード)、公演、件数、範囲、ラベルの名前だけを書く(トークンと QR の内容は書かない)。
 */
export async function createPaperPdf(
  d: TicketDb,
  input: { orgId: string; actorUserId: string; performanceId: string; scope: PaperScope; includeCancelled?: boolean; disposition: "inline" | "attachment"; templateId?: string },
): Promise<{ ok: true; bytes: Uint8Array; count: number; file: { utf8: string; ascii: string } } | Extract<PaperLoad, { ok: false }>> {
  const loaded = await loadPaperTickets(d, input.orgId, input.performanceId, input.scope, { includeCancelled: input.includeCancelled });
  if (!loaded.ok) return loaded;
  // 指定がない、または、この公演で使えないテンプレートは、既定(専用のものがあれば、それ)にする
  const usable = templatesFor({ orgSlug: loaded.orgSlug, startsAt: loaded.startsAt });
  const template = usable.find((t) => t.id === input.templateId) ?? usable[0];
  const bytes = await renderPaperTicketPdf(loaded.items, { templateId: template.id, title: `チケット ${loaded.performanceTitle}` });
  const labelDetail = loaded.labelName ? { label: loaded.labelName } : input.scope.kind === "label" && input.scope.labelId === null ? { label: "(未指定)" } : {};
  await recordAuditLog({
    actorUserId: input.actorUserId,
    orgId: input.orgId,
    action: input.disposition === "attachment" ? "ticket_paper.download" : "ticket_paper.view",
    targetType: "ticket_performances",
    targetId: input.performanceId,
    detail: { count: loaded.items.length, scope: input.scope.kind, ...labelDetail, cancelledIncluded: !!input.includeCancelled, template: template.id },
  });
  return { ok: true, bytes, count: loaded.items.length, file: paperFileName({ performanceTitle: loaded.performanceTitle, labelName: loaded.labelName }) };
}
