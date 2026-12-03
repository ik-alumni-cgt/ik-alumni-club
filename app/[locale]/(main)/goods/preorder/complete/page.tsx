import Link from "next/link";
import QRCode from "qrcode";
import { setLocale } from "@/app/web/i18n/set-locale";
import { getGoodsPreorderByToken } from "@/data/goods";
import { formatYen } from "@/lib/goods-utils";
import { getTranslations } from "next-intl/server";

export const dynamic = "force-dynamic";

export default async function GoodsPreorderCompletePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ t?: string }>;
}) {
  await setLocale(params);
  const t = await getTranslations("Goods");
  const { t: token } = await searchParams;
  const preorder = token ? await getGoodsPreorderByToken(token) : null;

  if (!preorder) {
    return (
      <div className="container mx-auto px-4 pt-10 pb-32">
        <p>{t("notFound")}</p>
        <Link href="/goods" className="mt-4 inline-block text-sm underline">
          {t("backToList")}
        </Link>
      </div>
    );
  }

  const qrDataUrl = await QRCode.toDataURL(preorder.qrToken, { width: 300, margin: 1 });
  const total = preorder.items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);

  return (
    <div className="container mx-auto max-w-2xl px-4 pt-10 pb-32">
      <h1 className="main-text mb-6">{t("completeTitle")}</h1>
      <p className="mb-2 font-medium">{t("payOnDay")}</p>
      <p className="mb-8 text-sm text-muted-foreground">{t("emailNote")}</p>

      <div className="mb-8 rounded-md border p-6 text-center">
        <p className="text-sm text-muted-foreground">{t("receiptNumber")}</p>
        <p className="mb-4 text-3xl font-bold tracking-widest">{preorder.receiptNumber}</p>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={qrDataUrl} alt="QR" width={200} height={200} className="mx-auto" />
        <p className="mt-4 text-sm">{t("qrNote")}</p>
      </div>

      <h2 className="mb-3 text-lg font-semibold">{t("items")}</h2>
      <ul className="mb-2 divide-y rounded-md border">
        {preorder.items.map((item) => (
          <li key={item.id} className="flex justify-between p-3 text-sm">
            <span>
              {item.productName}
              {[item.color, item.size].filter(Boolean).length > 0 ? `（${[item.color, item.size].filter(Boolean).join(" / ")}）` : ""} x {item.quantity}
            </span>
            <span>{formatYen(item.unitPrice * item.quantity)}</span>
          </li>
        ))}
      </ul>
      {preorder.donationAmount > 0 && (
        <p className="text-right text-sm">Donation: {formatYen(preorder.donationAmount)}</p>
      )}
      <p className="mb-8 text-right font-semibold">
        {t("total")}: {formatYen(total + preorder.donationAmount)}
      </p>

      <ul className="mb-4 list-disc space-y-2 pl-5 text-sm leading-relaxed">
        <li>{t("noticePayment")}</li>
        <li>{t("noticeAbsence")}</li>
        <li>{t("changeNote")}</li>
      </ul>
      <div className="flex gap-4 text-sm">
        <Link href="/contact" className="underline">
          {t("toContact")}
        </Link>
        <Link href="/goods" className="underline">
          {t("backToList")}
        </Link>
      </div>
    </div>
  );
}
