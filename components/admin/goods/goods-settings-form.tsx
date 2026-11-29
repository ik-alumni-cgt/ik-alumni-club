"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { saveGoodsSettings } from "@/actions/goods/settings";
import { fromJstInputValue } from "@/lib/goods-utils";

export function GoodsSettingsForm({ initialDeadline }: { initialDeadline: string }) {
  const router = useRouter();
  const [deadline, setDeadline] = useState(initialDeadline);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setIsSubmitting(true);
    try {
      await saveGoodsSettings({ deadlineAt: fromJstInputValue(deadline) });
      toast.success("保存しました");
      router.refresh();
    } catch (error) {
      console.error(error);
      toast.error("保存に失敗しました");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="max-w-md space-y-4">
      <div className="space-y-2">
        <Label htmlFor="goods-deadline">受付締切日時（日本時間）</Label>
        <Input
          id="goods-deadline"
          type="datetime-local"
          value={deadline}
          onChange={(event) => setDeadline(event.target.value)}
        />
        <p className="text-xs text-muted-foreground">
          空欄の間は締切がありません。締切を過ぎると、申込は自動で受け付けられなくなります。
          緊急で止める場合は、過去の日時を設定してください。
        </p>
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "保存中..." : "保存"}
        </Button>
        <Button type="button" variant="outline" onClick={() => setDeadline("")}>
          締切をなくす
        </Button>
      </div>
    </form>
  );
}
