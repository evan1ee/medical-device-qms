CREATE SCHEMA "kernel";
--> statement-breakpoint
CREATE SCHEMA "access";
--> statement-breakpoint
CREATE TABLE "kernel"."audit_entries" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "kernel"."audit_entries_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"actor_id" uuid,
	"actor_name" text NOT NULL,
	"action" text NOT NULL,
	"object_type" text NOT NULL,
	"object_id" text NOT NULL,
	"before" jsonb,
	"after" jsonb,
	"reason" text
);
--> statement-breakpoint
CREATE TABLE "kernel"."item_revisions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"item_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"status" text NOT NULL,
	"content_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"released_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "kernel"."items" (
	"id" uuid PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"key" text NOT NULL,
	"held_by_package_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "items_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "kernel"."link_assessments" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "kernel"."link_assessments_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"link_id" uuid NOT NULL,
	"upstream_revision_id" uuid NOT NULL,
	"upstream_hash" text NOT NULL,
	"rationale" text NOT NULL,
	"assessed_by" uuid NOT NULL,
	"assessed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kernel"."package_entries" (
	"package_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"revision_id" uuid NOT NULL,
	"action" text NOT NULL,
	"reason" text,
	"added_by" uuid NOT NULL,
	CONSTRAINT "package_entries_package_id_item_id_pk" PRIMARY KEY("package_id","item_id")
);
--> statement-breakpoint
CREATE TABLE "kernel"."packages" (
	"id" uuid PRIMARY KEY NOT NULL,
	"number" integer GENERATED ALWAYS AS IDENTITY (sequence name "kernel"."packages_number_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"kind" text NOT NULL,
	"path" text,
	"title" text NOT NULL,
	"change_request_ref" text,
	"status" text NOT NULL,
	"round" integer DEFAULT 0 NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"released_at" timestamp with time zone,
	CONSTRAINT "packages_number_unique" UNIQUE("number")
);
--> statement-breakpoint
CREATE TABLE "kernel"."revision_authors" (
	"revision_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"first_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "revision_authors_revision_id_user_id_pk" PRIMARY KEY("revision_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "kernel"."signatures" (
	"id" uuid PRIMARY KEY NOT NULL,
	"package_id" uuid NOT NULL,
	"manifest_hash" text NOT NULL,
	"meaning" text NOT NULL,
	"approval_function" text,
	"user_id" uuid NOT NULL,
	"signer_name" text NOT NULL,
	"acting_for_user_id" uuid,
	"acting_for_name" text,
	"signed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kernel"."trace_links" (
	"id" uuid PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"dependent_revision_id" uuid NOT NULL,
	"upstream_item_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "access"."delegations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"approval_function" text NOT NULL,
	"from_user_id" uuid NOT NULL,
	"to_user_id" uuid NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"reason" text NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "access"."identity_confirmations" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"package_id" uuid NOT NULL,
	"manifest_hash" text NOT NULL,
	"meaning" text NOT NULL,
	"approval_function" text,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "access"."roster_entries" (
	"revision_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"approval_function" text NOT NULL,
	"capacity" text NOT NULL,
	CONSTRAINT "roster_entries_revision_id_user_id_approval_function_pk" PRIMARY KEY("revision_id","user_id","approval_function")
);
--> statement-breakpoint
CREATE TABLE "access"."sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "access"."users" (
	"id" uuid PRIMARY KEY NOT NULL,
	"username" text NOT NULL,
	"full_name" text NOT NULL,
	"system_administrator" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"password_hash" text NOT NULL,
	"must_change_password" boolean DEFAULT true NOT NULL,
	"failed_attempts" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_username_unique" UNIQUE("username")
);
--> statement-breakpoint
ALTER TABLE "kernel"."item_revisions" ADD CONSTRAINT "item_revisions_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "kernel"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kernel"."items" ADD CONSTRAINT "items_held_by_package_id_packages_id_fk" FOREIGN KEY ("held_by_package_id") REFERENCES "kernel"."packages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kernel"."link_assessments" ADD CONSTRAINT "link_assessments_upstream_revision_id_item_revisions_id_fk" FOREIGN KEY ("upstream_revision_id") REFERENCES "kernel"."item_revisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kernel"."package_entries" ADD CONSTRAINT "package_entries_package_id_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "kernel"."packages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kernel"."package_entries" ADD CONSTRAINT "package_entries_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "kernel"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kernel"."package_entries" ADD CONSTRAINT "package_entries_revision_id_item_revisions_id_fk" FOREIGN KEY ("revision_id") REFERENCES "kernel"."item_revisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kernel"."revision_authors" ADD CONSTRAINT "revision_authors_revision_id_item_revisions_id_fk" FOREIGN KEY ("revision_id") REFERENCES "kernel"."item_revisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kernel"."signatures" ADD CONSTRAINT "signatures_package_id_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "kernel"."packages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kernel"."trace_links" ADD CONSTRAINT "trace_links_dependent_revision_id_item_revisions_id_fk" FOREIGN KEY ("dependent_revision_id") REFERENCES "kernel"."item_revisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kernel"."trace_links" ADD CONSTRAINT "trace_links_upstream_item_id_items_id_fk" FOREIGN KEY ("upstream_item_id") REFERENCES "kernel"."items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "access"."delegations" ADD CONSTRAINT "delegations_from_user_id_users_id_fk" FOREIGN KEY ("from_user_id") REFERENCES "access"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "access"."delegations" ADD CONSTRAINT "delegations_to_user_id_users_id_fk" FOREIGN KEY ("to_user_id") REFERENCES "access"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "access"."identity_confirmations" ADD CONSTRAINT "identity_confirmations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "access"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "access"."roster_entries" ADD CONSTRAINT "roster_entries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "access"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "access"."sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "access"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_entries_object" ON "kernel"."audit_entries" USING btree ("object_type","object_id");--> statement-breakpoint
CREATE UNIQUE INDEX "item_revisions_number" ON "kernel"."item_revisions" USING btree ("item_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "item_revisions_one_open" ON "kernel"."item_revisions" USING btree ("item_id") WHERE status in ('draft', 'in_review');--> statement-breakpoint
CREATE UNIQUE INDEX "item_revisions_one_released" ON "kernel"."item_revisions" USING btree ("item_id") WHERE status = 'released';--> statement-breakpoint
CREATE INDEX "link_assessments_link" ON "kernel"."link_assessments" USING btree ("link_id");--> statement-breakpoint
CREATE INDEX "signatures_package" ON "kernel"."signatures" USING btree ("package_id");--> statement-breakpoint
CREATE UNIQUE INDEX "trace_links_unique" ON "kernel"."trace_links" USING btree ("dependent_revision_id","type","upstream_item_id");--> statement-breakpoint
CREATE INDEX "trace_links_upstream" ON "kernel"."trace_links" USING btree ("upstream_item_id");--> statement-breakpoint
CREATE INDEX "sessions_user" ON "access"."sessions" USING btree ("user_id");