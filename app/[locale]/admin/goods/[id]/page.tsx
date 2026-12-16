import { verifyAdminPage } from "@/lib/session";
import { notFound } from "next/navigation";
import { GoodsProductForm } from "@/components/admin/goods/goods-product-form";
import { getGoodsCategories, getGoodsProductById, getStockStatusByProduct } from "@/data/goods";

export const dynamic = "force-dynamic";

export default async function AdminGoodsEditPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await verifyAdminPage();

  const { id } = await params;
  const [product, categories, stockMap] = await Promise.all([
    getGoodsProductById(id),
    getGoodsCategories(),
    getStockStatusByProduct([id]),
  ]);
  if (!product) notFound();

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">商品を編集</h1>
      <GoodsProductForm
        categories={categories}
        product={product}
        stockStatus={stockMap[id] ?? []}
      />
    </div>
  );
}
