// グッズ事前購入の共通ユーティリティ（クライアント / サーバー両方で使う）

const JST = "Asia/Tokyo";

export const formatYen = (price: number) => `${price.toLocaleString("ja-JP")}円`;

export const formatJstDateTime = (date: Date | string) =>
  new Intl.DateTimeFormat("ja-JP", {
    timeZone: JST,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(date));

/**
 * Date を JST の datetime-local 入力値（YYYY-MM-DDTHH:mm）に変換する
 */
export const toJstInputValue = (date: Date | null): string => {
  if (!date) return "";
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: JST,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
  return parts.replace(" ", "T");
};

/**
 * datetime-local の値（JST として入力された YYYY-MM-DDTHH:mm）を ISO 文字列にする
 */
export const fromJstInputValue = (value: string): string | null => {
  if (!value) return null;
  return `${value}:00+09:00`;
};

export const isAcceptingPreorders = (deadlineAt: Date | null): boolean =>
  !deadlineAt || deadlineAt.getTime() > Date.now();

export const preorderStatusLabel = {
  received: "受付",
  delivered: "受け渡し済み",
  canceled: "キャンセル",
} as const;

// 在庫の組み合わせキー。カラーとサイズがなければ空文字
export const variantKey = (color: string | null, size: string | null) =>
  `${color ?? ""}::${size ?? ""}`;

/**
 * 商品のカラーとサイズから、選べる組み合わせを全て作る。
 * どちらもない商品は、「なし / なし」の 1 件
 */
export const variantCombinations = (
  colors: string[],
  sizes: string[]
): { color: string | null; size: string | null }[] => {
  const colorList: (string | null)[] = colors.length > 0 ? colors : [null];
  const sizeList: (string | null)[] = sizes.length > 0 ? sizes : [null];
  return colorList.flatMap((color) => sizeList.map((size) => ({ color, size })));
};

// 組み合わせごとの在庫状況。limit が null の組み合わせは無制限
export type StockStatus = {
  color: string | null;
  size: string | null;
  limit: number;
  used: number;
  remaining: number;
};

/**
 * 全ての組み合わせに上限があり、残りがすべて 0 以下なら売り切れ
 */
export const isProductSoldOut = (
  colors: string[],
  sizes: string[],
  stocks: StockStatus[]
): boolean => {
  const combos = variantCombinations(colors, sizes);
  const byKey = new Map(stocks.map((stock) => [variantKey(stock.color, stock.size), stock]));
  return combos.every((combo) => {
    const stock = byKey.get(variantKey(combo.color, combo.size));
    return !!stock && stock.remaining <= 0;
  });
};

const HTML_TAG = /<\/?(p|h[1-6]|ul|ol|li|a|img|br|strong|em|blockquote|hr|s|u|code)\b[^>]*>/i;

/**
 * 商品の本文を HTML にする。以前のプレーンテキストの本文は、段落に変換する
 */
export const toDescriptionHtml = (value: string | null | undefined): string => {
  if (!value) return "";
  if (HTML_TAG.test(value)) return value;
  const escaped = value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return escaped
    .split(/\n{2,}/)
    .map((block) => `<p>${block.replace(/\n/g, "<br>")}</p>`)
    .join("");
};

/**
 * エディタの出力が空（文字も画像もない）なら null にする
 */
export const normalizeDescriptionHtml = (html: string): string | null => {
  const hasImage = /<img\b/i.test(html);
  const text = html.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim();
  return hasImage || text ? html : null;
};
