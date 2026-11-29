CREATE TYPE "public"."goods_preorder_status" AS ENUM('received', 'delivered', 'canceled');--> statement-breakpoint
ALTER TYPE "public"."members_role" ADD VALUE 'goods_staff';--> statement-breakpoint
CREATE TABLE "goods_categories" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "goods_preorder_items" (
	"id" text PRIMARY KEY NOT NULL,
	"preorder_id" text NOT NULL,
	"product_id" text NOT NULL,
	"product_name" text NOT NULL,
	"size" text,
	"quantity" integer NOT NULL,
	"unit_price" integer NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "goods_preorders" (
	"id" text PRIMARY KEY NOT NULL,
	"receipt_number" text NOT NULL,
	"qr_token" text NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"phone" text NOT NULL,
	"agreed_at" timestamp NOT NULL,
	"status" "goods_preorder_status" DEFAULT 'received' NOT NULL,
	"delivered_at" timestamp,
	"delivered_by" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "goods_preorders_receipt_number_unique" UNIQUE("receipt_number"),
	CONSTRAINT "goods_preorders_qr_token_unique" UNIQUE("qr_token")
);
--> statement-breakpoint
CREATE TABLE "goods_product_images" (
	"id" text PRIMARY KEY NOT NULL,
	"product_id" text NOT NULL,
	"image_url" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "goods_products" (
	"id" text PRIMARY KEY NOT NULL,
	"category_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"price" integer,
	"sizes" text[] DEFAULT '{}' NOT NULL,
	"is_published" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "goods_settings" (
	"id" text PRIMARY KEY NOT NULL,
	"deadline_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "goods_preorder_items" ADD CONSTRAINT "goods_preorder_items_preorder_id_goods_preorders_id_fk" FOREIGN KEY ("preorder_id") REFERENCES "public"."goods_preorders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goods_preorder_items" ADD CONSTRAINT "goods_preorder_items_product_id_goods_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."goods_products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goods_preorders" ADD CONSTRAINT "goods_preorders_delivered_by_members_id_fk" FOREIGN KEY ("delivered_by") REFERENCES "public"."members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goods_product_images" ADD CONSTRAINT "goods_product_images_product_id_goods_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."goods_products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goods_products" ADD CONSTRAINT "goods_products_category_id_goods_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."goods_categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "goods_preorder_items_preorder_idx" ON "goods_preorder_items" USING btree ("preorder_id");--> statement-breakpoint
CREATE INDEX "goods_preorders_status_idx" ON "goods_preorders" USING btree ("status");