"use server";

import { db } from "@/db";
import {
  goodsProductImages,
  goodsProductStocks,
  goodsProducts,
} from "@/db/schemas/goods";
import { variantCombinations, variantKey } from "@/lib/goods-utils";
import { verifyAdmin } from "@/lib/session";
import {
  generatePresignedPutUrl,
  type PresignedPutUrlResult,
} from "@/lib/storage";
import { goodsProductSchema, type GoodsProductData } from "@/zod/goods";
import { asc, eq, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { revalidatePath } from "next/cache";

const revalidateGoods = () => {
  revalidatePath("/admin/goods");
  revalidatePath("/goods");
  revalidatePath("/goods/preorder");
};

/**
 * 商品画像アップロード用の Presigned PUT URL を一括生成する
 */
export async function generateGoodsImagePresignedUrls(
  requests: { contentType: string }[]
): Promise<PresignedPutUrlResult[]> {
  await verifyAdmin();

  if (requests.length > 20) {
    throw new Error("一度にアップロードできる画像は20枚までです");
  }
  if (requests.some((req) => !req.contentType.startsWith("image/"))) {
    throw new Error("画像ファイルのみアップロードできます");
  }

  return Promise.all(
    requests.map((req) =>
      generatePresignedPutUrl({
        key: `goods/${nanoid()}`,
        contentType: req.contentType,
      })
    )
  );
}

// 現在のカラーとサイズに存在する組み合わせの上限だけを残す（外した選択肢の在庫は捨てる）
const toStockRows = (data: GoodsProductData) => {
  const valid = new Set(
    variantCombinations(data.colors, data.sizes).map((combo) => variantKey(combo.color, combo.size))
  );
  return data.stocks
    .filter((stock) => valid.has(variantKey(stock.color, stock.size)))
    .map((stock) => ({
      color: stock.color ?? "",
      size: stock.size ?? "",
      quantityLimit: stock.limit,
    }));
};

const nextSortOrder = async (categoryId: string) => {
  const [{ maxOrder }] = await db
    .select({ maxOrder: sql<number>`coalesce(max(${goodsProducts.sortOrder}), -1)::int` })
    .from(goodsProducts)
    .where(eq(goodsProducts.categoryId, categoryId));
  return maxOrder + 1;
};

export async function createGoodsProduct(formData: GoodsProductData) {
  await verifyAdmin();
  const data = goodsProductSchema.parse(formData);
  const sortOrder = await nextSortOrder(data.categoryId);

  const product = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(goodsProducts)
      .values({
        categoryId: data.categoryId,
        name: data.name,
        description: data.description || null,
        price: data.price,
        sizes: data.sizes,
        colors: data.colors,
        isPublished: data.isPublished,
        sortOrder,
      })
      .returning();

    if (data.imageUrls.length > 0) {
      await tx.insert(goodsProductImages).values(
        data.imageUrls.map((imageUrl, index) => ({
          productId: created.id,
          imageUrl,
          sortOrder: index,
        }))
      );
    }

    const stockRows = toStockRows(data);
    if (stockRows.length > 0) {
      await tx
        .insert(goodsProductStocks)
        .values(stockRows.map((row) => ({ ...row, productId: created.id })));
    }
    return created;
  });

  revalidateGoods();
  return product;
}

export async function updateGoodsProduct(id: string, formData: GoodsProductData) {
  await verifyAdmin();
  const data = goodsProductSchema.parse(formData);

  const current = await db.query.goodsProducts.findFirst({
    where: eq(goodsProducts.id, id),
  });
  if (!current) throw new Error("商品が見つかりません");

  // カテゴリを変えた場合は、移動先の末尾に並べる
  const sortOrder =
    current.categoryId === data.categoryId
      ? current.sortOrder
      : await nextSortOrder(data.categoryId);

  await db.transaction(async (tx) => {
    await tx
      .update(goodsProducts)
      .set({
        categoryId: data.categoryId,
        name: data.name,
        description: data.description || null,
        price: data.price,
        sizes: data.sizes,
        colors: data.colors,
        isPublished: data.isPublished,
        sortOrder,
      })
      .where(eq(goodsProducts.id, id));

    // 画像は渡された順序で置き換える（追加・削除・並び替えを一括反映）
    await tx.delete(goodsProductImages).where(eq(goodsProductImages.productId, id));
    if (data.imageUrls.length > 0) {
      await tx.insert(goodsProductImages).values(
        data.imageUrls.map((imageUrl, index) => ({
          productId: id,
          imageUrl,
          sortOrder: index,
        }))
      );
    }

    // 在庫は、渡された内容で置き換える（申込済みの数は、申込の明細から数える）
    await tx.delete(goodsProductStocks).where(eq(goodsProductStocks.productId, id));
    const stockRows = toStockRows(data);
    if (stockRows.length > 0) {
      await tx.insert(goodsProductStocks).values(stockRows.map((row) => ({ ...row, productId: id })));
    }
  });

  revalidateGoods();
  revalidatePath(`/admin/goods/${id}`);
}

export async function toggleGoodsProductPublished(id: string, isPublished: boolean) {
  await verifyAdmin();
  await db
    .update(goodsProducts)
    .set({ isPublished })
    .where(eq(goodsProducts.id, id));
  revalidateGoods();
}

export async function moveGoodsProduct(id: string, direction: "up" | "down") {
  await verifyAdmin();

  const product = await db.query.goodsProducts.findFirst({
    where: eq(goodsProducts.id, id),
  });
  if (!product) return;

  const siblings = await db
    .select({ id: goodsProducts.id })
    .from(goodsProducts)
    .where(eq(goodsProducts.categoryId, product.categoryId))
    .orderBy(asc(goodsProducts.sortOrder), asc(goodsProducts.createdAt));

  const index = siblings.findIndex((item) => item.id === id);
  const target = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || target < 0 || target >= siblings.length) return;

  [siblings[index], siblings[target]] = [siblings[target], siblings[index]];

  await db.transaction(async (tx) => {
    for (const [order, item] of siblings.entries()) {
      await tx
        .update(goodsProducts)
        .set({ sortOrder: order })
        .where(eq(goodsProducts.id, item.id));
    }
  });

  revalidateGoods();
}

/**
 * 申込の明細に使われている商品は削除できない（非公開にする）
 */
export async function deleteGoodsProduct(
  id: string
): Promise<{ success: true } | { success: false; error: string }> {
  await verifyAdmin();

  try {
    await db.delete(goodsProducts).where(eq(goodsProducts.id, id));
  } catch (error) {
    console.error("Failed to delete goods product:", error);
    return {
      success: false,
      error: "申込に使われている商品は削除できません。非公開にしてください",
    };
  }

  revalidateGoods();
  return { success: true };
}
