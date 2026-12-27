CREATE TABLE "access"."work_roles" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text NOT NULL,
	"given_by" uuid,
	"given_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_by" uuid,
	"ended_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "access"."work_roles" ADD CONSTRAINT "work_roles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "access"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "access"."work_roles" ADD CONSTRAINT "work_roles_given_by_users_id_fk" FOREIGN KEY ("given_by") REFERENCES "access"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "access"."work_roles" ADD CONSTRAINT "work_roles_ended_by_users_id_fk" FOREIGN KEY ("ended_by") REFERENCES "access"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "work_roles_held" ON "access"."work_roles" USING btree ("user_id","role") WHERE ended_at is null;