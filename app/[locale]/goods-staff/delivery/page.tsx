import { verifyGoodsStaff } from "@/lib/session";
import { DeliveryScanner } from "@/components/goods-staff/delivery-scanner";

export default async function GoodsDeliveryPage() {
  await verifyGoodsStaff();

  return (
    <div className="space-y-4">
      <h2 className="font-semibold">受け渡し</h2>
      <p className="text-sm text-muted-foreground">
        QR コードを読み取るか、受付番号を入力してください。
      </p>
      <DeliveryScanner />
    </div>
  );
}
