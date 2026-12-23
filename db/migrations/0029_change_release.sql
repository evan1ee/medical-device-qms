CREATE TABLE "change"."drafts" (
	"revision_id" uuid PRIMARY KEY NOT NULL,
	"change_request_id" uuid NOT NULL,
	"taken_by" uuid NOT NULL,
	"taken_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "change"."release_decisions" (
	"revision_id" uuid PRIMARY KEY NOT NULL,
	"change_request_id" uuid NOT NULL,
	"start" jsonb NOT NULL,
	"stock" jsonb NOT NULL,
	"in_work" jsonb NOT NULL,
	"in_field" jsonb NOT NULL,
	"body_decision" jsonb
);
--> statement-breakpoint
CREATE TABLE "change"."reviews" (
	"revision_id" uuid PRIMARY KEY NOT NULL,
	"change_request_id" uuid NOT NULL,
	"plan_revision_id" uuid NOT NULL,
	"results" text NOT NULL,
	"controls" text NOT NULL,
	"residual_risk" text NOT NULL,
	"records" jsonb NOT NULL,
	"tests" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "change"."drafts" ADD CONSTRAINT "drafts_change_request_id_change_requests_id_fk" FOREIGN KEY ("change_request_id") REFERENCES "change"."change_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change"."release_decisions" ADD CONSTRAINT "release_decisions_change_request_id_change_requests_id_fk" FOREIGN KEY ("change_request_id") REFERENCES "change"."change_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change"."reviews" ADD CONSTRAINT "reviews_change_request_id_change_requests_id_fk" FOREIGN KEY ("change_request_id") REFERENCES "change"."change_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "drafts_change_request" ON "change"."drafts" USING btree ("change_request_id");--> statement-breakpoint
CREATE INDEX "release_decisions_change_request" ON "change"."release_decisions" USING btree ("change_request_id");--> statement-breakpoint
CREATE INDEX "reviews_change_request" ON "change"."reviews" USING btree ("change_request_id");