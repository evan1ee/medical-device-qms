CREATE TABLE "documents"."controlled_files" (
	"revision_id" uuid PRIMARY KEY NOT NULL,
	"product_item_id" uuid,
	"title" text NOT NULL,
	"source" text NOT NULL,
	"issuer" text NOT NULL,
	"existing_number" text NOT NULL,
	"issued_revision" text NOT NULL,
	"file_id" uuid,
	"concerns_risk" boolean NOT NULL,
	"valid_until" date
);
--> statement-breakpoint
ALTER TABLE "kernel"."evidence_files" ADD COLUMN "kind" text DEFAULT 'other' NOT NULL;--> statement-breakpoint
ALTER TABLE "design"."design_outputs" ADD COLUMN "drawing" jsonb;--> statement-breakpoint
CREATE INDEX "controlled_files_product" ON "documents"."controlled_files" USING btree ("product_item_id");