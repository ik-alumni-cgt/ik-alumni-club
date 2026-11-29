import Image from "next/image";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import type { GoodsCategoryWithProducts } from "@/types/goods";
import { formatJstDateTime, isProductSoldOut, type StockStatus } from "@/lib/goods-utils";

type Props = {
  categories: GoodsCategoryWithProducts[];
  isAccepting: boolean;
  deadlineAt: Date | null;
  stockByProduct: Record<string, StockStatus[]>;
};

export async function GoodsList({ categories, isAccepting, deadlineAt, stockByProduct }: Props) {
  const t = await getTranslations("Goods");

  return (
    <div className="space-y-12">
      <div className="space-y-3">
        <p className="text-sm leading-relaxed">{t("intro")}</p>
        {deadlineAt && (
          <p className="text-sm text-muted-foreground">
            {t("deadline")}: {formatJstDateTime(deadlineAt)}
          </p>
        )}
        {!isAccepting && <p className="font-medium text-red-600">{t("closed")}</p>}
      </div>

      {categories.length === 0 && (
        <p className="text-muted-foreground">{t("noProducts")}</p>
      )}

      {categories.map((category) => (
        <section key={category.id} className="space-y-4">
          <h2 className="text-xl font-semibold">{category.name}</h2>
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3">
            {category.products.map((product) => {
              const thumbnail = product.images[0]?.imageUrl;
              return (
                <li key={product.id}>
                  <Link href={`/goods/${product.id}`} className="block space-y-2">
                  <div className="relative aspect-video overflow-hidden rounded-md bg-white">
                    {thumbnail ? (
                      <Image
                        src={thumbnail}
                        alt={product.name}
                        fill
                        sizes="(min-width: 768px) 33vw, (min-width: 640px) 50vw, 100vw"
                        className="object-contain"
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                        {t("preparing")}
                      </div>
                    )}
                  </div>
                  <p className="text-sm font-medium">
                    {product.name}
                    {isProductSoldOut(product.colors, product.sizes, stockByProduct[product.id] ?? []) && (
                      <span className="ml-2 rounded bg-red-600 px-2 py-0.5 text-xs text-white">
                        {t("soldOut")}
                      </span>
                    )}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {product.price === null
                      ? t("preparing")
                      : t("price", { price: product.price.toLocaleString("ja-JP") })}
                  </p>
                  {(product.colors.length > 0 || product.sizes.length > 0) && (
                    <p className="text-xs text-muted-foreground">
                      {product.colors.length > 0 && `${t("color")}: ${product.colors.join(" / ")}`}
                      {product.colors.length > 0 && product.sizes.length > 0 && " ・ "}
                      {product.sizes.length > 0 && `${t("size")}: ${product.sizes.join(" / ")}`}
                    </p>
                  )}
                  {product.description && (
                    <p className="whitespace-pre-wrap text-xs text-muted-foreground">
                      {product.description}
                    </p>
                  )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
