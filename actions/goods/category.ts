"use server";

import { db } from "@/db";
import { goodsCategories, goodsProducts } from "@/db/schemas/goods";
import { verifyAdmin } from "@/lib/session";
import { goodsCategorySchema, type GoodsCategoryData } from "@/zod/goods";
import { asc, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";

const revalidateGoods = () => {
  revalidatePath("/admin/goods");
  revalidatePath("/admin/goods/categories");
  revalidatePath("/goods");
};

export async function createGoodsCategory(formData: GoodsCategoryData) {
  await verifyAdmin();
  const data = goodsCategorySchema.parse(formData);

  const [{ maxOrder }] = await db
    .select({ maxOrder: sql<number>`coalesce(max(${goodsCategories.sortOrder}), -1)::int` })
    .from(goodsCategories);

  const [category] = await db
    .insert(goodsCategories)
    .values({ name: data.name, sortOrder: maxOrder + 1 })
    .returning();

  revalidateGoods();
  return category;
}

export async function updateGoodsCategory(id: string, formData: GoodsCategoryData) {
  await verifyAdmin();
  const data = goodsCategorySchema.parse(formData);

  await db
    .update(goodsCategories)
    .set({ name: data.name })
    .where(eq(goodsCategories.id, id));

  revalidateGoods();
}

export async function moveGoodsCategory(id: string, direction: "up" | "down") {
  await verifyAdmin();

  const categories = await db
    .select({ id: goodsCategories.id })
    .from(goodsCategories)
    .orderBy(asc(goodsCategories.sortOrder), asc(goodsCategories.createdAt));

  const index = categories.findIndex((category) => category.id === id);
  const target = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || target < 0 || target >= categories.length) return;

  [categories[index], categories[target]] = [categories[target], categories[index]];

  await db.transaction(async (tx) => {
    for (const [order, category] of categories.entries()) {
      await tx
        .update(goodsCategories)
        .set({ sortOrder: order })
        .where(eq(goodsCategories.id, category.id));
    }
  });

  revalidateGoods();
}

/**
 * 商品が紐付いているカテゴリは削除できない
 */
export async function deleteGoodsCategory(
  id: string
): Promise<{ success: true } | { success: false; error: string }> {
  await verifyAdmin();

  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(goodsProducts)
    .where(eq(goodsProducts.categoryId, id));

  if (count > 0) {
    return { success: false, error: "商品が紐付いているため削除できません" };
  }

  await db.delete(goodsCategories).where(eq(goodsCategories.id, id));
  revalidateGoods();
  return { success: true };
}
