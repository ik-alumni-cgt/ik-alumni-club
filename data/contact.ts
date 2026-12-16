import { verifyAdmin } from "@/lib/session";
import "server-only";
import { db } from "@/db";
import { contacts } from "@/db/schemas/contacts";
import { and, count, desc, eq, gt, sql } from "drizzle-orm";

export const getAllContacts = async () => {
  await verifyAdmin();

  return db.query.contacts.findMany({
    orderBy: [desc(contacts.createdAt)],
  });
};

export const getContact = async (id: string) => {
  await verifyAdmin();

  return db.query.contacts.findFirst({
    where: eq(contacts.id, id),
  });
};

export const getRecentContactCountByEmail = async (email: string) => {
  const [row] = await db
    .select({ value: count() })
    .from(contacts)
    .where(
      and(
        eq(sql`lower(${contacts.email})`, email.toLowerCase()),
        gt(contacts.createdAt, sql`now() - interval '1 hour'`)
      )
    );
  return row?.value ?? 0;
};
