-- AIW-9: no agent work on an installation for official records.
create function ai_work.require_test_installation() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from kernel.installation i where i.test) then raise exception 'agents work only on a test installation (AIW-9)'; end if;
  return new;
end $$;
--> statement-breakpoint
do $$ declare t text; begin
  foreach t in array array['tasks', 'task_keys', 'assignments', 'assignment_keys'] loop
    execute format('create trigger agents_allowed before insert on ai_work.%I for each row execute function ai_work.require_test_installation()', t);
  end loop;
end $$;
revoke execute on all functions in schema ai_work from public;
