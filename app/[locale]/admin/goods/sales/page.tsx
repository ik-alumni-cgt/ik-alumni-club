import { verifyAdminPage } from "@/lib/session";
import { getGoodsDonationTotal, getGoodsSales } from "@/data/goods";
import { formatYen } from "@/lib/goods-utils";

export const dynamic = "force-dynamic";

export default async function AdminGoodsSalesPage() {
  await verifyAdminPage();

  const [sales, donationTotal] = await Promise.all([getGoodsSales(), getGoodsDonationTotal()]);
  const totalAmount = sales.reduce((sum, row) => sum + row.amount, 0);
  const totalQuantity = sales.reduce((sum, row) => sum + row.quantity, 0);

  const byCategory = new Map<string, number>();
  for (const row of sales) {
    byCategory.set(row.categoryName, (byCategory.get(row.categoryName) ?? 0) + row.amount);
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-lg font-semibold">売上集計</h1>
        <p className="text-sm text-muted-foreground">
          受け渡し済みの申込のみを集計します。金額は申込時点の価格です。
        </p>
      </div>

      <p className="text-2xl font-semibold">
        {formatYen(totalAmount)}
        <span className="ml-2 text-sm font-normal text-muted-foreground">{totalQuantity} 点</span>
      </p>

      <p className="text-sm">
        寄付（Donation、グッズの売上とは別）: {formatYen(donationTotal)} / 受け取り合計:{" "}
        {formatYen(totalAmount + donationTotal)}
      </p>

      <section className="space-y-2">
        <h2 className="font-semibold">カテゴリ別</h2>
        <ul className="divide-y rounded-md border">
          {[...byCategory].map(([category, amount]) => (
            <li key={category} className="flex justify-between p-3 text-sm">
              <span>{category}</span>
              <span>{formatYen(amount)}</span>
            </li>
          ))}
          {byCategory.size === 0 && (
            <li className="p-3 text-sm text-muted-foreground">受け渡し済みの申込がありません</li>
          )}
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">商品別</h2>
        <ul className="divide-y rounded-md border">
          {sales.map((row) => (
            <li key={row.productId} className="flex justify-between gap-4 p-3 text-sm">
              <span>
                {row.productName}
                <span className="ml-2 text-muted-foreground">{row.categoryName}</span>
              </span>
              <span>
                {row.quantity} 点 / {formatYen(row.amount)}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
