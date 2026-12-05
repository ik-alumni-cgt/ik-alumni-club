import { z } from "zod";

export const goodsCategorySchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "カテゴリ名を入力してください")
    .max(50, "カテゴリ名は50文字以内で入力してください"),
});

export type GoodsCategoryData = z.infer<typeof goodsCategorySchema>;

export const goodsProductSchema = z.object({
  categoryId: z.string().min(1, "カテゴリを選択してください"),
  name: z
    .string()
    .trim()
    .min(1, "商品名を入力してください")
    .max(100, "商品名は100文字以内で入力してください"),
  // 本文（エディタの HTML。画像は URL で持つ）
  description: z
    .string()
    .trim()
    .max(50000, "本文が長すぎます")
    .nullable(),
  // 未定の間は null
  price: z
    .number("価格は数値で入力してください")
    .int("価格は整数で入力してください")
    .min(0, "価格は0以上で入力してください")
    .nullable(),
  // サイズなしの商品は空配列
  sizes: z.array(z.string().trim().min(1).max(20)).max(20),
  // 色なしの商品は空配列
  colors: z.array(z.string().trim().min(1).max(30)).max(20),
  // 上限（在庫）。組み合わせごと。行がない組み合わせは無制限
  stocks: z
    .array(
      z.object({
        color: z.string().nullable(),
        size: z.string().nullable(),
        limit: z
          .number("上限は数値で入力してください")
          .int("上限は整数で入力してください")
          .min(0, "上限は0以上で入力してください")
          .max(100000),
      })
    )
    .max(400),
  isPublished: z.boolean(),
  imageUrls: z.array(z.string().min(1)).max(20),
});

export type GoodsProductData = z.infer<typeof goodsProductSchema>;

export const goodsSettingsSchema = z.object({
  // JST の ISO 文字列（例: 2027-01-31T23:59:00+09:00）。締切なしは null
  deadlineAt: z.string().datetime({ offset: true }).nullable(),
});

export type GoodsSettingsData = z.infer<typeof goodsSettingsSchema>;

const preorderApplicantSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "氏名を入力してください")
    .max(100, "氏名は100文字以内で入力してください"),
  email: z
    .string()
    .trim()
    .min(1, "メールアドレスを入力してください")
    .max(254)
    .email("メールアドレスの形式が正しくありません"),
  phone: z
    .string()
    .trim()
    .min(1, "電話番号を入力してください")
    .regex(/^[0-9+\-() ]{8,20}$/, "電話番号の形式が正しくありません"),
});

const donationAmountSchema = z
  .number("寄付額は数値で入力してください")
  .int("寄付額は整数で入力してください")
  .min(0, "寄付額は0以上で入力してください")
  .max(1000000, "寄付額が大きすぎます");

const preorderItemSchema = z.object({
  productId: z.string().min(1),
  size: z.string().nullable(),
  color: z.string().nullable(),
  quantity: z
    .number("数量は数値で入力してください")
    .int("数量は整数で入力してください")
    .min(1, "数量は1以上で入力してください")
    .max(1000, "数量が大きすぎます"),
});

export const goodsPreorderSchema = preorderApplicantSchema.extend({
  agreed: z.literal(true, "当日受け取りへの同意が必要です"),
  items: z.array(preorderItemSchema).min(1, "商品を1つ以上選択してください").max(50),
  donationAmount: donationAmountSchema,
  turnstileToken: z.string().min(1, "確認が完了していません"),
});

export type GoodsPreorderData = z.infer<typeof goodsPreorderSchema>;

// 管理者による申込内容の変更
export const goodsPreorderUpdateSchema = preorderApplicantSchema.extend({
  donationAmount: donationAmountSchema,
  items: z
    .array(
      z.object({
        id: z.string().min(1),
        size: z.string().nullable(),
        color: z.string().nullable(),
        quantity: preorderItemSchema.shape.quantity,
      })
    )
    .min(1, "明細を1つ以上残してください"),
});

export type GoodsPreorderUpdateData = z.infer<typeof goodsPreorderUpdateSchema>;
