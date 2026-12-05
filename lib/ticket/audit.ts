import { db } from "@/db";
import { ticketAuditLogs } from "@/db/schemas/ticket";
import { newId } from "@/lib/ticket/id";

type AuditEntry = {
  actorUserId?: string | null;
  orgId?: string | null;
  /** 例: ticket_event.create */
  action: string;
  targetType?: string;
  targetId?: string;
  detail?: Record<string, unknown>;
  ipAddress?: string | null;
};

/** db 本体でもトランザクションでも渡せる(操作と同じトランザクションで記録したいとき用) */
type Executor = Pick<typeof db, "insert">;

export async function recordAuditLog(entry: AuditEntry, executor: Executor = db) {
  await executor.insert(ticketAuditLogs).values({ id: newId("audit"), ...entry });
}
