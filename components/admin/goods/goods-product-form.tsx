"use client";

import Image from "next/image";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { TiptapEditor } from "@/components/editor/tiptap-editor";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  createGoodsProduct,
  generateGoodsImagePresignedUrls,
  updateGoodsProduct,
} from "@/actions/goods/product";
import { goodsProductSchema } from "@/zod/goods";
import {
  normalizeDescriptionHtml,
  toDescriptionHtml,
  variantCombinations,
  variantKey,
  type StockStatus,
} from "@/lib/goods-utils";
import type { GoodsCategory, GoodsProductWithImages } from "@/types/goods";

type Props = {
  categories: GoodsCategory[];
  product?: GoodsProductWithImages;
  // 設定済みの在庫（上限と申込済みの数）
  stockStatus?: StockStatus[];
};

const parseSizes = (value: string) =>
  value
    .split(/[,、\s]+/)
    .map((size) => size.trim())
    .filter((size) => size.length > 0);

export function GoodsProductForm({ categories, product, stockStatus = [] }: Props) {
  const router = useRouter();
  const [categoryId, setCategoryId] = useState(product?.categoryId ?? categories[0]?.id ?? "");
  const [name, setName] = useState(product?.name ?? "");
  const [description, setDescription] = useState(() => toDescriptionHtml(product?.description));
  const [price, setPrice] = useState(product?.price?.toString() ?? "");
  const [sizesText, setSizesText] = useState(product?.sizes.join(", ") ?? "");
  const [colorsText, setColorsText] = useState(product?.colors.join(", ") ?? "");
  // 在庫の上限。キーは「カラー::サイズ」。空欄は無制限
  const [limitInputs, setLimitInputs] = useState<Record<string, string>>(
    Object.fromEntries(stockStatus.map((stock) => [variantKey(stock.color, stock.size), String(stock.limit)]))
  );
  const usedByKey = new Map(stockStatus.map((stock) => [variantKey(stock.color, stock.size), stock.used]));
  const combos = variantCombinations(parseSizes(colorsText), parseSizes(sizesText));
  const [isPublished, setIsPublished] = useState(product?.isPublished ?? false);
  const [imageUrls, setImageUrls] = useState<string[]>(
    product?.images.map((image) => image.imageUrl) ?? []
  );
  const [isUploading, setIsUploading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setIsUploading(true);
    try {
      const list = Array.from(files);
      const presigned = await generateGoodsImagePresignedUrls(
        list.map((file) => ({ contentType: file.type }))
      );
      await Promise.all(
        presigned.map(async (result, index) => {
          const response = await fetch(result.presignedUrl, {
            method: "PUT",
            body: list[index],
            headers: { "Content-Type": list[index].type },
          });
          if (!response.ok) {
            throw new Error(`画像のアップロードに失敗しました (${response.status})`);
          }
        })
      );
      setImageUrls((prev) => [...prev, ...presigned.map((result) => result.publicUrl)]);
    } catch (error) {
      console.error(error);
      toast.error("画像のアップロードに失敗しました");
    } finally {
      setIsUploading(false);
    }
  };

  const moveImage = (index: number, delta: number) =>
    setImageUrls((prev) => {
      const next = [...prev];
      const target = index + delta;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();

    const parsed = goodsProductSchema.safeParse({
      categoryId,
      name,
      description: normalizeDescriptionHtml(description),
      price: price.trim() === "" ? null : Number(price),
      sizes: parseSizes(sizesText),
      colors: parseSizes(colorsText),
      stocks: combos.flatMap((combo) => {
        const value = (limitInputs[variantKey(combo.color, combo.size)] ?? "").trim();
        return value === "" ? [] : [{ color: combo.color, size: combo.size, limit: Number(value) }];
      }),
      isPublished,
      imageUrls,
    });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "入力内容を確認してください");
      return;
    }

    setIsSubmitting(true);
    try {
      if (product) {
        await updateGoodsProduct(product.id, parsed.data);
        toast.success("保存しました");
        router.refresh();
      } else {
        await createGoodsProduct(parsed.data);
        toast.success("商品を登録しました");
        router.push("/admin/goods");
      }
    } catch (error) {
      console.error(error);
      toast.error("保存に失敗しました");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="max-w-2xl space-y-6">
      <div className="space-y-2">
        <Label>カテゴリ</Label>
        <Select value={categoryId} onValueChange={setCategoryId}>
          <SelectTrigger className="w-60">
            <SelectValue placeholder="カテゴリを選択" />
          </SelectTrigger>
          <SelectContent>
            {categories.map((category) => (
              <SelectItem key={category.id} value={category.id}>
                {category.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-2">
        <Label htmlFor="goods-product-name">商品名</Label>
        <Input
          id="goods-product-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="goods-product-price">価格（税込・円）</Label>
        <Input
          id="goods-product-price"
          type="number"
          inputMode="numeric"
          min={0}
          className="w-40"
          value={price}
          onChange={(event) => setPrice(event.target.value)}
          placeholder="未定の場合は空欄"
        />
        <p className="text-xs text-muted-foreground">
          空欄の間は、公開ページで「準備中」と表示され、申込の対象になりません。
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="goods-product-sizes">サイズ候補</Label>
        <Input
          id="goods-product-sizes"
          value={sizesText}
          onChange={(event) => setSizesText(event.target.value)}
          placeholder="例: S, M, L, XL（サイズなしの商品は空欄）"
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="goods-product-colors">カラー候補</Label>
        <Input
          id="goods-product-colors"
          value={colorsText}
          onChange={(event) => setColorsText(event.target.value)}
          placeholder="例: ブラック, ホワイト, ネイビー（カラーなしの商品は空欄）"
        />
        <p className="text-xs text-muted-foreground">
          カンマ、読点、スペースで区切ります。カラーの画像は商品共通です。
        </p>
      </div>

      <div className="space-y-2">
        <Label>在庫（申込の上限数）</Label>
        <p className="text-xs text-muted-foreground">
          カラーとサイズの組み合わせごとに設定します。空欄は無制限です。キャンセルを除く申込が上限に達すると、売り切れになります。
        </p>
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="bg-muted text-left">
              <tr>
                <th className="p-2">カラー</th>
                <th className="p-2">サイズ</th>
                <th className="p-2">上限数</th>
                <th className="p-2 text-right">申込済み</th>
              </tr>
            </thead>
            <tbody>
              {combos.map((combo) => {
                const key = variantKey(combo.color, combo.size);
                return (
                  <tr key={key} className="border-t">
                    <td className="p-2">{combo.color ?? "-"}</td>
                    <td className="p-2">{combo.size ?? "-"}</td>
                    <td className="p-2">
                      <Input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        className="w-24"
                        placeholder="無制限"
                        aria-label={`${combo.color ?? ""} ${combo.size ?? ""} の上限数`}
                        value={limitInputs[key] ?? ""}
                        onChange={(event) =>
                          setLimitInputs((prev) => ({ ...prev, [key]: event.target.value }))
                        }
                      />
                    </td>
                    <td className="p-2 text-right">{usedByKey.get(key) ?? "-"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="space-y-2">
        <Label>本文（商品詳細に表示します。写真とリンクを挿入できます）</Label>
        <TiptapEditor value={description} onChange={setDescription} placeholder="商品の説明を入力..." />
        <p className="text-xs text-muted-foreground">
          写真は、横幅 2000 ピクセル程度に縮小してから挿入してください。大きすぎる写真は、スマホで表示が崩れます。
        </p>
      </div>

      <div className="space-y-3">
        <Label>画像（先頭の 1 枚が一覧のサムネイルになります）</Label>
        <Input
          type="file"
          accept="image/*"
          multiple
          disabled={isUploading}
          onChange={(event) => {
            void handleFiles(event.target.files);
            event.target.value = "";
          }}
        />
        {isUploading && <p className="text-sm text-muted-foreground">アップロード中...</p>}
        <ul className="space-y-2">
          {imageUrls.map((url, index) => (
            <li key={url} className="flex items-center gap-3 rounded-md border p-2">
              <div className="relative h-16 w-28 shrink-0 overflow-hidden rounded bg-white">
                <Image src={url} alt="" fill sizes="112px" className="object-contain" />
              </div>
              <span className="text-sm text-muted-foreground">{index + 1} 枚目</span>
              <div className="ml-auto flex gap-1">
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  aria-label="前へ"
                  disabled={index === 0}
                  onClick={() => moveImage(index, -1)}
                >
                  <ArrowUp className="h-4 w-4" />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  aria-label="後ろへ"
                  disabled={index === imageUrls.length - 1}
                  onClick={() => moveImage(index, 1)}
                >
                  <ArrowDown className="h-4 w-4" />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  aria-label="画像を外す"
                  onClick={() => setImageUrls((prev) => prev.filter((_, i) => i !== index))}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <label className="flex items-center gap-3 text-sm">
        <Switch checked={isPublished} onCheckedChange={setIsPublished} />
        公開する（公開すると、公開ページに表示されます）
      </label>

      <Button type="submit" disabled={isSubmitting || isUploading}>
        {isSubmitting ? "保存中..." : "保存"}
      </Button>
    </form>
  );
}
