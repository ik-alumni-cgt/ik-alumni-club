ALTER TABLE "goods_preorder_items" ADD COLUMN "color" text;--> statement-breakpoint
ALTER TABLE "goods_products" ADD COLUMN "colors" text[] DEFAULT '{}' NOT NULL;