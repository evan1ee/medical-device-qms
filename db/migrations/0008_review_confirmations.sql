CREATE TABLE "design"."review_confirmations" (
	"review_id" uuid NOT NULL,
	"revision_id" uuid NOT NULL,
	"content_hash" text NOT NULL,
	"rationale" text NOT NULL,
	"confirmed_by" uuid NOT NULL,
	"confirmed_by_name" text NOT NULL,
	"confirmed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "review_confirmations_review_id_revision_id_content_hash_pk" PRIMARY KEY("review_id","revision_id","content_hash")
);
