CREATE TABLE "change"."audit_packages" (
	"id" uuid PRIMARY KEY NOT NULL,
	"change_request_id" uuid NOT NULL,
	"sha256" text NOT NULL,
	"size" bigint NOT NULL,
	"files" integer NOT NULL,
	"evidence_file_ids" jsonb NOT NULL,
	"closed" boolean NOT NULL,
	"made_by" uuid NOT NULL,
	"made_by_name" text NOT NULL,
	"made_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "change"."audit_packages" ADD CONSTRAINT "audit_packages_change_request_id_change_requests_id_fk" FOREIGN KEY ("change_request_id") REFERENCES "change"."change_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_packages_change_request" ON "change"."audit_packages" USING btree ("change_request_id");