import { verifyAdminPage } from "@/lib/session";
import { GoodsCategoryManager } from "@/components/admin/goods/goods-category-manager";
import { getGoodsCategoriesWithProductCount } from "@/data/goods";

export const dynamic = "force-dynamic";

export default async function AdminGoodsCategoriesPage() {
  await verifyAdminPage();

  const categories = await getGoodsCategoriesWithProductCount();

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h1 className="text-lg font-semibold">グッズのカテゴリ</h1>
        <p className="text-sm text-muted-foreground">
          商品が紐付いているカテゴリは削除できません。
        </p>
      </div>
      <GoodsCategoryManager categories={categories} />
    </div>
  );
}
