import { verifyAdmin } from "@/lib/session";
import "server-only";
import { db } from "@/db";
import {
  goodsCategories,
  goodsPreorderItems,
  goodsPreorders,
  goodsProductStocks,
  goodsProducts,
} from "@/db/schemas/goods";
import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import type {
  GoodsCategoryWithProducts,
  GoodsPreorderWithItems,
  GoodsProductWithImages,
} from "@/types/goods";
import { isAcceptingPreorders, type StockStatus } from "@/lib/goods-utils";

type PreorderStatus = (typeof goodsPreorders.$inferSelect)["status"];

export const getGoodsSettings = async () => {
  const settings = await db.query.goodsSettings.findFirst();
  return settings ?? null;
};

export const getIsAcceptingPreorders = async () => {
  const settings = await getGoodsSettings();
  return isAcceptingPreorders(settings?.deadlineAt ?? null);
};

export const getGoodsCategories = async () => {
  await verifyAdmin();

  return db.query.goodsCategories.findMany({
    orderBy: [asc(goodsCategories.sortOrder), asc(goodsCategories.createdAt)],
  });
};

export const getGoodsCategoriesWithProductCount = async () => {
  await verifyAdmin();

  return db
    .select({
      id: goodsCategories.id,
      name: goodsCategories.name,
      sortOrder: goodsCategories.sortOrder,
      productCount: sql<number>`count(${goodsProducts.id})::int`,
    })
    .from(goodsCategories)
    .leftJoin(goodsProducts, eq(goodsProducts.categoryId, goodsCategories.id))
    .groupBy(goodsCategories.id)
    .orderBy(asc(goodsCategories.sortOrder), asc(goodsCategories.createdAt));
};

/**
 * 公開ページ用: 公開中の商品を持つカテゴリのみ、表示順で返す
 */
export const getPublishedGoodsByCategory =
  async (): Promise<GoodsCategoryWithProducts[]> => {
    const categories = await db.query.goodsCategories.findMany({
      orderBy: [asc(goodsCategories.sortOrder), asc(goodsCategories.createdAt)],
      with: {
        products: {
          where: eq(goodsProducts.isPublished, true),
          orderBy: [asc(goodsProducts.sortOrder), asc(goodsProducts.createdAt)],
          with: { images: { orderBy: (images, { asc }) => [asc(images.sortOrder)] } },
        },
      },
    });
    return categories.filter((category) => category.products.length > 0);
  };

/**
 * 管理画面用: 全商品をカテゴリ順 + 商品の表示順で返す
 */
export const getAllGoodsByCategory =
  async (): Promise<GoodsCategoryWithProducts[]> => {
  await verifyAdmin();

    return db.query.goodsCategories.findMany({
      orderBy: [asc(goodsCategories.sortOrder), asc(goodsCategories.createdAt)],
      with: {
        products: {
          orderBy: [asc(goodsProducts.sortOrder), asc(goodsProducts.createdAt)],
          with: { images: { orderBy: (images, { asc }) => [asc(images.sortOrder)] } },
        },
      },
    });
  };

export const getGoodsProductById = async (
  id: string
): Promise<GoodsProductWithImages | null> => {
  const product = await db.query.goodsProducts.findFirst({
    where: eq(goodsProducts.id, id),
    with: { images: { orderBy: (images, { asc }) => [asc(images.sortOrder)] } },
  });
  return product ?? null;
};

export const getGoodsPreorders = async (
  status?: PreorderStatus
): Promise<GoodsPreorderWithItems[]> => {
  return db.query.goodsPreorders.findMany({
    where: status ? eq(goodsPreorders.status, status) : undefined,
    orderBy: [desc(goodsPreorders.createdAt)],
    with: { items: true },
  });
};

export const getGoodsPreorderById = async (id: string) => {
  const preorder = await db.query.goodsPreorders.findFirst({
    where: eq(goodsPreorders.id, id),
    with: { items: true },
  });
  return preorder ?? null;
};

/**
 * 完了画面用: QR トークンから申込を取得する
 */
export const getGoodsPreorderByToken = async (token: string) => {
  const preorder = await db.query.goodsPreorders.findFirst({
    where: eq(goodsPreorders.qrToken, token),
    with: { items: true },
  });
  return preorder ?? null;
};

/**
 * 商品 × サイズ別の必要数（キャンセルを除く）と受け渡し済み数
 */
