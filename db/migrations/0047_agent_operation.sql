CREATE TABLE "ai_work"."assignment_calls" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "ai_work"."assignment_calls_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"assignment_id" uuid NOT NULL,
	"key_id" uuid NOT NULL,
	"tool" text NOT NULL,
	"input" jsonb NOT NULL,
	"outcome" text NOT NULL,
	"message" text NOT NULL,
	"reads" jsonb NOT NULL,
	"wrote" jsonb NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_work"."assignment_keys" (
	"id" uuid PRIMARY KEY NOT NULL,
	"assignment_id" uuid NOT NULL,
	"key_hash" text NOT NULL,
	"made_by" uuid NOT NULL,
	"made_by_name" text NOT NULL,
	"made_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	CONSTRAINT "assignment_keys_key_hash_unique" UNIQUE("key_hash")
);
--> statement-breakpoint
CREATE TABLE "ai_work"."assignment_questions" (
	"assignment_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"question" text NOT NULL,
	"reason" text NOT NULL,
	"asked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"answer" text,
	"answered_by" uuid,
	"answered_by_name" text,
	"answered_at" timestamp with time zone,
	CONSTRAINT "assignment_questions_assignment_id_number_pk" PRIMARY KEY("assignment_id","number")
);
--> statement-breakpoint
CREATE TABLE "ai_work"."assignment_reviews" (
	"assignment_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"decision" text NOT NULL,
	"note" text NOT NULL,
	"decided_by" uuid NOT NULL,
	"decided_by_name" text NOT NULL,
	"decided_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assignment_reviews_assignment_id_number_pk" PRIMARY KEY("assignment_id","number")
);
--> statement-breakpoint
CREATE TABLE "ai_work"."assignments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"objective" text NOT NULL,
	"product_item_id" uuid NOT NULL,
	"first_assessment" text NOT NULL,
	"status" text NOT NULL,
	"requested_by" uuid NOT NULL,
	"requested_by_name" text NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "assignments_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "ai_work"."prepared_decisions" (
	"assignment_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"decision" text NOT NULL,
	"reason" text NOT NULL,
	"reassessment" text NOT NULL,
	"checked_unsourced" boolean NOT NULL,
	"content" jsonb,
	"item_id" uuid,
	"revision_id" uuid,
	"record_id" uuid,
	"decided_by" uuid NOT NULL,
	"decided_by_name" text NOT NULL,
	"decided_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepared_decisions_assignment_id_number_pk" PRIMARY KEY("assignment_id","number")
);
--> statement-breakpoint
CREATE TABLE "ai_work"."prepared_records" (
	"assignment_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"kind" text NOT NULL,
	"target_item_id" uuid,
	"base_revision_id" uuid,
	"base_hash" text,
	"base" jsonb,
	"content" jsonb NOT NULL,
	"claims" jsonb NOT NULL,
	"assumptions" jsonb NOT NULL,
	"sources" jsonb NOT NULL,
	"content_hash" text NOT NULL,
	"replaces" integer,
	"prepared_by_name" text NOT NULL,
	"prepared_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prepared_records_assignment_id_number_pk" PRIMARY KEY("assignment_id","number")
);
--> statement-breakpoint
CREATE TABLE "change"."activity_outcomes" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "change"."activity_outcomes_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"assessment_id" uuid NOT NULL,
	"activity" text NOT NULL,
	"text" text NOT NULL,
	"evidence" text[] NOT NULL,
	"recorded_by" uuid NOT NULL,
	"recorded_by_name" text NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "change"."affected_records" (
	"change_request_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"revision_id" uuid NOT NULL,
	"changes" boolean NOT NULL,
	"note" text NOT NULL,
	CONSTRAINT "affected_records_change_request_id_item_id_pk" PRIMARY KEY("change_request_id","item_id")
);
--> statement-breakpoint
CREATE TABLE "change"."assessments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"change_request_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"answers" jsonb NOT NULL,
	"decisions" jsonb NOT NULL,
	"confirmed" jsonb,
	"hash" text,
	"confirmed_by" uuid,
	"confirmed_by_name" text,
	"confirmed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "change"."draft_documents" (
	"id" uuid PRIMARY KEY NOT NULL,
	"change_request_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"number" integer NOT NULL,
	"sha256" text NOT NULL,
	"size" integer NOT NULL,
	"source_hash" text NOT NULL,
	"sources" jsonb NOT NULL,
	"made_by" uuid,
	"made_by_name" text NOT NULL,
	"made_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "design"."transfers" (
	"revision_id" uuid PRIMARY KEY NOT NULL,
	"product_item_id" uuid NOT NULL,
	"part_item_id" uuid,
	"title" text NOT NULL,
	"manufacturing_documents" text NOT NULL,
	"work_instructions" text NOT NULL,
	"inspection" text NOT NULL,
	"readiness" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "documents"."procedures" (
	"revision_id" uuid PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"number" text NOT NULL,
	"title" text NOT NULL,
	"purpose" text NOT NULL,
	"sections" jsonb NOT NULL,
	"questions" jsonb NOT NULL,
	"activities" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "product"."bom_lines" (
	"revision_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"part_item_id" uuid NOT NULL,
	"quantity" numeric NOT NULL,
	"unit" text NOT NULL,
	"note" text NOT NULL,
	CONSTRAINT "bom_lines_revision_id_position_pk" PRIMARY KEY("revision_id","position")
);
--> statement-breakpoint
CREATE TABLE "product"."boms" (
	"revision_id" uuid PRIMARY KEY NOT NULL,
	"product_item_id" uuid NOT NULL,
	"assembly_item_id" uuid,
	"name" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "change"."change_requests" ALTER COLUMN "submitted_by" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "change"."change_requests" ADD COLUMN "answers_reason" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "change"."change_requests" ADD COLUMN "planned_on" date;--> statement-breakpoint
ALTER TABLE "change"."change_requests" ADD COLUMN "responsible_id" uuid;--> statement-breakpoint
ALTER TABLE "change"."change_requests" ADD COLUMN "prepared_by_name" text;--> statement-breakpoint
ALTER TABLE "change"."change_requests" ADD COLUMN "assignment_id" uuid;--> statement-breakpoint
ALTER TABLE "change"."plans" ADD COLUMN "assessment" jsonb;--> statement-breakpoint
ALTER TABLE "ai_work"."assignment_calls" ADD CONSTRAINT "assignment_calls_assignment_id_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "ai_work"."assignments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_work"."assignment_calls" ADD CONSTRAINT "assignment_calls_key_id_assignment_keys_id_fk" FOREIGN KEY ("key_id") REFERENCES "ai_work"."assignment_keys"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_work"."assignment_keys" ADD CONSTRAINT "assignment_keys_assignment_id_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "ai_work"."assignments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_work"."assignment_questions" ADD CONSTRAINT "assignment_questions_assignment_id_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "ai_work"."assignments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_work"."assignment_reviews" ADD CONSTRAINT "assignment_reviews_assignment_id_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "ai_work"."assignments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_work"."prepared_decisions" ADD CONSTRAINT "prepared_decisions_assignment_id_number_prepared_records_assignment_id_number_fk" FOREIGN KEY ("assignment_id","number") REFERENCES "ai_work"."prepared_records"("assignment_id","number") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_work"."prepared_records" ADD CONSTRAINT "prepared_records_assignment_id_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "ai_work"."assignments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change"."activity_outcomes" ADD CONSTRAINT "activity_outcomes_assessment_id_assessments_id_fk" FOREIGN KEY ("assessment_id") REFERENCES "change"."assessments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change"."affected_records" ADD CONSTRAINT "affected_records_change_request_id_change_requests_id_fk" FOREIGN KEY ("change_request_id") REFERENCES "change"."change_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change"."assessments" ADD CONSTRAINT "assessments_change_request_id_change_requests_id_fk" FOREIGN KEY ("change_request_id") REFERENCES "change"."change_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change"."draft_documents" ADD CONSTRAINT "draft_documents_change_request_id_change_requests_id_fk" FOREIGN KEY ("change_request_id") REFERENCES "change"."change_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product"."bom_lines" ADD CONSTRAINT "bom_lines_revision_id_boms_revision_id_fk" FOREIGN KEY ("revision_id") REFERENCES "product"."boms"("revision_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assignment_calls_assignment" ON "ai_work"."assignment_calls" USING btree ("assignment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "assignment_keys_in_use" ON "ai_work"."assignment_keys" USING btree ("assignment_id") WHERE ended_at is null;--> statement-breakpoint
CREATE INDEX "prepared_decisions_revision" ON "ai_work"."prepared_decisions" USING btree ("revision_id");--> statement-breakpoint
CREATE UNIQUE INDEX "prepared_records_replaces" ON "ai_work"."prepared_records" USING btree ("assignment_id","replaces");--> statement-breakpoint
CREATE INDEX "activity_outcomes_assessment" ON "change"."activity_outcomes" USING btree ("assessment_id");--> statement-breakpoint
CREATE INDEX "affected_records_item" ON "change"."affected_records" USING btree ("item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "assessments_number" ON "change"."assessments" USING btree ("change_request_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "assessments_one_open" ON "change"."assessments" USING btree ("change_request_id") WHERE confirmed_at is null;--> statement-breakpoint
CREATE UNIQUE INDEX "draft_documents_number" ON "change"."draft_documents" USING btree ("change_request_id","kind","number");--> statement-breakpoint
CREATE INDEX "transfers_product" ON "design"."transfers" USING btree ("product_item_id");--> statement-breakpoint
CREATE INDEX "transfers_part" ON "design"."transfers" USING btree ("part_item_id");--> statement-breakpoint
CREATE INDEX "bom_lines_part" ON "product"."bom_lines" USING btree ("part_item_id");--> statement-breakpoint
CREATE INDEX "boms_product" ON "product"."boms" USING btree ("product_item_id");--> statement-breakpoint
CREATE INDEX "boms_assembly" ON "product"."boms" USING btree ("assembly_item_id");--> statement-breakpoint
ALTER TABLE "change"."change_requests" ADD CONSTRAINT "change_requests_assignment_id_unique" UNIQUE("assignment_id");