import {
  boolean,
  index,
  integer,
  uniqueIndex,
  pgEnum,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { nanoid } from "nanoid";
import { relations } from "drizzle-orm";
import { members } from "./member";

export const goodsPreorderStatus = ["received", "delivered", "canceled"] as const;
export const goodsPreorderStatusEnum = pgEnum(
  "goods_preorder_status",
  goodsPreorderStatus
);

// グッズのカテゴリ（管理画面で追加・編集する）
export const goodsCategories = pgTable("goods_categories", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

// グッズ商品。価格は未定の間 null
export const goodsProducts = pgTable("goods_products", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  categoryId: text("category_id")
    .notNull()
    .references(() => goodsCategories.id, { onDelete: "restrict" }),
  name: text("name").notNull(),
  description: text("description"),
  // 税込価格（円）
  price: integer("price"),
  // サイズ候補。サイズなしの商品は空配列
  sizes: text("sizes").array().notNull().default([]),
  // 色候補。色なしの商品は空配列
  colors: text("colors").array().notNull().default([]),
  isPublished: boolean("is_published").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

export const goodsProductImages = pgTable("goods_product_images", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  productId: text("product_id")
    .notNull()
    .references(() => goodsProducts.id, { onDelete: "cascade" }),
  imageUrl: text("image_url").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

// 在庫（申込の上限数）。カラー × サイズの組み合わせごとに設定する。
// 行がない組み合わせは無制限。color / size は、なしの場合に空文字で持つ（一意制約のため）
export const goodsProductStocks = pgTable(
  "goods_product_stocks",
  {
    id: text("id").primaryKey().$defaultFn(() => nanoid()),
    productId: text("product_id")
      .notNull()
      .references(() => goodsProducts.id, { onDelete: "cascade" }),
    color: text("color").notNull().default(""),
    size: text("size").notNull().default(""),
    quantityLimit: integer("quantity_limit").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex("goods_product_stocks_variant_idx").on(table.productId, table.color, table.size),
  ]
);

// 受付設定（1 行のみ運用）
export const goodsSettings = pgTable("goods_settings", {
  id: text("id").primaryKey().$defaultFn(() => nanoid()),
  // 受付締切日時。null の間は締切なし
  deadlineAt: timestamp("deadline_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

// グッズ事前購入の申込（決済なし。支払いは当日会場）
export const goodsPreorders = pgTable(
  "goods_preorders",
  {
    id: text("id").primaryKey().$defaultFn(() => nanoid()),
    receiptNumber: text("receipt_number").notNull().unique(),
    qrToken: text("qr_token").notNull().unique(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    phone: text("phone").notNull(),
    // 任意の寄付額（円）。グッズの売上とは分けて集計する
    donationAmount: integer("donation_amount").notNull().default(0),
    agreedAt: timestamp("agreed_at").notNull(),
    status: goodsPreorderStatusEnum("status").notNull().default("received"),
    deliveredAt: timestamp("delivered_at"),
    deliveredBy: text("delivered_by").references(() => members.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index("goods_preorders_status_idx").on(table.status)]
);

export const goodsPreorderItems = pgTable(
  "goods_preorder_items",
  {
    id: text("id").primaryKey().$defaultFn(() => nanoid()),
    preorderId: text("preorder_id")
      .notNull()
      .references(() => goodsPreorders.id, { onDelete: "cascade" }),
    productId: text("product_id")
      .notNull()
      .references(() => goodsProducts.id, { onDelete: "restrict" }),
    // 申込時点の商品名と単価を残す（後から編集されても集計が変わらないように）
    productName: text("product_name").notNull(),
    size: text("size"),
    color: text("color"),
    quantity: integer("quantity").notNull(),
    unitPrice: integer("unit_price").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index("goods_preorder_items_preorder_idx").on(table.preorderId)]
);

export const goodsCategoryRelations = relations(goodsCategories, ({ many }) => ({
  products: many(goodsProducts),
}));

export const goodsProductRelations = relations(goodsProducts, ({ one, many }) => ({
  category: one(goodsCategories, {
    fields: [goodsProducts.categoryId],
    references: [goodsCategories.id],
  }),
  images: many(goodsProductImages),
  stocks: many(goodsProductStocks),
}));

export const goodsProductImageRelations = relations(
  goodsProductImages,
  ({ one }) => ({
    product: one(goodsProducts, {
      fields: [goodsProductImages.productId],
      references: [goodsProducts.id],
    }),
  })
);

export const goodsPreorderRelations = relations(goodsPreorders, ({ one, many }) => ({
  items: many(goodsPreorderItems),
  deliveredByMember: one(members, {
    fields: [goodsPreorders.deliveredBy],
    references: [members.id],
  }),
}));

export const goodsPreorderItemRelations = relations(
  goodsPreorderItems,
  ({ one }) => ({
    preorder: one(goodsPreorders, {
      fields: [goodsPreorderItems.preorderId],
      references: [goodsPreorders.id],
    }),
    product: one(goodsProducts, {
      fields: [goodsPreorderItems.productId],
      references: [goodsProducts.id],
    }),
  })
);

export const goodsProductStockRelations = relations(goodsProductStocks, ({ one }) => ({
  product: one(goodsProducts, {
    fields: [goodsProductStocks.productId],
    references: [goodsProducts.id],
  }),
}));
