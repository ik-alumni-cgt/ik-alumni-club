import Link from "next/link";
import { getGoodsPreorders } from "@/data/goods";
import { formatJstDateTime, formatYen, preorderStatusLabel } from "@/lib/goods-utils";
import { verifyGoodsStaff } from "@/lib/session";
import { cn } from "@/lib/utils";

const statuses = ["received", "delivered", "canceled"] as const;

export default async function GoodsPreordersPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  await verifyGoodsStaff();
  const { status } = await searchParams;
  const current = statuses.find((value) => value === status);
  const preorders = await getGoodsPreorders(current);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-4 font-semibold">申込一覧（{preorders.length} 件）</h2>
        {[undefined, ...statuses].map((value) => (
          <Link
            key={value ?? "all"}
            href={value ? `/goods-staff/preorders?status=${value}` : "/goods-staff/preorders"}
            className={cn(
              "rounded-md px-3 py-1 text-sm",
              current === value ? "bg-primary text-primary-foreground" : "bg-muted"
            )}
          >
            {value ? preorderStatusLabel[value] : "すべて"}
          </Link>
        ))}
      </div>

      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left">
            <tr>
              <th className="p-3">受付番号</th>
              <th className="p-3">氏名</th>
              <th className="p-3">メール</th>
              <th className="p-3">電話番号</th>
              <th className="p-3 text-right">合計</th>
              <th className="p-3">状態</th>
              <th className="p-3">申込日時</th>
            </tr>
          </thead>
          <tbody>
            {preorders.map((preorder) => (
              <tr key={preorder.id} className="border-t">
                <td className="p-3 font-mono">
                  <Link href={`/goods-staff/preorders/${preorder.id}`} className="underline">
                    {preorder.receiptNumber}
                  </Link>
                </td>
                <td className="p-3">{preorder.name}</td>
                <td className="p-3">{preorder.email}</td>
                <td className="p-3">{preorder.phone}</td>
                <td className="p-3 text-right">
                  {formatYen(
                    preorder.items.reduce(
                      (sum, item) => sum + item.unitPrice * item.quantity,
                      preorder.donationAmount
                    )
                  )}
                </td>
                <td className="p-3">{preorderStatusLabel[preorder.status]}</td>
                <td className="p-3">{formatJstDateTime(preorder.createdAt)}</td>
              </tr>
            ))}
            {preorders.length === 0 && (
              <tr>
                <td colSpan={7} className="p-3 text-muted-foreground">
                  該当する申込がありません
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
