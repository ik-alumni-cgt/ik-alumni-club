import { verifyAdminPage } from "@/lib/session";
import Link from "next/link";
import { GoodsProductForm } from "@/components/admin/goods/goods-product-form";
import { getGoodsCategories } from "@/data/goods";

export const dynamic = "force-dynamic";

export default async function AdminGoodsNewPage() {
  await verifyAdminPage();

  const categories = await getGoodsCategories();

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">商品を登録</h1>
      {categories.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          先に<Link href="/admin/goods/categories" className="underline">カテゴリ</Link>を作成してください。
        </p>
      ) : (
        <GoodsProductForm categories={categories} />
      )}
    </div>
  );
}
