import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { and, asc, eq, or, isNull } from "drizzle-orm";
import { db } from "@/db";
import { ticketEvents, ticketGateStaff, ticketPerformances } from "@/db/schemas/ticket";
import { auth } from "@/lib/auth";
import { members } from "@/db/schemas/member";
import { TICKET_ORG } from "./org";

export const GATE_LOGIN_PATH = "/ticket/gate/login";

export type GateViewer = {
  kind: "gate" | "admin";
  userId: string;
  name: string;
  orgId: string;
  /** NULL はその団体の全イベント */
  eventId: string | null;
};

/**
 * 受付(入場の記録)ができる人。次のどちらか。
 * - 受付スタッフ(ticket_gate_staff): 自分のイベントの受付だけ。公演の設定や予約の取り消しなど、管理の機能は使えない。
 * - IK の管理者(members.role = admin): すべてのイベントの受付も行える。
 * 団体とイベントでの絞り込みは、必ずここで返す orgId / eventId で行う。
 */
export async function getGateViewer(): Promise<GateViewer | null> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return null;
  const user = session.user;

  const [g] = await db
    .select()
    .from(ticketGateStaff)
    .where(eq(ticketGateStaff.userId, user.id))
    .limit(1);
  if (g) return { kind: "gate", userId: user.id, name: user.name, orgId: g.orgId, eventId: g.eventId };

  const [m] = await db.select({ role: members.role }).from(members).where(eq(members.userId, user.id)).limit(1);
  if (m?.role === "admin") return { kind: "admin", userId: user.id, name: user.name, orgId: TICKET_ORG.id, eventId: null };
  return null;
}

export async function requireGate() {
  const v = await getGateViewer();
  if (!v) redirect(GATE_LOGIN_PATH);
  return v;
}

/** 受付できる公演(公開中の公演のみ。イベントが公開中で、自分の団体、自分のイベントに限る) */
export async function listGatePerformances(v: GateViewer) {
  return db
    .select({ id: ticketPerformances.id, title: ticketPerformances.title, eventName: ticketEvents.name, startsAt: ticketPerformances.startsAt })
    .from(ticketPerformances)
    .innerJoin(ticketEvents, eq(ticketEvents.id, ticketPerformances.eventId))
    .where(
      and(
        eq(ticketEvents.orgId, v.orgId),
        eq(ticketEvents.status, "open"),
        eq(ticketPerformances.status, "published"),
        v.eventId ? or(eq(ticketEvents.id, v.eventId), isNull(ticketEvents.id)) : undefined,
      ),
    )
    .orderBy(asc(ticketPerformances.startsAt));
}
