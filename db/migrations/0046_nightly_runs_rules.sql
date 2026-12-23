create trigger permanent before update or delete on kernel.nightly_runs for each row execute function kernel.refuse_change();
--> statement-breakpoint
create constraint trigger require_audit after insert or update or delete on kernel.nightly_runs deferrable initially deferred for each row execute function kernel.require_audit();
--> statement-breakpoint
grant select, insert on kernel.nightly_runs to qms_app;
--> statement-breakpoint
-- BKP-1: the backup only reads. What it may read is set after every migration (migrate.ts in the kernel).
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'qms_backup') then create role qms_backup nologin; end if;
end $$;
