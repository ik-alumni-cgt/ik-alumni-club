"use server";

import { db } from "@/db";
import { goodsSettings } from "@/db/schemas/goods";
import { verifyAdmin } from "@/lib/session";
import { goodsSettingsSchema, type GoodsSettingsData } from "@/zod/goods";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";

export async function saveGoodsSettings(formData: GoodsSettingsData) {
  await verifyAdmin();
  const data = goodsSettingsSchema.parse(formData);
  const deadlineAt = data.deadlineAt ? new Date(data.deadlineAt) : null;

  const existing = await db.query.goodsSettings.findFirst();

  if (existing) {
    await db
      .update(goodsSettings)
      .set({ deadlineAt })
      .where(eq(goodsSettings.id, existing.id));
  } else {
    await db.insert(goodsSettings).values({ deadlineAt });
  }

  revalidatePath("/admin/goods/settings");
  revalidatePath("/goods");
  revalidatePath("/goods/preorder");
}
