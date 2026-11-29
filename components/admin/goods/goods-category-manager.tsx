"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  createGoodsCategory,
  deleteGoodsCategory,
  moveGoodsCategory,
  updateGoodsCategory,
} from "@/actions/goods/category";

type Category = { id: string; name: string; productCount: number };

export function GoodsCategoryManager({ categories }: { categories: Category[] }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [newName, setNewName] = useState("");
  const [names, setNames] = useState<Record<string, string>>(
    Object.fromEntries(categories.map((category) => [category.id, category.name]))
  );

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

  return (
    <div className="space-y-6">
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          run(async () => {
            await createGoodsCategory({ name: newName });
            setNewName("");
            toast.success("カテゴリを追加しました");
          });
        }}
      >
        <Input
          value={newName}
          onChange={(event) => setNewName(event.target.value)}
          placeholder="新しいカテゴリ名"
          className="max-w-xs"
        />
        <Button type="submit" disabled={isPending || !newName.trim()}>
          追加
        </Button>
      </form>

      {categories.length === 0 && (
        <p className="text-sm text-muted-foreground">カテゴリがありません</p>
      )}

      <ul className="divide-y rounded-md border">
        {categories.map((category, index) => (
          <li key={category.id} className="flex flex-wrap items-center gap-2 p-3">
            <Input
              value={names[category.id] ?? category.name}
              onChange={(event) =>
                setNames((prev) => ({ ...prev, [category.id]: event.target.value }))
              }
              className="max-w-xs"
            />
            <Button
              size="sm"
              variant="outline"
              disabled={
                isPending ||
                (names[category.id] ?? category.name).trim() === category.name ||
                !(names[category.id] ?? "").trim()
              }
              onClick={() =>
                run(async () => {
                  await updateGoodsCategory(category.id, { name: names[category.id] });
                  toast.success("名称を変更しました");
                })
              }
            >
              名称を保存
            </Button>
            <span className="text-sm text-muted-foreground">{category.productCount} 商品</span>
            <div className="ml-auto flex gap-1">
              <Button
                size="icon"
                variant="outline"
                aria-label="上へ"
                disabled={isPending || index === 0}
                onClick={() => run(() => moveGoodsCategory(category.id, "up"))}
              >
                <ArrowUp className="h-4 w-4" />
              </Button>
              <Button
                size="icon"
                variant="outline"
                aria-label="下へ"
                disabled={isPending || index === categories.length - 1}
                onClick={() => run(() => moveGoodsCategory(category.id, "down"))}
              >
                <ArrowDown className="h-4 w-4" />
              </Button>
              <Button
                size="icon"
                variant="outline"
                aria-label="削除"
                disabled={isPending || category.productCount > 0}
                title={category.productCount > 0 ? "商品が紐付いているため削除できません" : undefined}
                onClick={() => {
                  if (!window.confirm(`「${category.name}」を削除しますか？`)) return;
                  run(async () => {
                    const result = await deleteGoodsCategory(category.id);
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
    </div>
  );
}
