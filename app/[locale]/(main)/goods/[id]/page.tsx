import { notFound } from "next/navigation";
import { setLocale } from "@/app/web/i18n/set-locale";
import { GoodsProductDetail } from "@/components/goods/goods-product-detail";
import { getGoodsProductById, getIsAcceptingPreorders, getStockStatusByProduct } from "@/data/goods";
import { getTranslations } from "next-intl/server";

export const dynamic = "force-dynamic";

export default async function GoodsDetailPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { id } = await params;
  await setLocale(params);
  const t = await getTranslations("Goods");

  const [product, isAccepting, stockMap] = await Promise.all([
    getGoodsProductById(id),
    getIsAcceptingPreorders(),
    getStockStatusByProduct([id]),
  ]);
  // 非公開の商品は、URL を知っていても見せない
  if (!product || !product.isPublished) notFound();

  return (
    <div className="container mx-auto max-w-5xl px-4 pt-10 pb-32">
      <h1 className="main-text mb-10">{t("title")}</h1>
      <GoodsProductDetail
        product={product}
        isAccepting={isAccepting}
        stocks={stockMap[id] ?? []}
      />
    </div>
  );
}
