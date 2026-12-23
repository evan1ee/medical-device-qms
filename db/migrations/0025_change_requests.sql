CREATE SCHEMA "change";
--> statement-breakpoint
CREATE TABLE "change"."change_requests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"reason" text NOT NULL,
	"origin" text NOT NULL,
	"questions_revision_id" uuid NOT NULL,
	"answers" jsonb NOT NULL,
	"minimum_path" text NOT NULL,
	"submitted_by" uuid NOT NULL,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status" text NOT NULL,
	"path" text,
	"merged_into_id" uuid,
	CONSTRAINT "change_requests_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "change"."question_sets" (
	"revision_id" uuid PRIMARY KEY NOT NULL,
	"settings" text NOT NULL,
	"administrative" text NOT NULL,
	"major" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "change"."triage_decisions" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "change"."triage_decisions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"change_request_id" uuid NOT NULL,
	"decision" text NOT NULL,
	"request_hash" text NOT NULL,
	"minimum_path" text,
	"path" text,
	"merged_into_id" uuid,
	"reason" text NOT NULL,
	"decided_by" uuid NOT NULL,
	"acting_for_name" text,
	"decided_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "kernel"."packages" ADD COLUMN "change_request_id" uuid;--> statement-breakpoint
ALTER TABLE "change"."change_requests" ADD CONSTRAINT "change_requests_merged_into_id_change_requests_id_fk" FOREIGN KEY ("merged_into_id") REFERENCES "change"."change_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change"."triage_decisions" ADD CONSTRAINT "triage_decisions_change_request_id_change_requests_id_fk" FOREIGN KEY ("change_request_id") REFERENCES "change"."change_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change"."triage_decisions" ADD CONSTRAINT "triage_decisions_merged_into_id_change_requests_id_fk" FOREIGN KEY ("merged_into_id") REFERENCES "change"."change_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "change_requests_merged_into" ON "change"."change_requests" USING btree ("merged_into_id");--> statement-breakpoint
CREATE INDEX "triage_decisions_request" ON "change"."triage_decisions" USING btree ("change_request_id");