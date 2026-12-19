import Image from "next/image"
import Link from "next/link"
import { AnniversaryCard } from "@/components/anniversary/anniversary-card"
import { getPublishedGoodsByCategory, getStockStatusByProduct } from "@/data/goods"
import { isProductSoldOut } from "@/lib/goods-utils"
import type { GoodsProductWithImages } from "@/types/goods"

// 5周年ページに載せるグッズの最大数
const MAX_PRODUCTS = 6

// 公開中グッズを一覧ページ（/goods）と同じ並び（カテゴリ順 → 商品の表示順）で先頭から取得する
// DB 未接続・取得失敗時は空配列を返し、一覧へのボタンだけ表示する
async function getFeaturedGoods() {
  try {
    const categories = await getPublishedGoodsByCategory()
    const products: GoodsProductWithImages[] = categories
      .flatMap((category) => category.products)
      .slice(0, MAX_PRODUCTS)
    const stockByProduct = await getStockStatusByProduct(
      products.map((product) => product.id)
    )
    return { products, stockByProduct }
  } catch (error) {
    console.error("5周年ページのグッズ取得に失敗しました:", error)
    return { products: [], stockByProduct: {} }
  }
}

export async function GoodsSection() {
  const { products, stockByProduct } = await getFeaturedGoods()

  return (
    <div className="max-w-3xl mx-auto">
      <AnniversaryCard>
        {products.length > 0 && (
          <ul className="grid grid-cols-2 md:grid-cols-3 gap-4 md:gap-6 mb-10 text-left">
            {products.map((product) => {
              const thumbnail = product.images[0]?.imageUrl
              const isSoldOut = isProductSoldOut(
                product.colors,
                product.sizes,
                stockByProduct[product.id] ?? []
              )
              return (
                <li key={product.id}>
                  <Link href={`/goods/${product.id}`} className="block space-y-2">
                    <div className="relative aspect-video overflow-hidden rounded-md bg-white">
                      {thumbnail ? (
                        <Image
                          src={thumbnail}
                          alt={product.name}
                          fill
                          sizes="(min-width: 768px) 220px, 45vw"
                          className="object-contain"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center text-sm text-black/50">
                          準備中
                        </div>
                      )}
                    </div>
                    <p className="text-sm font-medium text-white">
                      {product.name}
                      {isSoldOut && (
                        <span className="ml-2 rounded bg-red-600 px-2 py-0.5 text-xs text-white">
                          売り切れ
                        </span>
                      )}
                    </p>
                    <p className="text-sm text-white/70">
                      {product.price === null
                        ? "準備中"
                        : `${product.price.toLocaleString("ja-JP")}円`}
                    </p>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
        <Link
          href="/goods"
          className="inline-block text-base md:text-lg tracking-widest text-white border border-[#c9a227] rounded-full px-10 py-4 hover:bg-white/10 transition-colors"
        >
          グッズ一覧を見る
        </Link>
      </AnniversaryCard>
    </div>
  )
}
