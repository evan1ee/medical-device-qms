CREATE TABLE "kernel"."nightly_runs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"finished_at" timestamp with time zone DEFAULT now() NOT NULL,
	"jobs" jsonb NOT NULL
);
