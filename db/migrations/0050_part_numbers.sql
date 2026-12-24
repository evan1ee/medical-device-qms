CREATE TABLE "product"."part_numbers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"number" text NOT NULL,
	"type" text NOT NULL,
	"description" text NOT NULL,
	"origin" text NOT NULL,
	"added_by" uuid,
	"added_by_name" text NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	"withdrawn_reason" text
);
--> statement-breakpoint
CREATE UNIQUE INDEX "part_numbers_number" ON "product"."part_numbers" USING btree (lower("number"));