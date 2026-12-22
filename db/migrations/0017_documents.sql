CREATE SCHEMA "documents";
--> statement-breakpoint
CREATE TABLE "documents"."documents" (
	"revision_id" uuid PRIMARY KEY NOT NULL,
	"product_item_id" uuid NOT NULL,
	"template_revision_id" uuid NOT NULL,
	"title" text NOT NULL,
	"existing_number" text NOT NULL,
	"texts" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "documents"."templates" (
	"revision_id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"purpose" text NOT NULL,
	"blocks" jsonb NOT NULL
);
--> statement-breakpoint
CREATE INDEX "documents_product" ON "documents"."documents" USING btree ("product_item_id");--> statement-breakpoint
CREATE INDEX "documents_template" ON "documents"."documents" USING btree ("template_revision_id");