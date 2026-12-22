CREATE TABLE "documents"."frozen_documents" (
	"id" uuid PRIMARY KEY NOT NULL,
	"revision_id" uuid NOT NULL,
	"package_id" uuid NOT NULL,
	"sha256" text NOT NULL,
	"size" integer NOT NULL,
	"shown" jsonb NOT NULL,
	"shown_hash" text NOT NULL,
	"made_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "documents"."pinned_revisions" (
	"frozen_id" uuid NOT NULL,
	"revision_id" uuid NOT NULL,
	CONSTRAINT "pinned_revisions_frozen_id_revision_id_pk" PRIMARY KEY("frozen_id","revision_id")
);
--> statement-breakpoint
ALTER TABLE "kernel"."packages" ADD COLUMN "signed_manifest" jsonb;--> statement-breakpoint
ALTER TABLE "documents"."pinned_revisions" ADD CONSTRAINT "pinned_revisions_frozen_id_frozen_documents_id_fk" FOREIGN KEY ("frozen_id") REFERENCES "documents"."frozen_documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "frozen_documents_revision" ON "documents"."frozen_documents" USING btree ("revision_id");--> statement-breakpoint
CREATE INDEX "pinned_revisions_revision" ON "documents"."pinned_revisions" USING btree ("revision_id");