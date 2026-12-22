CREATE SCHEMA "design";
--> statement-breakpoint
CREATE SCHEMA "product";
--> statement-breakpoint
CREATE TABLE "design"."design_inputs" (
	"revision_id" uuid PRIMARY KEY NOT NULL,
	"product_item_id" uuid NOT NULL,
	"statement" text NOT NULL,
	"other_source" text NOT NULL,
	"acceptance_criterion" text NOT NULL,
	"lower_limit" numeric,
	"upper_limit" numeric,
	"unit" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "design"."design_outputs" (
	"revision_id" uuid PRIMARY KEY NOT NULL,
	"product_item_id" uuid NOT NULL,
	"part_item_id" uuid,
	"title" text NOT NULL,
	"document_number" text NOT NULL,
	"document_revision" text NOT NULL,
	"document_location" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "design"."user_needs" (
	"revision_id" uuid PRIMARY KEY NOT NULL,
	"product_item_id" uuid NOT NULL,
	"statement" text NOT NULL,
	"source" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "product"."parts" (
	"revision_id" uuid PRIMARY KEY NOT NULL,
	"product_item_id" uuid NOT NULL,
	"part_number" text NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "product"."products" (
	"revision_id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL
);
--> statement-breakpoint
CREATE INDEX "design_inputs_product" ON "design"."design_inputs" USING btree ("product_item_id");--> statement-breakpoint
CREATE INDEX "design_outputs_product" ON "design"."design_outputs" USING btree ("product_item_id");--> statement-breakpoint
CREATE INDEX "design_outputs_part" ON "design"."design_outputs" USING btree ("part_item_id");--> statement-breakpoint
CREATE INDEX "user_needs_product" ON "design"."user_needs" USING btree ("product_item_id");--> statement-breakpoint
CREATE INDEX "parts_product" ON "product"."parts" USING btree ("product_item_id");