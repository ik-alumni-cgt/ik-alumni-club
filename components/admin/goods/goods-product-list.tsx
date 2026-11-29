"use client";

import Image from "next/image";
import Link from "next/link";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  deleteGoodsProduct,
  moveGoodsProduct,
  toggleGoodsProductPublished,
} from "@/actions/goods/product";
import { formatYen } from "@/lib/goods-utils";
import type { GoodsCategoryWithProducts } from "@/types/goods";

export function GoodsProductList({ categories }: { categories: GoodsCategoryWithProducts[] }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const run = (task: () => Promise<void>) =>
    startTransition(async () => {
      try {
        await task();
        router.refresh();
      } catch (error) {
        console.error(error);
        toast.error("操作に失敗しました");
      }
    });

  if (categories.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        カテゴリがありません。先にカテゴリを作成してください。
      </p>
    );
  }

  return (
    <div className="space-y-8">
      {categories.map((category) => (
        <section key={category.id} className="space-y-2">
          <h2 className="font-semibold">{category.name}</h2>
          {category.products.length === 0 ? (
            <p className="text-sm text-muted-foreground">商品がありません</p>
          ) : (
            <ul className="divide-y rounded-md border">
              {category.products.map((product, index) => (
                <li key={product.id} className="flex flex-wrap items-center gap-3 p-3">
                  <div className="relative h-12 w-20 shrink-0 overflow-hidden rounded bg-white">
                    {product.images[0] && (
                      <Image
                        src={product.images[0].imageUrl}
                        alt={product.name}
                        fill
                        sizes="80px"
                        className="object-contain"
                      />
                    )}
                  </div>
                  <div className="min-w-40 flex-1">
                    <p className="font-medium">{product.name}</p>
                    <p className="text-sm text-muted-foreground">
                      {product.price === null ? "価格未設定" : formatYen(product.price)}
                      {product.colors.length > 0 ? ` / ${product.colors.join(", ")}` : ""}
                      {product.sizes.length > 0 ? ` / ${product.sizes.join(", ")}` : ""}
                    </p>
                  </div>
                  <label className="flex items-center gap-2 text-sm">
                    <Switch
                      checked={product.isPublished}
                      disabled={isPending}
                      onCheckedChange={(checked) =>
                        run(() => toggleGoodsProductPublished(product.id, checked))
                      }
                    />
                    {product.isPublished ? "公開" : "非公開"}
                  </label>
                  <div className="flex gap-1">
                    <Button
                      size="icon"
                      variant="outline"
                      aria-label="上へ"
                      disabled={isPending || index === 0}
                      onClick={() => run(() => moveGoodsProduct(product.id, "up"))}
                    >
                      <ArrowUp className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="outline"
                      aria-label="下へ"
                      disabled={isPending || index === category.products.length - 1}
                      onClick={() => run(() => moveGoodsProduct(product.id, "down"))}
                    >
                      <ArrowDown className="h-4 w-4" />
                    </Button>
                    <Button asChild size="icon" variant="outline" aria-label="編集">
                      <Link href={`/admin/goods/${product.id}`}>
                        <Pencil className="h-4 w-4" />
                      </Link>
                    </Button>
                    <Button
                      size="icon"
                      variant="outline"
                      aria-label="削除"
                      disabled={isPending}
                      onClick={() => {
                        if (!window.confirm(`「${product.name}」を削除しますか？`)) return;
                        run(async () => {
                          const result = await deleteGoodsProduct(product.id);
                          if (result.success) toast.success("削除しました");
                          else toast.error(result.error);
                        });
                      }}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}
