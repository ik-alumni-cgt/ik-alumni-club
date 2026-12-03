"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  lookupGoodsPreorder,
  markGoodsPreorderDelivered,
} from "@/actions/goods/preorder";
import { formatJstDateTime, formatYen, preorderStatusLabel } from "@/lib/goods-utils";
import type { GoodsPreorderWithItems } from "@/types/goods";

const READER_ID = "goods-qr-reader";

type Scanner = { stop: () => Promise<void>; clear: () => void };

export function DeliveryScanner() {
  const [query, setQuery] = useState("");
  const [preorder, setPreorder] = useState<GoodsPreorderWithItems | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const scannerRef = useRef<Scanner | null>(null);
  const lockRef = useRef(false);

  const stopScanner = useCallback(async () => {
    const scanner = scannerRef.current;
    scannerRef.current = null;
    if (!scanner) return;
    try {
      await scanner.stop();
      scanner.clear();
    } catch (error) {
      console.error(error);
    }
    setIsScanning(false);
  }, []);

  const lookup = useCallback(
    async (value: string) => {
      setIsBusy(true);
      setMessage(null);
      try {
        const result = await lookupGoodsPreorder(value);
        if (result.success) {
          setPreorder(result.preorder);
          await stopScanner();
        } else {
          setPreorder(null);
          setMessage(result.error);
        }
      } catch (error) {
        console.error(error);
        setMessage("検索に失敗しました");
      } finally {
        setIsBusy(false);
        lockRef.current = false;
      }
    },
    [stopScanner]
  );

  const startScanner = async () => {
    setPreorder(null);
    setMessage(null);
    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      const scanner = new Html5Qrcode(READER_ID);
      scannerRef.current = scanner;
      await scanner.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 240, height: 240 } },
        (text) => {
          // 同じコードを連続で読み取って二重に検索しない
          if (lockRef.current) return;
          lockRef.current = true;
          void lookup(text);
        },
        () => {}
      );
      setIsScanning(true);
    } catch (error) {
      console.error(error);
      scannerRef.current = null;
      setMessage("カメラを起動できません。カメラの許可と HTTPS 接続を確認してください");
    }
  };

  useEffect(() => {
    return () => {
      void stopScanner();
    };
  }, [stopScanner]);

  const handleDeliver = async () => {
    if (!preorder) return;
    setIsBusy(true);
    try {
      const result = await markGoodsPreorderDelivered(preorder.id);
      if (result.success) {
        toast.success("受け渡し済みにしました");
        setPreorder({ ...preorder, status: "delivered", deliveredAt: new Date() });
      } else {
        toast.error(result.error);
        // 状態が変わっている可能性があるため、最新の内容を取り直す
        await lookup(preorder.receiptNumber);
      }
    } catch (error) {
      console.error(error);
      toast.error("受け渡しの記録に失敗しました");
    } finally {
      setIsBusy(false);
    }
  };

  const total = preorder?.items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0) ?? 0;

  return (
    <div className="max-w-xl space-y-6">
      <div className="space-y-3">
        <div id={READER_ID} className="overflow-hidden rounded-md" />
        {isScanning ? (
          <Button type="button" variant="outline" onClick={() => void stopScanner()}>
            カメラを止める
          </Button>
        ) : (
          <Button type="button" onClick={() => void startScanner()} disabled={isBusy}>
            QR コードを読み取る
          </Button>
        )}
      </div>

      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void lookup(query);
        }}
      >
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="受付番号を入力"
          autoCapitalize="characters"
          className="max-w-xs"
        />
        <Button type="submit" variant="outline" disabled={isBusy || !query.trim()}>
          検索
        </Button>
      </form>

      {message && <p className="text-sm font-medium text-red-600">{message}</p>}

      {preorder && (
        <div className="space-y-4 rounded-md border p-4">
          <div className="flex items-baseline justify-between">
            <p className="text-2xl font-bold tracking-widest">{preorder.receiptNumber}</p>
            <p className="text-sm">{preorderStatusLabel[preorder.status]}</p>
          </div>
          <p className="font-medium">{preorder.name} 様</p>

          <ul className="divide-y rounded-md border text-sm">
            {preorder.items.map((item) => (
              <li key={item.id} className="flex justify-between p-2">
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
          <p className="text-right font-semibold">
            お支払い（当日）: {formatYen(total + preorder.donationAmount)}
          </p>

          {preorder.status === "received" && (
            <Button className="w-full" size="lg" onClick={handleDeliver} disabled={isBusy}>
              受け渡し済みにする
            </Button>
          )}
          {preorder.status === "delivered" && (
            <p className="rounded-md bg-muted p-3 text-sm">
              受け渡し済みです
              {preorder.deliveredAt ? `（${formatJstDateTime(preorder.deliveredAt)}）` : ""}
            </p>
          )}
          {preorder.status === "canceled" && (
            <p className="rounded-md bg-red-50 p-3 text-sm text-red-700">
              キャンセル済みの申込です。受け渡しできません
            </p>
          )}
        </div>
      )}
    </div>
  );
}
