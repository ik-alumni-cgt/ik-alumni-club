"use server";

import { db } from "@/db";
import {
  goodsPreorderItems,
  goodsPreorders,
  goodsProductStocks,
  goodsProducts,
} from "@/db/schemas/goods";
import { getIsAcceptingPreorders } from "@/data/goods";
import { sendGoodsPreorderConfirmationEmail } from "@/lib/email";
import { getBaseURL } from "@/lib/get-base-url";
import { verifyAdmin, verifyGoodsStaff } from "@/lib/session";
import { verifyTurnstileToken } from "@/lib/turnstile";
import {
  goodsPreorderSchema,
  goodsPreorderUpdateSchema,
  type GoodsPreorderData,
  type GoodsPreorderUpdateData,
} from "@/zod/goods";
import type { GoodsPreorderWithItems } from "@/types/goods";
import { and, eq, inArray, ne, or, sql } from "drizzle-orm";
import { customAlphabet, nanoid } from "nanoid";
import { revalidatePath } from "next/cache";
import QRCode from "qrcode";

// 読み間違えやすい文字（0 と O、1 と I など）を除いた受付番号用の文字
const generateReceiptNumber = customAlphabet("ABCDEFGHJKLMNPQRSTUVWXYZ23456789", 6);

type Result<T = object> = ({ success: true } & T) | { success: false; error: string };

const revalidateAdmin = (id?: string) => {
  revalidatePath("/goods-staff/preorders");
  revalidatePath("/goods-staff/summary");
  revalidatePath("/admin/goods/sales");
  if (id) revalidatePath(`/goods-staff/preorders/${id}`);
};

// 在庫不足は、トランザクションを巻き戻して、利用者に分かる文言で返す
class StockShortageError extends Error {}

const isUniqueViolation = (error: unknown): boolean => {
  const code = (error as { code?: string })?.code;
  const causeCode = (error as { cause?: { code?: string } })?.cause?.code;
  return code === "23505" || causeCode === "23505";
};

/**
 * 公開フォームからの申込。決済は行わない（支払いは当日会場）
 */
