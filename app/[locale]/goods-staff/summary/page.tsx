import { getGoodsSummary } from "@/data/goods";
import { verifyGoodsStaff } from "@/lib/session";

export default async function GoodsSummaryPage() {
  await verifyGoodsStaff();
  const rows = await getGoodsSummary();

  const required = rows.reduce((sum, row) => sum + row.requiredQuantity, 0);
  const delivered = rows.reduce((sum, row) => sum + row.deliveredQuantity, 0);

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h2 className="font-semibold">必要数集計</h2>
        <p className="text-sm text-muted-foreground">
          キャンセルを除く、商品とサイズ別の必要数です。合計 {required} 点（受け渡し済み {delivered} 点）。
        </p>
      </div>
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left">
            <tr>
              <th className="p-3">商品</th>
              <th className="p-3">カラー</th>
              <th className="p-3">サイズ</th>
              <th className="p-3 text-right">必要数</th>
              <th className="p-3 text-right">受け渡し済み</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={`${row.productId}-${row.color ?? ""}-${row.size ?? ""}`} className="border-t">
                <td className="p-3">{row.productName}</td>
                <td className="p-3">{row.color ?? "-"}</td>
                <td className="p-3">{row.size ?? "-"}</td>
                <td className="p-3 text-right">{row.requiredQuantity}</td>
                <td className="p-3 text-right">{row.deliveredQuantity}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={5} className="p-3 text-muted-foreground">
                  申込がありません
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
