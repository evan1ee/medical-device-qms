CREATE TABLE "product"."batches" (
	"id" uuid PRIMARY KEY NOT NULL,
	"number" text NOT NULL,
	"part_number_id" uuid NOT NULL,
	"produced_on" date NOT NULL,
	"quantity" integer NOT NULL,
	"added_by" uuid NOT NULL,
	"added_by_name" text NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	"withdrawn_reason" text
);
--> statement-breakpoint
ALTER TABLE "product"."batches" ADD CONSTRAINT "batches_part_number_id_part_numbers_id_fk" FOREIGN KEY ("part_number_id") REFERENCES "product"."part_numbers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "batches_number" ON "product"."batches" USING btree ("number");--> statement-breakpoint
CREATE INDEX "batches_part_number" ON "product"."batches" USING btree ("part_number_id");