"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useGoodsCart } from "@/components/goods/goods-cart-provider";
import {
  isProductSoldOut,
  toDescriptionHtml,
  variantKey,
  type StockStatus,
} from "@/lib/goods-utils";
import { BlogContent } from "@/components/blog/blog-content";
import type { GoodsProductWithImages } from "@/types/goods";

type Props = {
  product: GoodsProductWithImages;
  isAccepting: boolean;
  stocks: StockStatus[];
};

export function GoodsProductDetail({ product, isAccepting, stocks }: Props) {
  const t = useTranslations("Goods");
  const { add, lines } = useGoodsCart();

  const [imageIndex, setImageIndex] = useState(0);
  const [color, setColor] = useState<string | null>(null);
  const [size, setSize] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [added, setAdded] = useState(false);

  const soldOut = isProductSoldOut(product.colors, product.sizes, stocks);
  const orderable = product.price !== null && isAccepting && !soldOut;

  // 選んだ組み合わせの残数。上限がなければ null（無制限）。カートに入っている分は引く
  const stockMap = new Map(stocks.map((stock) => [variantKey(stock.color, stock.size), stock]));
  const selectionReady =
    (product.colors.length === 0 || color !== null) && (product.sizes.length === 0 || size !== null);
  const stock = selectionReady ? stockMap.get(variantKey(color, size)) : undefined;
  const inCart = lines
    .filter((line) => line.productId === product.id && line.color === color && line.size === size)
    .reduce((sum, line) => sum + line.quantity, 0);
  const remaining = stock ? Math.max(0, stock.remaining - inCart) : null;
  const mainImage = product.images[imageIndex]?.imageUrl;

  const handleAdd = () => {
    if (product.colors.length > 0 && !color) {
      toast.error(t("colorRequired", { name: product.name }));
      return;
    }
    if (product.sizes.length > 0 && !size) {
      toast.error(t("sizeRequired", { name: product.name }));
      return;
    }
    if (remaining !== null && quantity > remaining) {
      toast.error(remaining === 0 ? t("soldOut") : t("stockOver", { count: remaining }));
      return;
    }
    add({ productId: product.id, color, size, quantity });
    toast.success(t("addedToCart"));
    setAdded(true);
  };

  return (
    <div className="grid gap-8 md:grid-cols-2">
      <div className="space-y-3">
        <div className="relative aspect-video overflow-hidden rounded-md bg-white">
          {mainImage ? (
            <Image
              src={mainImage}
              alt={product.name}
              fill
              sizes="(min-width: 768px) 50vw, 100vw"
              className="object-contain"
              priority
            />
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
              {t("preparing")}
            </div>
          )}
        </div>
        {product.images.length > 1 && (
          <ul className="flex flex-wrap gap-2">
            {product.images.map((image, index) => (
              <li key={image.id}>
                <button
                  type="button"
                  onClick={() => setImageIndex(index)}
                  aria-label={`${index + 1}`}
                  className={`relative block h-14 w-24 overflow-hidden rounded border bg-white ${
                    index === imageIndex ? "ring-2 ring-primary" : ""
                  }`}
                >
                  <Image src={image.imageUrl} alt="" fill sizes="96px" className="object-contain" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-6">
        <div className="space-y-2">
          <h2 className="text-2xl font-semibold">{product.name}</h2>
          <p className="text-lg">
            {product.price === null
              ? t("preparing")
              : t("price", { price: product.price.toLocaleString("ja-JP") })}
          </p>
        </div>


        {orderable ? (
          <div className="space-y-4">
            {product.colors.length > 0 && (
              <div className="space-y-2">
                <Label>{t("color")}</Label>
                <Select value={color ?? ""} onValueChange={setColor}>
                  <SelectTrigger className="w-48" aria-label={t("color")}>
                    <SelectValue placeholder={t("selectColor")} />
                  </SelectTrigger>
                  <SelectContent>
                    {product.colors.map((value) => (
                      <SelectItem key={value} value={value}>
                        {value}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {product.sizes.length > 0 && (
              <div className="space-y-2">
                <Label>{t("size")}</Label>
                <Select value={size ?? ""} onValueChange={setSize}>
                  <SelectTrigger className="w-48" aria-label={t("size")}>
                    <SelectValue placeholder={t("selectSize")} />
                  </SelectTrigger>
                  <SelectContent>
                    {product.sizes.map((value) => (
                      <SelectItem key={value} value={value}>
                        {value}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {remaining !== null && (
              <p className={`text-sm ${remaining === 0 ? "font-medium text-red-600" : "text-muted-foreground"}`}>
                {remaining === 0 ? t("soldOut") : t("remainingLabel", { count: remaining })}
              </p>
            )}
            <div className="space-y-2">
              <Label htmlFor="goods-detail-quantity">{t("quantity")}</Label>
              <Input
                id="goods-detail-quantity"
                type="number"
                inputMode="numeric"
                min={1}
                className="w-24"
                value={quantity}
                onChange={(event) =>
                  setQuantity(Math.max(1, Math.floor(Number(event.target.value) || 1)))
                }
              />
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <Button size="lg" onClick={handleAdd} disabled={remaining === 0}>
                {t("addToCart")}
              </Button>
              {added && (
                <Link href="/goods/cart" className="text-sm underline">
                  {t("viewCart")}
                </Link>
              )}
            </div>
          </div>
        ) : (
          <p className="font-medium text-red-600">
            {!isAccepting ? t("closed") : soldOut ? t("soldOut") : t("detailPreparing")}
          </p>
        )}

        <Link href="/goods" className="inline-block text-sm underline">
          {t("detailBack")}
        </Link>
      </div>

      {product.description && (
        <div className="prose max-w-none break-words md:col-span-2 [&_a]:underline [&_img]:h-auto [&_img]:max-w-full">
          <BlogContent html={toDescriptionHtml(product.description)} />
        </div>
      )}
    </div>
  );
}
