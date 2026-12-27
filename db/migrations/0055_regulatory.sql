CREATE SCHEMA "regulatory";
--> statement-breakpoint
CREATE TABLE "regulatory"."companies" (
	"revision_id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"address" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "regulatory"."market_file_lines" (
	"revision_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"code" text NOT NULL,
	"applies" text NOT NULL,
	"note" text NOT NULL,
	"evidence" jsonb NOT NULL,
	CONSTRAINT "market_file_lines_revision_id_position_pk" PRIMARY KEY("revision_id","position")
);
--> statement-breakpoint
CREATE TABLE "regulatory"."market_files" (
	"revision_id" uuid PRIMARY KEY NOT NULL,
	"product_item_id" uuid NOT NULL,
	"market" text NOT NULL,
	"requirements_revision_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "regulatory"."requirement_lists" (
	"revision_id" uuid PRIMARY KEY NOT NULL,
	"market" text NOT NULL,
	"checked_against" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "regulatory"."requirements" (
	"revision_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"code" text NOT NULL,
	"title" text NOT NULL,
	"citation" text NOT NULL,
	"topic" text NOT NULL,
	"shows" text NOT NULL,
	"classes" text[] NOT NULL,
	"routes" text[] NOT NULL,
	CONSTRAINT "requirements_revision_id_position_pk" PRIMARY KEY("revision_id","position")
);
--> statement-breakpoint
ALTER TABLE "regulatory"."market_file_lines" ADD CONSTRAINT "market_file_lines_revision_id_market_files_revision_id_fk" FOREIGN KEY ("revision_id") REFERENCES "regulatory"."market_files"("revision_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "regulatory"."requirements" ADD CONSTRAINT "requirements_revision_id_requirement_lists_revision_id_fk" FOREIGN KEY ("revision_id") REFERENCES "regulatory"."requirement_lists"("revision_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "market_files_product" ON "regulatory"."market_files" USING btree ("product_item_id");