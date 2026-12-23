CREATE TABLE "risk"."rating_mappings" (
	"revision_id" uuid PRIMARY KEY NOT NULL,
	"fmea_item_id" uuid NOT NULL,
	"risk_plan_revision_id" uuid NOT NULL,
	"rationale" text NOT NULL,
	"entries" jsonb NOT NULL
);
--> statement-breakpoint
CREATE INDEX "rating_mappings_fmea" ON "risk"."rating_mappings" USING btree ("fmea_item_id");