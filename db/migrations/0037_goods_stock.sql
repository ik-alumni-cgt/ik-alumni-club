CREATE TABLE "goods_product_stocks" (
	"id" text PRIMARY KEY NOT NULL,
	"product_id" text NOT NULL,
	"color" text DEFAULT '' NOT NULL,
	"size" text DEFAULT '' NOT NULL,
	"quantity_limit" integer NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "goods_product_stocks" ADD CONSTRAINT "goods_product_stocks_product_id_goods_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."goods_products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "goods_product_stocks_variant_idx" ON "goods_product_stocks" USING btree ("product_id","color","size");