CREATE SCHEMA "verification";
--> statement-breakpoint
CREATE TABLE "kernel"."evidence_assessments" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "kernel"."evidence_assessments_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"link_id" uuid NOT NULL,
	"evidence_hash" text NOT NULL,
	"rationale" text NOT NULL,
	"assessed_by" uuid NOT NULL,
	"assessed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kernel"."evidence_files" (
	"id" uuid PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"origin" text NOT NULL,
	"size" integer NOT NULL,
	"sha256" text NOT NULL,
	"replaces_file_id" uuid,
	"replacement_reason" text,
	"uploaded_by" uuid NOT NULL,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "evidence_files_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "kernel"."evidence_links" (
	"id" uuid PRIMARY KEY NOT NULL,
	"dependent_revision_id" uuid NOT NULL,
	"record_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kernel"."evidence_set_entries" (
	"set_id" uuid NOT NULL,
	"record_id" uuid NOT NULL,
	"evidence_hash" text NOT NULL,
	CONSTRAINT "evidence_set_entries_set_id_record_id_pk" PRIMARY KEY("set_id","record_id")
);
--> statement-breakpoint
CREATE TABLE "kernel"."evidence_sets" (
	"id" uuid PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"title" text NOT NULL,
	"status" text NOT NULL,
	"manifest_hash" text NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone,
	"return_reason" text,
	CONSTRAINT "evidence_sets_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "kernel"."record_versions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"record_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"status" text NOT NULL,
	"content_hash" text NOT NULL,
	"correction_reason" text,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "kernel"."records" (
	"id" uuid PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"key" text NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	CONSTRAINT "records_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "design"."closed_actions" (
	"review_id" uuid NOT NULL,
	"action_id" uuid NOT NULL,
	"outcome" text NOT NULL,
	"closed_by" uuid NOT NULL,
	"closed_by_name" text NOT NULL,
	"closed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "closed_actions_review_id_action_id_pk" PRIMARY KEY("review_id","action_id")
);
--> statement-breakpoint
CREATE TABLE "design"."reviews" (
	"version_id" uuid PRIMARY KEY NOT NULL,
	"product_item_id" uuid NOT NULL,
	"title" text NOT NULL,
	"held_on" date,
	"scope" text NOT NULL,
	"reviewed" jsonb NOT NULL,
	"participants" jsonb NOT NULL,
	"guests" text NOT NULL,
	"decisions" text NOT NULL,
	"actions" jsonb NOT NULL,
	"file_ids" uuid[] NOT NULL
);
--> statement-breakpoint
CREATE TABLE "risk"."control_conclusions" (
	"revision_id" uuid PRIMARY KEY NOT NULL,
	"aspect" text NOT NULL,
	"result" text NOT NULL,
	"rationale" text NOT NULL,
	"file_ids" uuid[] NOT NULL
);
--> statement-breakpoint
CREATE TABLE "risk"."risk_evaluations" (
	"revision_id" uuid PRIMARY KEY NOT NULL,
	"product_item_id" uuid NOT NULL,
	"result" text NOT NULL,
	"rationale" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "verification"."deviations" (
	"version_id" uuid PRIMARY KEY NOT NULL,
	"test_id" uuid NOT NULL,
	"covers" text[] NOT NULL,
	"description" text NOT NULL,
	"assessment" text NOT NULL,
	"disposition" text NOT NULL,
	"file_ids" uuid[] NOT NULL
);
--> statement-breakpoint
CREATE TABLE "verification"."protocols" (
	"revision_id" uuid PRIMARY KEY NOT NULL,
	"product_item_id" uuid NOT NULL,
	"title" text NOT NULL,
	"purpose" text NOT NULL,
	"method" text NOT NULL,
	"sample_size" integer,
	"sample_rationale" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "verification"."tests" (
	"version_id" uuid PRIMARY KEY NOT NULL,
	"protocol_item_id" uuid NOT NULL,
	"protocol_revision_id" uuid NOT NULL,
	"protocol_label" text NOT NULL,
	"checks" jsonb NOT NULL,
	"output_item_id" uuid NOT NULL,
	"output_revision_id" uuid NOT NULL,
	"output_label" text NOT NULL,
	"output_hash" text NOT NULL,
	"retest_of_id" uuid,
	"tester_id" uuid NOT NULL,
	"tested_on" date,
	"samples" text NOT NULL,
	"equipment" jsonb NOT NULL,
	"results" jsonb NOT NULL,
	"changed_failures" text[] NOT NULL,
	"notes" text NOT NULL,
	"file_ids" uuid[] NOT NULL
);
--> statement-breakpoint
ALTER TABLE "access"."identity_confirmations" RENAME COLUMN "package_id" TO "subject_id";--> statement-breakpoint
ALTER TABLE "kernel"."signatures" ALTER COLUMN "package_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "kernel"."signatures" ADD COLUMN "record_version_id" uuid;--> statement-breakpoint
ALTER TABLE "kernel"."signatures" ADD COLUMN "evidence_set_id" uuid;--> statement-breakpoint
ALTER TABLE "kernel"."evidence_files" ADD CONSTRAINT "evidence_files_replaces_file_id_evidence_files_id_fk" FOREIGN KEY ("replaces_file_id") REFERENCES "kernel"."evidence_files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kernel"."evidence_links" ADD CONSTRAINT "evidence_links_dependent_revision_id_item_revisions_id_fk" FOREIGN KEY ("dependent_revision_id") REFERENCES "kernel"."item_revisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kernel"."evidence_links" ADD CONSTRAINT "evidence_links_record_id_records_id_fk" FOREIGN KEY ("record_id") REFERENCES "kernel"."records"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kernel"."evidence_set_entries" ADD CONSTRAINT "evidence_set_entries_set_id_evidence_sets_id_fk" FOREIGN KEY ("set_id") REFERENCES "kernel"."evidence_sets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kernel"."evidence_set_entries" ADD CONSTRAINT "evidence_set_entries_record_id_records_id_fk" FOREIGN KEY ("record_id") REFERENCES "kernel"."records"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kernel"."record_versions" ADD CONSTRAINT "record_versions_record_id_records_id_fk" FOREIGN KEY ("record_id") REFERENCES "kernel"."records"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "evidence_assessments_link" ON "kernel"."evidence_assessments" USING btree ("link_id");--> statement-breakpoint
CREATE UNIQUE INDEX "evidence_links_unique" ON "kernel"."evidence_links" USING btree ("dependent_revision_id","record_id");--> statement-breakpoint
CREATE INDEX "evidence_links_record" ON "kernel"."evidence_links" USING btree ("record_id");--> statement-breakpoint
CREATE INDEX "evidence_set_entries_record" ON "kernel"."evidence_set_entries" USING btree ("record_id");--> statement-breakpoint
CREATE UNIQUE INDEX "record_versions_number" ON "kernel"."record_versions" USING btree ("record_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "record_versions_one_open" ON "kernel"."record_versions" USING btree ("record_id") WHERE status = 'open';--> statement-breakpoint
CREATE INDEX "reviews_product" ON "design"."reviews" USING btree ("product_item_id");--> statement-breakpoint
CREATE INDEX "risk_evaluations_product" ON "risk"."risk_evaluations" USING btree ("product_item_id");--> statement-breakpoint
CREATE INDEX "deviations_test" ON "verification"."deviations" USING btree ("test_id");--> statement-breakpoint
CREATE INDEX "protocols_product" ON "verification"."protocols" USING btree ("product_item_id");--> statement-breakpoint
CREATE INDEX "tests_protocol" ON "verification"."tests" USING btree ("protocol_item_id");--> statement-breakpoint
ALTER TABLE "kernel"."signatures" ADD CONSTRAINT "signatures_record_version_id_record_versions_id_fk" FOREIGN KEY ("record_version_id") REFERENCES "kernel"."record_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kernel"."signatures" ADD CONSTRAINT "signatures_evidence_set_id_evidence_sets_id_fk" FOREIGN KEY ("evidence_set_id") REFERENCES "kernel"."evidence_sets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "signatures_record_version" ON "kernel"."signatures" USING btree ("record_version_id");--> statement-breakpoint
CREATE INDEX "signatures_evidence_set" ON "kernel"."signatures" USING btree ("evidence_set_id");