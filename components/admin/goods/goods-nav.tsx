"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const adminItems = [
  { title: "商品", url: "/admin/goods" },
  { title: "カテゴリ", url: "/admin/goods/categories" },
  { title: "受付設定", url: "/admin/goods/settings" },
  { title: "売上集計", url: "/admin/goods/sales" },
];

const staffItems = [
  { title: "申込一覧", url: "/goods-staff/preorders" },
  { title: "必要数集計", url: "/goods-staff/summary" },
  { title: "受け渡し", url: "/goods-staff/delivery" },
];

const RESERVED = ["categories", "settings", "sales"];

// 商品一覧、新規登録、商品の編集（/admin/goods/[id]）は「商品」タブにする
const isProductsPath = (pathname: string) =>
  pathname === "/admin/goods" ||
  (pathname.startsWith("/admin/goods/") &&
    !RESERVED.some((name) => pathname.startsWith(`/admin/goods/${name}`)));

export function GoodsNav({ isAdmin }: { isAdmin: boolean }) {
  const pathname = usePathname();
  const items = isAdmin ? [...adminItems, ...staffItems] : staffItems;

  return (
    <nav className="flex flex-wrap gap-2 border-b pb-3">
      {items.map((item) => {
        const active =
          item.url === "/admin/goods" ? isProductsPath(pathname) : pathname.startsWith(item.url);
        return (
          <Link
            key={item.url}
            href={item.url}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm",
              active ? "bg-primary text-primary-foreground" : "bg-muted hover:bg-muted/70"
            )}
          >
            {item.title}
          </Link>
        );
      })}
    </nav>
  );
}
