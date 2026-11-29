import { redirect } from "next/navigation";

// 申込は、カート画面（/goods/cart）に移した。旧 URL からは、カートへ移動する
export default function GoodsPreorderPage() {
  redirect("/goods/cart");
}
