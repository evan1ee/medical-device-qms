-- A key opens one issued task for 24 hours. It can only end, never be extended or moved to another task.
alter table ai_work.task_keys add foreign key (made_by) references access.users (id), add check (expires_at = made_at + interval '24 hours');
create function ai_work.guard_key() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if not exists (select 1 from ai_work.tasks t where t.id = new.task_id and t.status = 'issued') then raise exception 'only an issued task can have a key (AIW-3)'; end if;
    return new;
  end if;
  if tg_op = 'DELETE' or old.ended_at is not null or new.ended_at is null or (to_jsonb(new) - 'ended_at') is distinct from (to_jsonb(old) - 'ended_at') then raise exception 'a task key can only end'; end if;
  return new;
end $$;
create trigger guard before insert or update or delete on ai_work.task_keys for each row execute function ai_work.guard_key();
create constraint trigger require_audit after insert or update or delete on ai_work.task_keys deferrable initially deferred for each row execute function kernel.require_audit();
--> statement-breakpoint
alter table ai_work.proposals drop constraint proposals_received_via_check, add check (received_via in ('file', 'mcp')), add check ((received_via = 'mcp') = (received_by is null));
create or replace function ai_work.guard_proposal() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from ai_work.tasks t where t.id = new.task_id and t.status = 'issued') then raise exception 'only an issued task can receive a proposal'; end if;
  if new.received_via = 'mcp' and not exists (select 1 from ai_work.task_keys k where k.task_id = new.task_id and k.ended_at is null and k.expires_at > now()) then raise exception 'an agent needs a valid key'; end if;
  return new;
end $$;
--> statement-breakpoint
revoke execute on all functions in schema ai_work from public;
grant select, insert, update on ai_work.task_keys to qms_app;
