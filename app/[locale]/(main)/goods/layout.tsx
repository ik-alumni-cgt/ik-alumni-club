import { GoodsCartProvider } from "@/components/goods/goods-cart-provider";

export default function GoodsLayout({ children }: { children: React.ReactNode }) {
  return <GoodsCartProvider>{children}</GoodsCartProvider>;
}
