import { redirect } from "next/navigation";
import { GoodsNav } from "@/components/admin/goods/goods-nav";
import { isAdmin, isGoodsStaffOrAdmin } from "@/data/member";
import { verifySession } from "@/lib/session";

// 認証必須かつ DB 参照前提のため、配下すべてを動的レンダリングにする
export const dynamic = "force-dynamic";

export default async function GoodsStaffLayout({ children }: { children: React.ReactNode }) {
  await verifySession();

  if (!(await isGoodsStaffOrAdmin())) {
    redirect("/");
  }
  const admin = await isAdmin();

  return (
    <div className="min-h-screen bg-[#fafafa] font-sans">
      <div className="mx-auto max-w-5xl space-y-6 p-4">
        <h1 className="text-xl font-semibold">グッズ事前購入</h1>
        <GoodsNav isAdmin={admin} />
        {children}
      </div>
    </div>
  );
}