export async function createGoodsPreorder(
  input: GoodsPreorderData
): Promise<Result<{ qrToken: string }>> {
  const parsed = goodsPreorderSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "入力内容を確認してください" };
  }
  const data = parsed.data;

  if (!(await verifyTurnstileToken(data.turnstileToken))) {
    return { success: false, error: "確認に失敗しました。もう一度お試しください" };
  }

  // 締切は画面表示だけでなく、申込を受ける側でも検証する
  if (!(await getIsAcceptingPreorders())) {
    return { success: false, error: "受付は終了しました" };
  }

  const productIds = [...new Set(data.items.map((item) => item.productId))];
  const products = await db.query.goodsProducts.findMany({
    where: and(inArray(goodsProducts.id, productIds), eq(goodsProducts.isPublished, true)),
    with: { images: { orderBy: (images, { asc }) => [asc(images.sortOrder)], limit: 1 } },
  });
  const productMap = new Map(products.map((product) => [product.id, product]));

  // 同じ商品とサイズの行はまとめる
  const merged = new Map<
    string,
    { productId: string; size: string | null; color: string | null; quantity: number }
  >();
  for (const item of data.items) {
    const product = productMap.get(item.productId);
    if (!product || product.price === null) {
      return { success: false, error: "選択できない商品が含まれています" };
    }
    if (product.sizes.length > 0) {
      if (!item.size || !product.sizes.includes(item.size)) {
        return { success: false, error: `${product.name} のサイズを選択してください` };
      }
    } else if (item.size) {
      return { success: false, error: `${product.name} にはサイズがありません` };
    }

    if (product.colors.length > 0) {
      if (!item.color || !product.colors.includes(item.color)) {
        return { success: false, error: `${product.name} の色を選択してください` };
      }
    } else if (item.color) {
      return { success: false, error: `${product.name} には色の指定がありません` };
    }

    const key = `${item.productId}::${item.size ?? ""}::${item.color ?? ""}`;
    const existing = merged.get(key);
    if (existing) {
      existing.quantity += item.quantity;
    } else {
      merged.set(key, {
        productId: item.productId,
        size: item.size,
        color: item.color,
        quantity: item.quantity,
      });
    }
  }

  const itemRows = [...merged.values()].map((item) => {
    const product = productMap.get(item.productId)!;
    return {
      productId: item.productId,
      productName: product.name,
      size: item.size,
      color: item.color,
      quantity: item.quantity,
      unitPrice: product.price!,
    };
  });
  const total = itemRows.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);

  const qrToken = nanoid(32);
  let receiptNumber = "";

  // 受付番号は一意制約に当たったら作り直す
  for (let attempt = 0; attempt < 5; attempt++) {
    receiptNumber = generateReceiptNumber();
    try {
      await db.transaction(async (tx) => {
        // 在庫の上限がある商品は、行をロックして残数を数える。
        // 同時に申込が来ても、先に確定した申込を見てから判定するため、上限を超えない
        const stockRows = await tx
          .select()
          .from(goodsProductStocks)
          .where(inArray(goodsProductStocks.productId, productIds))
          .for("update");

        if (stockRows.length > 0) {
          const usedRows = await tx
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
            .groupBy(goodsPreorderItems.productId, goodsPreorderItems.color, goodsPreorderItems.size);
          const usedMap = new Map(
            usedRows.map((row) => [`${row.productId}::${row.color ?? ""}::${row.size ?? ""}`, row.used])
          );

          for (const row of itemRows) {
            const stock = stockRows.find(
              (s) =>
                s.productId === row.productId &&
                s.color === (row.color ?? "") &&
                s.size === (row.size ?? "")
            );
            if (!stock) continue;
            const used = usedMap.get(`${row.productId}::${row.color ?? ""}::${row.size ?? ""}`) ?? 0;
            const remaining = Math.max(0, stock.quantityLimit - used);
            if (row.quantity > remaining) {
              const variant = [row.color, row.size].filter(Boolean).join(" / ");
              const label = `${row.productName}${variant ? `（${variant}）` : ""}`;
              throw new StockShortageError(
                remaining === 0
                  ? `${label} は売り切れました`
                  : `${label} の在庫は残り${remaining}点です`
              );
            }
          }
        }

        const [preorder] = await tx
          .insert(goodsPreorders)
          .values({
            receiptNumber,
            qrToken,
            name: data.name,
            email: data.email,
            phone: data.phone,
            donationAmount: data.donationAmount,
            agreedAt: new Date(),
          })
          .returning({ id: goodsPreorders.id });

        await tx
          .insert(goodsPreorderItems)
          .values(itemRows.map((row) => ({ ...row, preorderId: preorder.id })));
      });
      break;
    } catch (error) {
      if (error instanceof StockShortageError) {
        return { success: false, error: error.message };
      }
      if (isUniqueViolation(error) && attempt < 4) continue;
      console.error("Failed to create goods preorder:", error);
      return { success: false, error: "申込の登録に失敗しました。時間をおいて再度お試しください" };
    }
  }

  // メール送信の失敗で申込自体は失敗にしない（完了画面に QR コードを表示するため）
  try {
    const qrPng = await QRCode.toBuffer(qrToken, { width: 300, margin: 1 });
    await sendGoodsPreorderConfirmationEmail({
      name: data.name,
      email: data.email,
      receiptNumber,
      items: itemRows.map((row) => ({
        ...row,
        imageUrl: productMap.get(row.productId)?.images[0]?.imageUrl ?? null,
      })),
      total,
      donationAmount: data.donationAmount,
      qrPng,
      siteUrl: getBaseURL(),
    });
  } catch (error) {
    console.error("Failed to send goods preorder email:", error);
  }

  revalidateAdmin();
  return { success: true, qrToken };
}

/**
 * 受け渡し画面用: QR トークンまたは受付番号から申込を探す
 */
export async function lookupGoodsPreorder(
  query: string
): Promise<Result<{ preorder: GoodsPreorderWithItems }>> {
  await verifyGoodsStaff();

  const value = query.trim();
  if (!value) return { success: false, error: "受付番号を入力してください" };

  const preorder = await db.query.goodsPreorders.findFirst({
    where: or(
      eq(goodsPreorders.qrToken, value),
      eq(goodsPreorders.receiptNumber, value.toUpperCase())
    ),
    with: { items: true },
  });

  if (!preorder) return { success: false, error: "該当する申込が見つかりません" };
  return { success: true, preorder };
}

/**
 * 受け渡し済みにする。二重処理はしない
 */
