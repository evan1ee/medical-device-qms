CREATE TABLE "kernel"."unchecked_files" (
	"id" uuid PRIMARY KEY NOT NULL,
	"evidence_file_id" uuid,
	"import_id" uuid,
	"checked_at" timestamp with time zone,
	"signatures" text
);
--> statement-breakpoint
ALTER TABLE "kernel"."file_checks" ADD COLUMN "scanned" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "kernel"."unchecked_files" ADD CONSTRAINT "unchecked_files_evidence_file_id_evidence_files_id_fk" FOREIGN KEY ("evidence_file_id") REFERENCES "kernel"."evidence_files"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kernel"."unchecked_files" ADD CONSTRAINT "unchecked_files_import_id_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "kernel"."imports"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "unchecked_files_evidence" ON "kernel"."unchecked_files" USING btree ("evidence_file_id");--> statement-breakpoint
CREATE UNIQUE INDEX "unchecked_files_import" ON "kernel"."unchecked_files" USING btree ("import_id");