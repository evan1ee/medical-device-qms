CREATE TABLE "change"."plans" (
	"revision_id" uuid PRIMARY KEY NOT NULL,
	"change_request_id" uuid NOT NULL,
	"basis" jsonb NOT NULL,
	"goal" text NOT NULL,
	"risk" text NOT NULL,
	"tests" text NOT NULL,
	"impacts" jsonb NOT NULL,
	"first_view" jsonb
);
--> statement-breakpoint
ALTER TABLE "change"."plans" ADD CONSTRAINT "plans_change_request_id_change_requests_id_fk" FOREIGN KEY ("change_request_id") REFERENCES "change"."change_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "plans_change_request" ON "change"."plans" USING btree ("change_request_id");