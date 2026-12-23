CREATE TABLE "kernel"."installation" (
	"only" boolean PRIMARY KEY DEFAULT true NOT NULL,
	"test" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "change"."added_actions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"change_request_id" uuid NOT NULL,
	"text" text NOT NULL,
	"owner_id" uuid NOT NULL,
	"due_on" date NOT NULL,
	"added_by" uuid NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "change"."closures" (
	"change_request_id" uuid PRIMARY KEY NOT NULL,
	"note" text NOT NULL,
	"closed_by" uuid NOT NULL,
	"closed_by_name" text NOT NULL,
	"acting_for_name" text,
	"closed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "change"."finished_actions" (
	"action_id" uuid PRIMARY KEY NOT NULL,
	"change_request_id" uuid NOT NULL,
	"outcome" text NOT NULL,
	"finished_by" uuid NOT NULL,
	"finished_by_name" text NOT NULL,
	"finished_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "change"."change_requests" ADD COLUMN "replay_of" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "change"."plans" ADD COLUMN "actions" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "change"."added_actions" ADD CONSTRAINT "added_actions_change_request_id_change_requests_id_fk" FOREIGN KEY ("change_request_id") REFERENCES "change"."change_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change"."closures" ADD CONSTRAINT "closures_change_request_id_change_requests_id_fk" FOREIGN KEY ("change_request_id") REFERENCES "change"."change_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change"."finished_actions" ADD CONSTRAINT "finished_actions_change_request_id_change_requests_id_fk" FOREIGN KEY ("change_request_id") REFERENCES "change"."change_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "added_actions_change_request" ON "change"."added_actions" USING btree ("change_request_id");