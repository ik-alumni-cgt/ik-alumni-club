import { GoodsNav } from "@/components/admin/goods/goods-nav";

export default function AdminGoodsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="space-y-4">
      <GoodsNav isAdmin />
      {children}
    </div>
  );
}
