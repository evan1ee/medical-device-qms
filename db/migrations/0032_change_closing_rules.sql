-- CHG-14: what kind of installation this is was decided at its first setup and never changes.
alter table kernel.installation add check ("only");
create trigger permanent before update or delete on kernel.installation for each row execute function kernel.refuse_change();
create constraint trigger require_audit after insert on kernel.installation deferrable initially deferred for each row execute function kernel.require_audit();
grant select, insert on kernel.installation to qms_app;
--> statement-breakpoint
alter table change.added_actions add foreign key (owner_id) references access.users (id), add foreign key (added_by) references access.users (id), add check (btrim(text) <> '');
alter table change.finished_actions add foreign key (finished_by) references access.users (id), add check (btrim(outcome) <> '');
alter table change.closures add foreign key (closed_by) references access.users (id);
alter table change.plans add check (jsonb_typeof(actions) = 'array');
create function change.guard_plan_owners() returns trigger language plpgsql as $$
begin
  if exists (select 1 from jsonb_array_elements(new.actions) a where a->>'ownerId' <> '' and not exists (select 1 from access.users u where u.id = (a->>'ownerId')::uuid)) then raise exception 'the owner of a follow-up action is not a user'; end if;
  return new;
end $$;
create trigger guard_owners before insert or update on change.plans for each row execute function change.guard_plan_owners();
--> statement-breakpoint
-- CHG-13: actions, outcomes and closings are permanent, and nothing is added to a closed change.
create function change.guard_follow_up() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from change.change_requests r where r.id = new.change_request_id and r.status = 'accepted') then raise exception 'only an accepted change has follow-up actions and a closing (CHG-13)'; end if;
  if exists (select 1 from change.closures c where c.change_request_id = new.change_request_id) then raise exception 'this change is closed (CHG-13)'; end if;
  if tg_table_name = 'closures' and exists (select 1 from change.added_actions a where a.change_request_id = new.change_request_id and not exists (select 1 from change.finished_actions f where f.action_id = a.id)) then raise exception 'a follow-up action is still open (CHG-13)'; end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['added_actions', 'finished_actions', 'closures'] loop
    execute format('create trigger guard before insert on change.%I for each row execute function change.guard_follow_up()', t);
    execute format('create trigger permanent before update or delete on change.%I for each row execute function kernel.refuse_change()', t);
    execute format('create constraint trigger require_audit after insert on change.%I deferrable initially deferred for each row execute function kernel.require_audit()', t);
    execute format('grant select, insert on change.%I to qms_app', t);
  end loop;
end $$;
--> statement-breakpoint
-- As before, and a closed change stays as it is. What a request replays is part of its content.
create or replace function change.guard_request() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'change requests are never deleted'; end if;
  if (new.id, new.key, new.submitted_by, new.submitted_at) is distinct from (old.id, old.key, old.submitted_by, old.submitted_at) then raise exception 'the identity of a change request never changes'; end if;
  if old.status in ('rejected', 'merged') then raise exception '% was already decided', old.key; end if;
  if exists (select 1 from change.closures c where c.change_request_id = old.id) then raise exception '% is closed (CHG-13)', old.key; end if;
  if (new.title, new.description, new.reason, new.origin, new.replay_of, new.questions_revision_id, new.answers, new.minimum_path) is distinct from (old.title, old.description, old.reason, old.origin, old.replay_of, old.questions_revision_id, old.answers, old.minimum_path)
    and (old.status <> 'submitted' or new.status <> 'submitted') then raise exception 'only a request that waits for a decision can be changed'; end if;
  if old.status = 'accepted' and new.status <> 'submitted' then raise exception 'an accepted request can only return to triage'; end if;
  return new;
end $$;
create function change.guard_replay() returns trigger language plpgsql as $$
begin
  if new.replay_of <> '' and not exists (select 1 from kernel.installation i where i.test) then raise exception 'a past change can be replayed only on a test installation (CHG-14)'; end if;
  return new;
end $$;
create trigger guard_replay before insert or update on change.change_requests for each row execute function change.guard_replay();
revoke execute on all functions in schema change from public;
