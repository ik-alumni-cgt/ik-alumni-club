import { setLocale } from "@/app/web/i18n/set-locale";
import { GoodsList } from "@/components/goods/goods-list";
import { getGoodsSettings, getPublishedGoodsByCategory, getStockStatusByProduct } from "@/data/goods";
import { isAcceptingPreorders } from "@/lib/goods-utils";
import { getTranslations } from "next-intl/server";

export const dynamic = "force-dynamic";

export default async function GoodsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  await setLocale(params);
  const t = await getTranslations("Goods");
  const [categories, settings] = await Promise.all([
    getPublishedGoodsByCategory(),
    getGoodsSettings(),
  ]);
  const deadlineAt = settings?.deadlineAt ?? null;
  const stockByProduct = await getStockStatusByProduct(
    categories.flatMap((category) => category.products.map((product) => product.id))
  );

  return (
    <div className="container mx-auto px-4 pt-10 pb-32">
      <h1 className="main-text mb-10">{t("title")}</h1>
      <GoodsList
        categories={categories}
        isAccepting={isAcceptingPreorders(deadlineAt)}
        deadlineAt={deadlineAt}
        stockByProduct={stockByProduct}
      />
    </div>
  );
}
