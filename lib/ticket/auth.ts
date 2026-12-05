import "server-only";
import { verifyAdmin } from "@/lib/session";
import { TICKET_ORG } from "./org";

/** チケットの管理画面と管理の操作は、IK の管理者(members.role = admin)だけが使える */
export async function requireTicketAdmin() {
  const { userId, member } = await verifyAdmin();
  const session = { id: userId, memberId: member.id };
  return { user: session, org: TICKET_ORG };
}
