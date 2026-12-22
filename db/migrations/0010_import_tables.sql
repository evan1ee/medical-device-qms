CREATE TABLE "kernel"."import_sources" (
	"revision_id" uuid PRIMARY KEY NOT NULL,
	"import_id" uuid NOT NULL,
	"sheet" text NOT NULL,
	"row" integer NOT NULL,
	"old_number" text NOT NULL,
	"scope_item_id" uuid NOT NULL,
	"document" text NOT NULL,
	"document_revision" text NOT NULL,
	"place" text NOT NULL,
	"old_ratings" jsonb,
	"content_hash" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kernel"."imports" (
	"id" uuid PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"file_name" text NOT NULL,
	"size" integer NOT NULL,
	"sha256" text NOT NULL,
	"author_ids" uuid[] NOT NULL,
	"imported_by" uuid NOT NULL,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL,
	"undone_by" uuid,
	"undone_at" timestamp with time zone,
	"undo_reason" text,
	CONSTRAINT "imports_key_unique" UNIQUE("key")
);
--> statement-breakpoint
ALTER TABLE "kernel"."import_sources" ADD CONSTRAINT "import_sources_revision_id_item_revisions_id_fk" FOREIGN KEY ("revision_id") REFERENCES "kernel"."item_revisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kernel"."import_sources" ADD CONSTRAINT "import_sources_import_id_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "kernel"."imports"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kernel"."import_sources" ADD CONSTRAINT "import_sources_scope_item_id_items_id_fk" FOREIGN KEY ("scope_item_id") REFERENCES "kernel"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "import_sources_import" ON "kernel"."import_sources" USING btree ("import_id");