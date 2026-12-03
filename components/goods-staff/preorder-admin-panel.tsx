"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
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
import {
  changeGoodsPreorderStatus,
  updateGoodsPreorder,
} from "@/actions/goods/preorder";
import { formatYen } from "@/lib/goods-utils";
import type { GoodsPreorderWithItems } from "@/types/goods";

type Props = {
  preorder: GoodsPreorderWithItems;
  // 商品ごとのサイズ候補
  sizesByProduct: Record<string, string[]>;
  colorsByProduct: Record<string, string[]>;
};

type ItemState = {
  id: string;
  size: string | null;
  color: string | null;
  quantity: number;
  removed: boolean;
};

export function PreorderAdminPanel({ preorder, sizesByProduct, colorsByProduct }: Props) {
  const router = useRouter();
  const [name, setName] = useState(preorder.name);
  const [email, setEmail] = useState(preorder.email);
  const [phone, setPhone] = useState(preorder.phone);
  const [donation, setDonation] = useState(String(preorder.donationAmount));
  const [items, setItems] = useState<ItemState[]>(
    preorder.items.map((item) => ({
      id: item.id,
      size: item.size,
      color: item.color,
      quantity: item.quantity,
      removed: false,
    }))
  );
  const [isBusy, setIsBusy] = useState(false);

  const editable = preorder.status === "received";

  const handleSave = async () => {
    setIsBusy(true);
    try {
      const result = await updateGoodsPreorder(preorder.id, {
        name,
        email,
        phone,
        donationAmount: Math.max(0, Math.floor(Number(donation) || 0)),
        items: items
          .filter((item) => !item.removed)
          .map(({ id, size, color, quantity }) => ({ id, size, color, quantity })),
      });
      if (result.success) {
        toast.success("保存しました");
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } catch (error) {
      console.error(error);
      toast.error("保存に失敗しました");
    } finally {
      setIsBusy(false);
    }
  };

  const handleStatus = async (next: "canceled" | "received", confirmText: string) => {
    if (!window.confirm(confirmText)) return;
    setIsBusy(true);
    try {
      const result = await changeGoodsPreorderStatus(preorder.id, next);
      if (result.success) {
        toast.success("状態を変更しました");
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } catch (error) {
      console.error(error);
      toast.error("状態の変更に失敗しました");
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="space-y-6 rounded-md border p-4">
      <h2 className="font-semibold">申込の変更（admin のみ）</h2>

      {editable ? (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="po-name">氏名</Label>
              <Input id="po-name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="po-email">メールアドレス</Label>
              <Input id="po-email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="po-phone">電話番号</Label>
              <Input id="po-phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
          </div>

          <ul className="divide-y rounded-md border">
            {preorder.items.map((original) => {
              const state = items.find((item) => item.id === original.id)!;
              const sizes = sizesByProduct[original.productId] ?? [];
              const colors = colorsByProduct[original.productId] ?? [];
              const patch = (next: Partial<ItemState>) =>
                setItems((prev) =>
                  prev.map((item) => (item.id === original.id ? { ...item, ...next } : item))
                );
              return (
                <li
                  key={original.id}
                  className={`flex flex-wrap items-center gap-3 p-3 ${state.removed ? "opacity-40" : ""}`}
                >
                  <span className="min-w-40 flex-1 text-sm">
                    {original.productName}
                    <span className="ml-2 text-muted-foreground">
                      {formatYen(original.unitPrice)}
                    </span>
                  </span>
                  {colors.length > 0 && (
                    <Select
                      value={state.color ?? ""}
                      onValueChange={(value) => patch({ color: value })}
                      disabled={state.removed}
                    >
                      <SelectTrigger className="w-28">
                        <SelectValue placeholder="カラー" />
                      </SelectTrigger>
                      <SelectContent>
                        {colors.map((color) => (
                          <SelectItem key={color} value={color}>
                            {color}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                  {sizes.length > 0 && (
                    <Select
                      value={state.size ?? ""}
                      onValueChange={(value) => patch({ size: value })}
                      disabled={state.removed}
                    >
                      <SelectTrigger className="w-28">
                        <SelectValue placeholder="サイズ" />
                      </SelectTrigger>
                      <SelectContent>
                        {sizes.map((size) => (
                          <SelectItem key={size} value={size}>
                            {size}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                  <Input
                    type="number"
                    min={1}
                    className="w-20"
                    value={state.quantity}
                    disabled={state.removed}
                    onChange={(e) =>
                      patch({ quantity: Math.max(1, Math.floor(Number(e.target.value) || 1)) })
                    }
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => patch({ removed: !state.removed })}
                  >
                    {state.removed ? "戻す" : "明細を外す"}
                  </Button>
                </li>
              );
            })}
          </ul>

          <div className="space-y-1">
            <Label htmlFor="po-donation">寄付額（円）</Label>
            <Input
              id="po-donation"
              type="number"
              min={0}
              className="w-32"
              value={donation}
              onChange={(e) => setDonation(e.target.value)}
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <Button onClick={handleSave} disabled={isBusy}>
              変更を保存
            </Button>
            <Button
              variant="outline"
              disabled={isBusy}
              onClick={() => handleStatus("canceled", "この申込をキャンセルしますか？")}
            >
              キャンセルにする
            </Button>
          </div>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          内容の変更は、受付中の申込のみ可能です。必要な場合は、先に状態を「受付」に戻してください。
        </p>
      )}

      {preorder.status !== "received" && (
        <Button
          variant="outline"
          disabled={isBusy}
          onClick={() =>
            handleStatus(
              "received",
              preorder.status === "delivered"
                ? "受け渡し済みを取り消して、受付に戻しますか？"
                : "キャンセルを取り消して、受付に戻しますか？"
            )
          }
        >
          受付に戻す
        </Button>
      )}
    </div>
  );
}