export const getGoodsSummary = async () => {
  return db
    .select({
      productId: goodsPreorderItems.productId,
      productName: goodsPreorderItems.productName,
      size: goodsPreorderItems.size,
      color: goodsPreorderItems.color,
      requiredQuantity: sql<number>`sum(${goodsPreorderItems.quantity})::int`,
      deliveredQuantity: sql<number>`coalesce(sum(case when ${goodsPreorders.status} = 'delivered' then ${goodsPreorderItems.quantity} else 0 end), 0)::int`,
    })
    .from(goodsPreorderItems)
    .innerJoin(goodsPreorders, eq(goodsPreorders.id, goodsPreorderItems.preorderId))
    .where(ne(goodsPreorders.status, "canceled"))
    .groupBy(
      goodsPreorderItems.productId,
      goodsPreorderItems.productName,
      goodsPreorderItems.size,
      goodsPreorderItems.color
    )
    .orderBy(
      asc(goodsPreorderItems.productName),
      asc(goodsPreorderItems.color),
      asc(goodsPreorderItems.size)
    );
};

/**
 * 売上集計: 受け渡し済みの明細（申込時点の単価）を商品別、カテゴリ別に合計する
 */
export const getGoodsSales = async () => {
  await verifyAdmin();

  return db
    .select({
      productId: goodsPreorderItems.productId,
      productName: goodsPreorderItems.productName,
      categoryName: goodsCategories.name,
      quantity: sql<number>`sum(${goodsPreorderItems.quantity})::int`,
      amount: sql<number>`sum(${goodsPreorderItems.quantity} * ${goodsPreorderItems.unitPrice})::int`,
    })
    .from(goodsPreorderItems)
    .innerJoin(goodsPreorders, eq(goodsPreorders.id, goodsPreorderItems.preorderId))
    .innerJoin(goodsProducts, eq(goodsProducts.id, goodsPreorderItems.productId))
    .innerJoin(goodsCategories, eq(goodsCategories.id, goodsProducts.categoryId))
    .where(eq(goodsPreorders.status, "delivered"))
    .groupBy(
      goodsPreorderItems.productId,
      goodsPreorderItems.productName,
      goodsCategories.name
    )
    .orderBy(asc(goodsCategories.name), asc(goodsPreorderItems.productName));
};


/**
 * 商品ごとの在庫状況（上限、申込済み、残り）。キャンセルを除く申込を数える。
 * 上限が設定された組み合わせだけが対象
 */
export const getStockStatusByProduct = async (
  productIds: string[]
): Promise<Record<string, StockStatus[]>> => {
  if (productIds.length === 0) return {};

  const [stocks, usedRows] = await Promise.all([
    db
      .select()
      .from(goodsProductStocks)
      .where(inArray(goodsProductStocks.productId, productIds)),
    db
      .select({
        productId: goodsPreorderItems.productId,
        color: goodsPreorderItems.color,
        size: goodsPreorderItems.size,
        used: sql<number>`sum(${goodsPreorderItems.quantity})::int`,
      })
      .from(goodsPreorderItems)
      .innerJoin(goodsPreorders, eq(goodsPreorders.id, goodsPreorderItems.preorderId))
      .where(
        and(
          inArray(goodsPreorderItems.productId, productIds),
          ne(goodsPreorders.status, "canceled")
        )
      )
      .groupBy(goodsPreorderItems.productId, goodsPreorderItems.color, goodsPreorderItems.size),
  ]);

  const usedMap = new Map(
    usedRows.map((row) => [`${row.productId}::${row.color ?? ""}::${row.size ?? ""}`, row.used])
  );

  const result: Record<string, StockStatus[]> = {};
  for (const stock of stocks) {
    const used = usedMap.get(`${stock.productId}::${stock.color}::${stock.size}`) ?? 0;
    (result[stock.productId] ??= []).push({
      color: stock.color || null,
      size: stock.size || null,
      limit: stock.quantityLimit,
      used,
      remaining: stock.quantityLimit - used,
    });
  }
  return result;
};

/**
 * 受け渡し済みの申込の寄付額の合計（グッズの売上とは分けて表示する）
 */
export const getGoodsDonationTotal = async () => {
  await verifyAdmin();

  const [row] = await db
    .select({ amount: sql<number>`coalesce(sum(${goodsPreorders.donationAmount}), 0)::int` })
    .from(goodsPreorders)
    .where(eq(goodsPreorders.status, "delivered"));
  return row.amount;
};
