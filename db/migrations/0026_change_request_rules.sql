-- Classification questions are protected like other content (REL-1).
alter table change.question_sets add foreign key (revision_id) references kernel.item_revisions (id), add check (jsonb_typeof(major) = 'array');
create trigger guard before insert or update or delete on change.question_sets for each row execute function kernel.guard_content('revision_id');
create constraint trigger require_audit after insert or update or delete on change.question_sets deferrable initially deferred for each row execute function kernel.require_audit();
--> statement-breakpoint
alter table change.change_requests add foreign key (questions_revision_id) references kernel.item_revisions (id),
  add check (status in ('submitted', 'accepted', 'rejected', 'merged')),
  add check (minimum_path in ('settings', 'administrative', 'minor', 'major')),
  add check ((status = 'accepted') = (path is not null)), add check ((status = 'merged') = (merged_into_id is not null)), add check (merged_into_id <> id);
create constraint trigger require_audit after insert or update or delete on change.change_requests deferrable initially deferred for each row execute function kernel.require_audit();
create constraint trigger require_audit after insert or update or delete on change.triage_decisions deferrable initially deferred for each row execute function kernel.require_audit();
create trigger permanent before update or delete on change.triage_decisions for each row execute function kernel.refuse_change();
--> statement-breakpoint
-- A request changes only while it waits for a decision. Rejected and merged requests are final.
create function change.guard_request() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'change requests are never deleted'; end if;
  if (new.id, new.key, new.submitted_by, new.submitted_at) is distinct from (old.id, old.key, old.submitted_by, old.submitted_at) then raise exception 'the identity of a change request never changes'; end if;
  if old.status in ('rejected', 'merged') then raise exception '% was already decided', old.key; end if;
  if (new.title, new.description, new.reason, new.origin, new.questions_revision_id, new.answers, new.minimum_path) is distinct from (old.title, old.description, old.reason, old.origin, old.questions_revision_id, old.answers, old.minimum_path)
    and (old.status <> 'submitted' or new.status <> 'submitted') then raise exception 'only a request that waits for a decision can be changed'; end if;
  if old.status = 'accepted' and new.status <> 'submitted' then raise exception 'an accepted request can only return to triage'; end if;
  return new;
end $$;
create trigger guard before update or delete on change.change_requests for each row execute function change.guard_request();
--> statement-breakpoint
-- CHG-2: never below the minimum. CHG-6: never by the submitter.
alter table change.triage_decisions add check (decision in ('accepted', 'rejected', 'merged', 'returned')),
  add check (decision = 'accepted' or btrim(reason) <> ''), add check ((decision = 'accepted') = (path is not null)), add check ((decision = 'merged') = (merged_into_id is not null)),
  add constraint "CHG-2" check (decision <> 'accepted' or coalesce(case minimum_path when 'settings' then path = 'settings' when 'administrative' then path in ('administrative', 'minor', 'major') when 'minor' then path in ('minor', 'major') when 'major' then path = 'major' end, false));
create function change.guard_decision() returns trigger language plpgsql as $$
begin
  if new.decision <> 'returned' and exists (select 1 from change.change_requests r where r.id = new.change_request_id and r.submitted_by = new.decided_by) then raise exception 'the submitter cannot decide on a change request (CHG-6)'; end if;
  return new;
end $$;
create trigger guard before insert on change.triage_decisions for each row execute function change.guard_decision();
--> statement-breakpoint
revoke all on schema change from public;
revoke execute on all functions in schema change from public;
grant usage on schema change to qms_app;
grant select, insert, update on change.question_sets, change.change_requests to qms_app;
grant select, insert on change.triage_decisions to qms_app;
