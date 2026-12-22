CREATE SCHEMA "risk";
--> statement-breakpoint
CREATE TABLE "risk"."fmea_lines" (
	"revision_id" uuid PRIMARY KEY NOT NULL,
	"fmea_item_id" uuid NOT NULL,
	"hazard_item_id" uuid,
	"function_or_step" text NOT NULL,
	"trigger_type" text NOT NULL,
	"trigger" text NOT NULL,
	"cause" text NOT NULL,
	"hazardous_situation" text NOT NULL,
	"harm" text NOT NULL,
	"classification" text NOT NULL,
	"classification_rationale" text NOT NULL,
	"initial_severity" integer,
	"initial_situation" integer,
	"initial_harm" integer,
	"residual_severity" integer,
	"residual_situation" integer,
	"residual_harm" integer,
	"further_reduction" text NOT NULL,
	"benefit_risk" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "risk"."fmeas" (
	"revision_id" uuid PRIMARY KEY NOT NULL,
	"product_item_id" uuid NOT NULL,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"scope" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "risk"."hazards" (
	"revision_id" uuid PRIMARY KEY NOT NULL,
	"product_item_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"applicability" text NOT NULL,
	"rationale" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "risk"."risk_controls" (
	"revision_id" uuid PRIMARY KEY NOT NULL,
	"product_item_id" uuid NOT NULL,
	"description" text NOT NULL,
	"type" text NOT NULL,
	"new_hazards" text NOT NULL,
	"new_hazards_assessment" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "risk"."risk_plans" (
	"revision_id" uuid PRIMARY KEY NOT NULL,
	"product_item_id" uuid NOT NULL,
	"scope" text NOT NULL,
	"review_needs" text NOT NULL,
	"severity_levels" text[] NOT NULL,
	"situation_levels" text[] NOT NULL,
	"harm_levels" text[] NOT NULL,
	"probability_levels" text[] NOT NULL,
	"combination" integer[] NOT NULL,
	"acceptability" text[] NOT NULL
);
--> statement-breakpoint
CREATE INDEX "fmea_lines_fmea" ON "risk"."fmea_lines" USING btree ("fmea_item_id");--> statement-breakpoint
CREATE INDEX "fmea_lines_hazard" ON "risk"."fmea_lines" USING btree ("hazard_item_id");--> statement-breakpoint
CREATE INDEX "fmeas_product" ON "risk"."fmeas" USING btree ("product_item_id");--> statement-breakpoint
CREATE INDEX "hazards_product" ON "risk"."hazards" USING btree ("product_item_id");--> statement-breakpoint
CREATE INDEX "risk_controls_product" ON "risk"."risk_controls" USING btree ("product_item_id");--> statement-breakpoint
CREATE INDEX "risk_plans_product" ON "risk"."risk_plans" USING btree ("product_item_id");