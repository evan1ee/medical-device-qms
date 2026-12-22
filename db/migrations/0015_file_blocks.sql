CREATE TABLE "kernel"."file_blocks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"evidence_file_id" uuid,
	"import_id" uuid,
	"finding" text NOT NULL,
	"signatures" text NOT NULL,
	"found_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lifted_by" uuid,
	"lifted_at" timestamp with time zone,
	"lift_reason" text
);
--> statement-breakpoint
CREATE TABLE "kernel"."file_checks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"files" integer NOT NULL,
	"clean" integer NOT NULL,
	"problems" text[] NOT NULL
);
--> statement-breakpoint
ALTER TABLE "kernel"."file_blocks" ADD CONSTRAINT "file_blocks_evidence_file_id_evidence_files_id_fk" FOREIGN KEY ("evidence_file_id") REFERENCES "kernel"."evidence_files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kernel"."file_blocks" ADD CONSTRAINT "file_blocks_import_id_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "kernel"."imports"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "file_blocks_evidence_finding" ON "kernel"."file_blocks" USING btree ("evidence_file_id","finding");--> statement-breakpoint
CREATE UNIQUE INDEX "file_blocks_import_finding" ON "kernel"."file_blocks" USING btree ("import_id","finding");