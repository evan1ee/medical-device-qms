CREATE TABLE "access"."account_checks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"checked_by" uuid NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"accounts" jsonb NOT NULL,
	"note" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "access"."app_codes" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"set_up_key_hash" text,
	"set_up_key_expires_at" timestamp with time zone,
	"set_up_token_hash" text,
	"secret" text,
	"confirmed_at" timestamp with time zone,
	"last_step" bigint
);
--> statement-breakpoint
ALTER TABLE "access"."users" ADD COLUMN "paused_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "access"."account_checks" ADD CONSTRAINT "account_checks_checked_by_users_id_fk" FOREIGN KEY ("checked_by") REFERENCES "access"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "access"."app_codes" ADD CONSTRAINT "app_codes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "access"."users"("id") ON DELETE no action ON UPDATE no action;