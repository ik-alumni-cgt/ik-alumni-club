import { verifyAdminPage } from "@/lib/session";
import { GoodsSettingsForm } from "@/components/admin/goods/goods-settings-form";
import { getGoodsSettings } from "@/data/goods";
import { toJstInputValue } from "@/lib/goods-utils";

export const dynamic = "force-dynamic";

export default async function AdminGoodsSettingsPage() {
  await verifyAdminPage();

  const settings = await getGoodsSettings();

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">受付設定</h1>
      <GoodsSettingsForm initialDeadline={toJstInputValue(settings?.deadlineAt ?? null)} />
    </div>
  );
}
