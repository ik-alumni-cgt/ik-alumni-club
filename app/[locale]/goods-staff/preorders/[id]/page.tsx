import { notFound } from "next/navigation";
import { db } from "@/db";
import { goodsProducts } from "@/db/schemas/goods";
import { inArray } from "drizzle-orm";
import { DeliverButton } from "@/components/goods-staff/deliver-button";
import { PreorderAdminPanel } from "@/components/goods-staff/preorder-admin-panel";
import { isAdmin } from "@/data/member";
import { getGoodsPreorderById } from "@/data/goods";
import { formatJstDateTime, formatYen, preorderStatusLabel } from "@/lib/goods-utils";
import { verifyGoodsStaff } from "@/lib/session";

export default async function GoodsPreorderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await verifyGoodsStaff();
  const { id } = await params;
  const preorder = await getGoodsPreorderById(id);
  if (!preorder) notFound();

  const admin = await isAdmin();
  const total = preorder.items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);

  let sizesByProduct: Record<string, string[]> = {};
  let colorsByProduct: Record<string, string[]> = {};
  if (admin) {
    const products = await db.query.goodsProducts.findMany({
      where: inArray(goodsProducts.id, preorder.items.map((item) => item.productId)),
    });
    sizesByProduct = Object.fromEntries(products.map((product) => [product.id, product.sizes]));
    colorsByProduct = Object.fromEntries(products.map((product) => [product.id, product.colors]));
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-baseline gap-4">
        <h2 className="font-mono text-2xl font-bold tracking-widest">{preorder.receiptNumber}</h2>
        <span className="text-sm">{preorderStatusLabel[preorder.status]}</span>
      </div>

      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground">氏名</dt>
          <dd>{preorder.name}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">メールアドレス</dt>
          <dd>{preorder.email}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">電話番号</dt>
          <dd>{preorder.phone}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">申込日時 / 同意日時</dt>
          <dd>
            {formatJstDateTime(preorder.createdAt)} / {formatJstDateTime(preorder.agreedAt)}
          </dd>
        </div>
        {preorder.deliveredAt && (
          <div>
            <dt className="text-muted-foreground">受け渡し日時</dt>
            <dd>{formatJstDateTime(preorder.deliveredAt)}</dd>
          </div>
        )}
      </dl>

      <ul className="divide-y rounded-md border text-sm">
        {preorder.items.map((item) => (
          <li key={item.id} className="flex justify-between p-3">
            <span>
              {item.productName}
              {[item.color, item.size].filter(Boolean).length > 0 ? `（${[item.color, item.size].filter(Boolean).join(" / ")}）` : ""} x {item.quantity}
            </span>
            <span>{formatYen(item.unitPrice * item.quantity)}</span>
          </li>
        ))}
        {preorder.donationAmount > 0 && (
          <li className="flex justify-between p-3">
            <span>Donation（寄付）</span>
            <span>{formatYen(preorder.donationAmount)}</span>
          </li>
        )}
        <li className="flex justify-between p-3 font-semibold">
          <span>合計（当日お支払い）</span>
          <span>{formatYen(total + preorder.donationAmount)}</span>
        </li>
      </ul>

      {preorder.status === "received" && <DeliverButton id={preorder.id} />}

      {admin && (
        <PreorderAdminPanel
          preorder={preorder}
          sizesByProduct={sizesByProduct}
          colorsByProduct={colorsByProduct}
        />
      )}
    </div>
  );
}
