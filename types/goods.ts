import type {
  goodsCategories,
  goodsPreorderItems,
  goodsPreorders,
  goodsProductImages,
  goodsProducts,
} from "@/db/schemas/goods";

export type GoodsCategory = typeof goodsCategories.$inferSelect;
export type GoodsProduct = typeof goodsProducts.$inferSelect;
export type GoodsProductImage = typeof goodsProductImages.$inferSelect;
export type GoodsPreorder = typeof goodsPreorders.$inferSelect;
export type GoodsPreorderItem = typeof goodsPreorderItems.$inferSelect;

export type GoodsProductWithImages = GoodsProduct & {
  images: GoodsProductImage[];
};

export type GoodsCategoryWithProducts = GoodsCategory & {
  products: GoodsProductWithImages[];
};

export type GoodsPreorderWithItems = GoodsPreorder & {
  items: GoodsPreorderItem[];
};
