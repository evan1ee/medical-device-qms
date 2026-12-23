CREATE SCHEMA "ai_work";
--> statement-breakpoint
CREATE TABLE "ai_work"."ai_help" (
	"id" uuid PRIMARY KEY NOT NULL,
	"revision_id" uuid NOT NULL,
	"tool" text NOT NULL,
	"use" text NOT NULL,
	"declared_by" uuid NOT NULL,
	"declared_by_name" text NOT NULL,
	"declared_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_work"."decisions" (
	"task_id" uuid NOT NULL,
	"suggestion" integer NOT NULL,
	"decision" text NOT NULL,
	"reason" text NOT NULL,
	"reassessment" text NOT NULL,
	"checked_unsourced" boolean NOT NULL,
	"content" jsonb,
	"item_id" uuid,
	"revision_id" uuid,
	"decided_by" uuid NOT NULL,
	"decided_by_name" text NOT NULL,
	"decided_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "decisions_task_id_suggestion_pk" PRIMARY KEY("task_id","suggestion")
);
--> statement-breakpoint
CREATE TABLE "ai_work"."instructions" (
	"revision_id" uuid PRIMARY KEY NOT NULL,
	"task_type" text NOT NULL,
	"text" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_work"."personal_data_marks" (
	"item_id" uuid PRIMARY KEY NOT NULL,
	"marked_by" uuid NOT NULL,
	"marked_by_name" text NOT NULL,
	"marked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_work"."proposals" (
	"task_id" uuid PRIMARY KEY NOT NULL,
	"submission_key" text NOT NULL,
	"content" jsonb NOT NULL,
	"content_hash" text NOT NULL,
	"received_via" text NOT NULL,
	"received_by" uuid NOT NULL,
	"received_by_name" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_work"."task_records" (
	"task_id" uuid NOT NULL,
	"key" text NOT NULL,
	"item_id" uuid NOT NULL,
	"revision_id" uuid NOT NULL,
	"content_hash" text NOT NULL,
	CONSTRAINT "task_records_task_id_key_pk" PRIMARY KEY("task_id","key")
);
--> statement-breakpoint
CREATE TABLE "ai_work"."tasks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"type" text NOT NULL,
	"status" text NOT NULL,
	"product_item_id" uuid NOT NULL,
	"instructions_revision_id" uuid NOT NULL,
	"snapshot" jsonb NOT NULL,
	"snapshot_hash" text NOT NULL,
	"continues_task_id" uuid,
	"created_by" uuid NOT NULL,
	"created_by_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"issued_by" uuid,
	"issued_by_name" text,
	"issued_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	CONSTRAINT "tasks_key_unique" UNIQUE("key")
);
--> statement-breakpoint
ALTER TABLE "ai_work"."decisions" ADD CONSTRAINT "decisions_task_id_proposals_task_id_fk" FOREIGN KEY ("task_id") REFERENCES "ai_work"."proposals"("task_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_work"."proposals" ADD CONSTRAINT "proposals_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "ai_work"."tasks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_work"."task_records" ADD CONSTRAINT "task_records_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "ai_work"."tasks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_help_revision" ON "ai_work"."ai_help" USING btree ("revision_id");--> statement-breakpoint
CREATE INDEX "decisions_revision" ON "ai_work"."decisions" USING btree ("revision_id");--> statement-breakpoint
CREATE INDEX "task_records_item" ON "ai_work"."task_records" USING btree ("item_id");