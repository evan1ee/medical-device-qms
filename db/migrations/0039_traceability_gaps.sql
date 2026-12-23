CREATE TABLE "ai_work"."gap_solutions" (
	"task_id" uuid NOT NULL,
	"suggestion" integer NOT NULL,
	"note" text NOT NULL,
	"solved_by" uuid NOT NULL,
	"solved_by_name" text NOT NULL,
	"solved_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gap_solutions_task_id_suggestion_pk" PRIMARY KEY("task_id","suggestion")
);
--> statement-breakpoint
ALTER TABLE "ai_work"."gap_solutions" ADD CONSTRAINT "gap_solutions_task_id_suggestion_decisions_task_id_suggestion_fk" FOREIGN KEY ("task_id","suggestion") REFERENCES "ai_work"."decisions"("task_id","suggestion") ON DELETE no action ON UPDATE no action;