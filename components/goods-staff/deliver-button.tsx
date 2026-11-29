"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { markGoodsPreorderDelivered } from "@/actions/goods/preorder";

export function DeliverButton({ id }: { id: string }) {
  const router = useRouter();
  const [isBusy, setIsBusy] = useState(false);

  return (
    <Button
      disabled={isBusy}
      onClick={async () => {
        setIsBusy(true);
        try {
          const result = await markGoodsPreorderDelivered(id);
          if (result.success) toast.success("受け渡し済みにしました");
          else toast.error(result.error);
          router.refresh();
        } catch (error) {
          console.error(error);
          toast.error("受け渡しの記録に失敗しました");
        } finally {
          setIsBusy(false);
        }
      }}
    >
      受け渡し済みにする
    </Button>
  );
}
