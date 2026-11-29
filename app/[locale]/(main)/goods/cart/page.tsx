import Link from "next/link";
import { setLocale } from "@/app/web/i18n/set-locale";
import { GoodsCartView } from "@/components/goods/goods-cart-view";
import { getGoodsSettings, getPublishedGoodsByCategory, getStockStatusByProduct } from "@/data/goods";
import { isAcceptingPreorders } from "@/lib/goods-utils";
import { getTranslations } from "next-intl/server";

export const dynamic = "force-dynamic";

export default async function GoodsCartPage({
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

  const accepting = isAcceptingPreorders(settings?.deadlineAt ?? null);
  const productIds = categories.flatMap((category) => category.products.map((product) => product.id));
  const stockMap = await getStockStatusByProduct(productIds);
  const products = categories.flatMap((category) =>
    category.products.map((product) => ({
      id: product.id,
      name: product.name,
      price: product.price,
      sizes: product.sizes,
      colors: product.colors,
      imageUrl: product.images[0]?.imageUrl ?? null,
      stocks: stockMap[product.id] ?? [],
    }))
  );

  return (
    <div className="container mx-auto max-w-3xl px-4 pt-10 pb-32">
      <h1 className="main-text mb-6">{t("cartTitle")}</h1>
      <p className="mb-10 text-sm leading-relaxed">{t("intro")}</p>
      {accepting ? (
        <GoodsCartView products={products} />
      ) : (
        <div className="space-y-4">
          <p className="font-medium text-red-600">{t("closed")}</p>
          <Link href="/goods" className="text-sm underline">
            {t("backToList")}
          </Link>
        </div>
      )}
    </div>
  );
}
