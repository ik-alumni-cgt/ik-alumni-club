"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TurnstileWidget } from "@/components/goods/turnstile-widget";
import { useGoodsCart, type CartLine } from "@/components/goods/goods-cart-provider";
import { createGoodsPreorder } from "@/actions/goods/preorder";
import { goodsPreorderSchema } from "@/zod/goods";
import { variantKey, type StockStatus } from "@/lib/goods-utils";

// カート表示に必要な、公開中の商品情報
export type CartProduct = {
  id: string;
  name: string;
  price: number | null;
  sizes: string[];
  colors: string[];
  imageUrl: string | null;
  stocks: StockStatus[];
};

// 端数を切り上げる単位（円）
const ROUND_UP_UNIT = 1000;

type Props = {
  products: CartProduct[];
};

export function GoodsCartView({ products }: Props) {
  const t = useTranslations("Goods");
  const router = useRouter();
  const { lines, hydrated, setQuantity, remove, clear } = useGoodsCart();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [donationInput, setDonationInput] = useState("");
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileKey, setTurnstileKey] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const productMap = new Map(products.map((product) => [product.id, product]));

  // 公開中で価格があり、選んだ色とサイズが今も有効な行だけを購入できる
  const isAvailable = (line: CartLine) => {
    const product = productMap.get(line.productId);
    if (!product || product.price === null) return false;
    const colorOk = product.colors.length > 0 ? !!line.color && product.colors.includes(line.color) : !line.color;
    const sizeOk = product.sizes.length > 0 ? !!line.size && product.sizes.includes(line.size) : !line.size;
    return colorOk && sizeOk;
  };

  // 在庫の上限がある組み合わせの残数。上限がなければ null
  const remainingOf = (line: CartLine): number | null => {
    const stock = productMap
      .get(line.productId)
      ?.stocks.find((s) => variantKey(s.color, s.size) === variantKey(line.color, line.size));
    return stock ? Math.max(0, stock.remaining) : null;
  };
  const isOverStock = (line: CartLine) => {
    const remaining = remainingOf(line);
    return remaining !== null && line.quantity > remaining;
  };

  const hasUnavailable = lines.some((line) => !isAvailable(line) || isOverStock(line));
  const total = lines.reduce((sum, line) => {
    const product = productMap.get(line.productId);
    return isAvailable(line) && !isOverStock(line) ? sum + (product?.price ?? 0) * line.quantity : sum;
  }, 0);

  const donationAmount = Math.max(0, Math.floor(Number(donationInput) || 0));
  // 商品の合計を、次の区切りまで引き上げるために必要な額。ちょうどの場合は 0
  const roundUpAmount = (ROUND_UP_UNIT - (total % ROUND_UP_UNIT)) % ROUND_UP_UNIT;

  const resetTurnstile = () => {
    setTurnstileToken(null);
    setTurnstileKey((key) => key + 1);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();

    if (hasUnavailable) {
      toast.error(t("unavailableBlock"));
      return;
    }
    if (!turnstileToken) {
      toast.error(t("turnstileRequired"));
      return;
    }

    const parsed = goodsPreorderSchema.safeParse({
      name,
      email,
      phone,
      agreed,
      items: lines.map((line) => ({
        productId: line.productId,
        size: line.size,
        color: line.color,
        quantity: line.quantity,
      })),
      donationAmount,
      turnstileToken,
    });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? t("errorGeneric"));
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await createGoodsPreorder(parsed.data);
      if (result.success) {
        clear();
        router.push(`/goods/preorder/complete?t=${encodeURIComponent(result.qrToken)}`);
        return;
      }
      toast.error(result.error);
      resetTurnstile();
    } catch (error) {
      console.error(error);
      toast.error(t("errorGeneric"));
      resetTurnstile();
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!hydrated) return null;

  if (lines.length === 0) {
    return (
      <div className="space-y-4">
        <p className="text-muted-foreground">{t("cartEmpty")}</p>
        <Link href="/goods" className="inline-block text-sm underline">
          {t("continueShopping")}
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-10">
      <section className="space-y-4">
        <ul className="divide-y rounded-md border">
          {lines.map((line) => {
            const product = productMap.get(line.productId);
            const available = isAvailable(line);
            const variant = [line.color, line.size].filter(Boolean).join(" / ");
            return (
              <li key={line.key} className="flex flex-wrap items-center gap-4 p-4">
                <div className="relative h-14 w-24 shrink-0 overflow-hidden rounded bg-white">
                  {product?.imageUrl && (
                    <Image
                      src={product.imageUrl}
                      alt=""
                      fill
                      sizes="96px"
                      className="object-contain"
                    />
                  )}
                </div>
                <div className="min-w-40 flex-1">
                  <p className="font-medium">{product?.name ?? "-"}</p>
                  {variant && <p className="text-sm text-muted-foreground">{variant}</p>}
                  {available ? (
                    <p className="text-sm text-muted-foreground">
                      {t("price", { price: product!.price!.toLocaleString("ja-JP") })}
                    </p>
                  ) : (
                    <p className="text-sm text-red-600">{t("unavailable")}</p>
                  )}
                  {available && isOverStock(line) && (
                    <p className="text-sm text-red-600">
                      {remainingOf(line) === 0
                        ? t("soldOut")
                        : t("stockOver", { count: remainingOf(line)! })}
                    </p>
                  )}
                </div>
                {available && (
                  <>
                    <Input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      className="w-20"
                      aria-label={t("quantity")}
                      value={line.quantity}
                      onChange={(event) =>
                        setQuantity(
                          line.key,
                          Math.max(1, Math.floor(Number(event.target.value) || 1))
                        )
                      }
                    />
                    <p className="w-28 text-right text-sm">
                      {t("cartSubtotal")}:{" "}
                      {t("price", {
                        price: (product!.price! * line.quantity).toLocaleString("ja-JP"),
                      })}
                    </p>
                  </>
                )}
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  aria-label={t("remove")}
                  onClick={() => remove(line.key)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </li>
            );
          })}
        </ul>
        <p className="text-right">
          {t("itemsTotal")}: {t("price", { price: total.toLocaleString("ja-JP") })}
        </p>

        <div className="space-y-3 rounded-md border p-4">
          <h2 className="font-semibold">Donation</h2>
          <p className="text-sm leading-relaxed">{t("donationLead")}</p>
          <div className="flex flex-wrap items-center gap-3">
            <Input
              type="number"
              inputMode="numeric"
              min={0}
              className="w-32"
              placeholder="0"
              aria-label={t("donationAmount")}
              value={donationInput}
              onChange={(event) => setDonationInput(event.target.value)}
            />
            <span className="text-sm">{t("yenUnit")}</span>
            <Button
              type="button"
              variant="outline"
              disabled={roundUpAmount === 0}
              onClick={() => setDonationInput(String(roundUpAmount))}
            >
              {t("roundUp", { price: (total + roundUpAmount).toLocaleString("ja-JP") })}
            </Button>
          </div>
        </div>

        <p className="text-right text-lg font-semibold">
          {t("total")}: {t("price", { price: (total + donationAmount).toLocaleString("ja-JP") })}
        </p>
        <Link href="/goods" className="inline-block text-sm underline">
          {t("continueShopping")}
        </Link>
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold">{t("applicant")}</h2>
        <div className="space-y-2">
          <Label htmlFor="goods-name">{t("name")}</Label>
          <Input
            id="goods-name"
            autoComplete="name"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="goods-email">{t("email")}</Label>
          <Input
            id="goods-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="goods-phone">{t("phone")}</Label>
          <Input
            id="goods-phone"
            type="tel"
            autoComplete="tel"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
          />
        </div>
        <div className="flex items-start gap-2">
          <Checkbox
            id="goods-agree"
            checked={agreed}
            onCheckedChange={(checked) => setAgreed(checked === true)}
          />
          <Label htmlFor="goods-agree" className="leading-relaxed">
            {t("agree")}
          </Label>
        </div>
      </section>

      <ul className="list-disc space-y-2 rounded-md bg-muted p-4 pl-8 text-sm leading-relaxed">
        <li>{t("noticePayment")}</li>
        <li>{t("noticeAbsence")}</li>
        <li>
          {t("noticeContact")}{" "}
          {/* 入力内容が消えないように、別タブで開く */}
          <a href="/contact" target="_blank" rel="noopener noreferrer" className="underline">
            {t("toContact")}
          </a>
        </li>
      </ul>

      <TurnstileWidget key={turnstileKey} onToken={setTurnstileToken} />

      <Button
        type="submit"
        size="lg"
        disabled={isSubmitting || hasUnavailable}
        className="w-full sm:w-auto"
      >
        {isSubmitting ? t("submitting") : t("submit")}
      </Button>
    </form>
  );
}
