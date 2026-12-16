import { verifyAdminPage } from "@/lib/session";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { GoodsProductList } from "@/components/admin/goods/goods-product-list";
import { getAllGoodsByCategory } from "@/data/goods";

export const dynamic = "force-dynamic";

export default async function AdminGoodsPage() {
  await verifyAdminPage();

  const categories = await getAllGoodsByCategory();

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="space-y-1">
          <h1 className="text-lg font-semibold">グッズ管理</h1>
          <p className="text-sm text-muted-foreground">
            商品の登録、公開の切り替え、表示順の変更を行います。
          </p>
        </div>
        <Button asChild>
          <Link href="/admin/goods/new">商品を登録</Link>
        </Button>
      </div>
      <GoodsProductList categories={categories} />
    </div>
  );
}
