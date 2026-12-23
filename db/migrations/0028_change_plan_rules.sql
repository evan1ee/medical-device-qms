-- Change Plans are protected like other content (REL-1).
alter table change.plans add foreign key (revision_id) references kernel.item_revisions (id), add check (jsonb_typeof(impacts) = 'array');
create trigger guard before insert or update or delete on change.plans for each row execute function kernel.guard_content('revision_id');
create constraint trigger require_audit after insert or update or delete on change.plans deferrable initially deferred for each row execute function kernel.require_audit();
grant select, insert, update on change.plans to qms_app;
--> statement-breakpoint
-- The Regulatory Lead is appointed in the approver roster.
alter table access.roster_entries drop constraint roster_entries_values;
alter table access.roster_entries add constraint roster_entries_values check (approval_function in ('engineering', 'quality', 'risk', 'regulatory') and capacity in ('approver', 'delegate'));
--> statement-breakpoint
-- As before, and the Change Request of a package can no longer be exchanged.
create or replace function kernel.guard_package() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'packages are never deleted'; end if;
  if old.status in ('released','cancelled') then raise exception 'a % package cannot change', old.status; end if;
  if (new.id, new.number, new.kind, new.path, new.title, new.change_request_ref, new.change_request_id, new.created_by) is distinct from (old.id, old.number, old.kind, old.path, old.title, old.change_request_ref, old.change_request_id, old.created_by) then
    raise exception 'package details cannot change';
  end if;
  if new.status is distinct from old.status and (old.status, new.status) not in (('open','in_review'), ('open','cancelled'), ('in_review','open'), ('in_review','approved'), ('in_review','cancelled'), ('approved','open'), ('approved','released'), ('approved','cancelled')) then
    raise exception 'a package cannot go from % to %', old.status, new.status;
  end if;
  if new.round < old.round or (new.status = 'in_review' and old.status = 'open' and new.round <> old.round + 1) then raise exception 'each submission starts a new review round (SIG-2)'; end if;
  return new;
end $$;