export async function markGoodsPreorderDelivered(id: string): Promise<Result> {
  const { memberId } = await verifyGoodsStaff();

  const [updated] = await db
    .update(goodsPreorders)
    .set({ status: "delivered", deliveredAt: new Date(), deliveredBy: memberId })
    .where(and(eq(goodsPreorders.id, id), eq(goodsPreorders.status, "received")))
    .returning({ id: goodsPreorders.id });

  if (!updated) {
    const current = await db.query.goodsPreorders.findFirst({
      where: eq(goodsPreorders.id, id),
    });
    if (current?.status === "delivered") {
      return { success: false, error: "すでに受け渡し済みです" };
    }
    if (current?.status === "canceled") {
      return { success: false, error: "キャンセル済みの申込は受け渡しできません" };
    }
    return { success: false, error: "申込が見つかりません" };
  }

  revalidateAdmin(id);
  return { success: true };
}

/**
 * 状態の変更（admin のみ）: 受付 -> キャンセル、キャンセル -> 受付、受け渡し済み -> 受付
 */
export async function changeGoodsPreorderStatus(
  id: string,
  next: "canceled" | "received"
): Promise<Result> {
  await verifyAdmin();

  const current = await db.query.goodsPreorders.findFirst({
    where: eq(goodsPreorders.id, id),
  });
  if (!current) return { success: false, error: "申込が見つかりません" };

  const allowed =
    (next === "canceled" && current.status === "received") ||
    (next === "received" && current.status !== "received");
  if (!allowed) return { success: false, error: "この状態には変更できません" };

  await db
    .update(goodsPreorders)
    .set({ status: next, deliveredAt: null, deliveredBy: null })
    .where(eq(goodsPreorders.id, id));

  revalidateAdmin(id);
  return { success: true };
}

/**
 * 申込内容の変更（admin のみ）。受付中の申込のみ。単価は申込時点のまま変えない
 */
export async function updateGoodsPreorder(
  id: string,
  input: GoodsPreorderUpdateData
): Promise<Result> {
  await verifyAdmin();

  const parsed = goodsPreorderUpdateSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "入力内容を確認してください" };
  }
  const data = parsed.data;

  const preorder = await db.query.goodsPreorders.findFirst({
    where: eq(goodsPreorders.id, id),
    with: { items: true },
  });
  if (!preorder) return { success: false, error: "申込が見つかりません" };
  if (preorder.status !== "received") {
    return { success: false, error: "受付中の申込のみ変更できます" };
  }

  const products = await db.query.goodsProducts.findMany({
    where: inArray(goodsProducts.id, preorder.items.map((item) => item.productId)),
  });
  const productMap = new Map(products.map((product) => [product.id, product]));
  const itemMap = new Map(preorder.items.map((item) => [item.id, item]));

  for (const row of data.items) {
    const item = itemMap.get(row.id);
    if (!item) return { success: false, error: "明細が見つかりません" };
    const sizes = productMap.get(item.productId)?.sizes ?? [];
    if (sizes.length > 0 && (!row.size || !sizes.includes(row.size))) {
      return { success: false, error: `${item.productName} のサイズを選択してください` };
    }
    if (sizes.length === 0 && row.size) {
      return { success: false, error: `${item.productName} にはサイズがありません` };
    }
    const colors = productMap.get(item.productId)?.colors ?? [];
    if (colors.length > 0 && (!row.color || !colors.includes(row.color))) {
      return { success: false, error: `${item.productName} の色を選択してください` };
    }
    if (colors.length === 0 && row.color) {
      return { success: false, error: `${item.productName} には色の指定がありません` };
    }
  }

  const keepIds = data.items.map((row) => row.id);

  await db.transaction(async (tx) => {
    await tx
      .update(goodsPreorders)
      .set({
        name: data.name,
        email: data.email,
        phone: data.phone,
        donationAmount: data.donationAmount,
      })
      .where(eq(goodsPreorders.id, id));

    for (const row of data.items) {
      await tx
        .update(goodsPreorderItems)
        .set({ size: row.size, color: row.color, quantity: row.quantity })
        .where(eq(goodsPreorderItems.id, row.id));
    }

    const removeIds = preorder.items
      .map((item) => item.id)
      .filter((itemId) => !keepIds.includes(itemId));
    if (removeIds.length > 0) {
      await tx.delete(goodsPreorderItems).where(inArray(goodsPreorderItems.id, removeIds));
    }
  });

  revalidateAdmin(id);
  return { success: true };
}
