"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { ShoppingCart } from "lucide-react";
import { useTranslations } from "next-intl";

// カートの 1 行。商品名や価格は保存せず、表示時に最新の商品情報から引く
export type CartLine = {
  key: string;
  productId: string;
  size: string | null;
  color: string | null;
  quantity: number;
};

type AddInput = Omit<CartLine, "key">;

type CartContextValue = {
  lines: CartLine[];
  count: number;
  hydrated: boolean;
  add: (input: AddInput) => void;
  setQuantity: (key: string, quantity: number) => void;
  remove: (key: string) => void;
  clear: () => void;
};

const STORAGE_KEY = "goods-cart-v1";

const CartContext = createContext<CartContextValue | null>(null);

const makeKey = (input: AddInput) =>
  `${input.productId}::${input.color ?? ""}::${input.size ?? ""}`;

const isCartLine = (value: unknown): value is CartLine => {
  if (!value || typeof value !== "object") return false;
  const line = value as Record<string, unknown>;
  return (
    typeof line.key === "string" &&
    typeof line.productId === "string" &&
    (line.size === null || typeof line.size === "string") &&
    (line.color === null || typeof line.color === "string") &&
    typeof line.quantity === "number" &&
    Number.isInteger(line.quantity) &&
    line.quantity > 0
  );
};

const load = (): CartLine[] => {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isCartLine) : [];
  } catch {
    return [];
  }
};

export function GoodsCartProvider({ children }: { children: React.ReactNode }) {
  const [lines, setLines] = useState<CartLine[]>([]);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setLines(load());
    setHydrated(true);
  }, []);

  // 別タブでの変更も反映する
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) setLines(load());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const persist = useCallback((next: CartLine[]) => {
    setLines(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // 保存できない環境でも、この画面の間はカートを使えるようにする
    }
  }, []);

  const value = useMemo<CartContextValue>(
    () => ({
      lines,
      count: lines.reduce((sum, line) => sum + line.quantity, 0),
      hydrated,
      add: (input) => {
        const key = makeKey(input);
        const existing = lines.find((line) => line.key === key);
        persist(
          existing
            ? lines.map((line) =>
                line.key === key ? { ...line, quantity: line.quantity + input.quantity } : line
              )
            : [...lines, { ...input, key }]
        );
      },
      setQuantity: (key, quantity) =>
        persist(lines.map((line) => (line.key === key ? { ...line, quantity } : line))),
      remove: (key) => persist(lines.filter((line) => line.key !== key)),
      clear: () => persist([]),
    }),
    [lines, hydrated, persist]
  );

  return (
    <CartContext.Provider value={value}>
      {children}
      <FloatingCartButton />
    </CartContext.Provider>
  );
}

export const useGoodsCart = () => {
  const context = useContext(CartContext);
  if (!context) throw new Error("useGoodsCart must be used within GoodsCartProvider");
  return context;
};

function FloatingCartButton() {
  const t = useTranslations("Goods");
  const pathname = usePathname();
  const { count, hydrated } = useGoodsCart();

  // カート画面と完了画面では出さない
  if (!hydrated || pathname?.includes("/goods/cart") || pathname?.includes("/goods/preorder")) {
    return null;
  }

  return (
    <Link
      href="/goods/cart"
      className="fixed right-4 bottom-4 z-20 flex items-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-medium text-primary-foreground shadow-lg"
    >
      <ShoppingCart className="h-4 w-4" />
      {t("cartButton", { count })}
    </Link>
  );
}
