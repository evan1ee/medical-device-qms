-- Controlled content of drafts only, as for every other record.
alter table product.boms add foreign key (revision_id) references kernel.item_revisions (id), add foreign key (product_item_id) references kernel.items (id), add foreign key (assembly_item_id) references kernel.items (id);
alter table product.bom_lines add foreign key (part_item_id) references kernel.items (id), add check (quantity > 0);
alter table design.transfers add foreign key (revision_id) references kernel.item_revisions (id), add foreign key (product_item_id) references kernel.items (id), add foreign key (part_item_id) references kernel.items (id);
alter table documents.procedures add foreign key (revision_id) references kernel.item_revisions (id), add check (kind in ('qsp', 'wi'));
--> statement-breakpoint
do $$ declare t text; begin
  foreach t in array array['product.boms', 'product.bom_lines', 'design.transfers', 'documents.procedures'] loop
    execute format('create trigger guard before insert or update or delete on %s for each row execute function kernel.guard_content(''revision_id'')', t);
    execute format('create constraint trigger require_audit after insert or update or delete on %s deferrable initially deferred for each row execute function kernel.require_audit()', t);
    execute format('grant select, insert, update on %s to qms_app', t);
  end loop;
end $$;
--> statement-breakpoint
-- The lines of a draft are written anew when it is saved.
grant delete on product.bom_lines to qms_app;
--> statement-breakpoint
-- AIW-1: an agent only prepares a request. It has no submitter until a person takes it over.
do $$ declare c text; begin
  select conname into strict c from pg_constraint where conrelid = 'change.change_requests'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%submitted%' and pg_get_constraintdef(oid) like '%rejected%';
  execute format('alter table change.change_requests drop constraint %I', c);
end $$;
alter table change.change_requests add foreign key (responsible_id) references access.users (id), add foreign key (assignment_id) references ai_work.assignments (id),
  add check (status in ('prepared', 'withdrawn', 'submitted', 'accepted', 'rejected', 'merged')),
  add check ((status in ('prepared', 'withdrawn')) = (submitted_by is null)), add check ((assignment_id is null) = (prepared_by_name is null)), add check (assignment_id is not null or submitted_by is not null);
--> statement-breakpoint
create or replace function change.guard_request() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'change requests are never deleted'; end if;
  if (new.id, new.key, new.prepared_by_name, new.assignment_id) is distinct from (old.id, old.key, old.prepared_by_name, old.assignment_id) then raise exception 'the identity of a change request never changes'; end if;
  if (new.submitted_by, new.submitted_at) is distinct from (old.submitted_by, old.submitted_at) and not (old.status = 'prepared' and new.status = 'submitted') then raise exception 'the identity of a change request never changes'; end if;
  if old.status in ('rejected', 'merged', 'withdrawn') then raise exception '% was already decided', old.key; end if;
  if exists (select 1 from change.closures c where c.change_request_id = old.id) then raise exception '% is closed (CHG-13)', old.key; end if;
  if old.status = 'prepared' and new.status not in ('prepared', 'submitted', 'withdrawn') then raise exception 'a person submits a prepared request before it is decided on (AIW-1)'; end if;
  if old.status <> 'prepared' and new.status in ('prepared', 'withdrawn') then raise exception 'a submitted request stays submitted'; end if;
  if (new.title, new.description, new.reason, new.origin, new.replay_of, new.questions_revision_id, new.answers, new.minimum_path, new.answers_reason, new.planned_on, new.responsible_id)
    is distinct from (old.title, old.description, old.reason, old.origin, old.replay_of, old.questions_revision_id, old.answers, old.minimum_path, old.answers_reason, old.planned_on, old.responsible_id)
    and (old.status not in ('prepared', 'submitted') or new.status not in ('prepared', 'submitted')) then raise exception 'only a request that waits for a decision can be changed'; end if;
  if old.status = 'accepted' and new.status <> 'submitted' then raise exception 'an accepted request can only return to triage'; end if;
  return new;
end $$;
--> statement-breakpoint
alter table change.affected_records add foreign key (item_id) references kernel.items (id), add foreign key (revision_id) references kernel.item_revisions (id), add check (btrim(note) <> '');
create function change.guard_affected() returns trigger language plpgsql as $$
declare r uuid := case when tg_op = 'DELETE' then old.change_request_id else new.change_request_id end;
begin
  if tg_op = 'UPDATE' then raise exception 'affected records are written anew'; end if;
  if not exists (select 1 from change.change_requests c where c.id = r and c.status in ('prepared', 'submitted')) then raise exception 'only a request that waits for a decision can be changed'; end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
create trigger guard before insert or update or delete on change.affected_records for each row execute function change.guard_affected();
--> statement-breakpoint
-- CHG-15: a confirmed assessment is permanent, belongs to a person, and leaves nothing open.
alter table change.assessments add foreign key (confirmed_by) references access.users (id), add check (number > 0),
  add check ((confirmed_at is null) = (confirmed is null) and (confirmed_at is null) = (hash is null) and (confirmed_at is null) = (confirmed_by is null) and (confirmed_at is null) = (confirmed_by_name is null)),
  add check (confirmed is null or (jsonb_array_length(confirmed->'scope') > 0 and not jsonb_path_exists(confirmed, '$.activities[*] ? (@.state != "required" && @.state != "not_applicable")') and not jsonb_path_exists(confirmed, '$.activities[*] ? (@.justification == "")')));
create function change.guard_assessment() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'assessments are never deleted'; end if;
  if old.confirmed_at is not null then raise exception 'a confirmed assessment never changes (CHG-15)'; end if;
  if (new.id, new.change_request_id, new.number) is distinct from (old.id, old.change_request_id, old.number) then raise exception 'the identity of an assessment never changes'; end if;
  return new;
end $$;
create trigger guard before update or delete on change.assessments for each row execute function change.guard_assessment();
--> statement-breakpoint
-- CHG-17: an outcome belongs to an activity that a person confirmed as required.
alter table change.activity_outcomes add foreign key (recorded_by) references access.users (id), add check (btrim(text) <> ''), add check (cardinality(evidence) > 0);
create function change.guard_outcome() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from change.assessments a, jsonb_array_elements(a.confirmed->'activities') x where a.id = new.assessment_id and x->>'id' = new.activity and x->>'state' = 'required') then raise exception 'that activity is not required (CHG-17)'; end if;
  return new;
end $$;
create trigger guard before insert on change.activity_outcomes for each row execute function change.guard_outcome();
create trigger permanent before update or delete on change.activity_outcomes for each row execute function kernel.refuse_change();
--> statement-breakpoint
alter table change.draft_documents add foreign key (made_by) references access.users (id), add check (kind in ('change_record', 'assessment', 'design_control')), add check (number > 0 and size > 0);
create trigger permanent before update or delete on change.draft_documents for each row execute function kernel.refuse_change();
--> statement-breakpoint
do $$ declare t text; begin
  foreach t in array array['affected_records', 'assessments', 'activity_outcomes', 'draft_documents'] loop
    execute format('create constraint trigger require_audit after insert or update or delete on change.%I deferrable initially deferred for each row execute function kernel.require_audit()', t);
    execute format('grant select, insert on change.%I to qms_app', t);
  end loop;
end $$;
grant delete on change.affected_records to qms_app;
grant update on change.assessments to qms_app;
revoke execute on all functions in schema change from public;
--> statement-breakpoint
-- Assignments to agents (ADR-028).
alter table ai_work.assignments add foreign key (product_item_id) references kernel.items (id), add foreign key (requested_by) references access.users (id),
  add check (status in ('requested', 'in_progress', 'awaiting_input', 'ready_for_review', 'approved', 'rejected', 'completed')), add check ((status in ('rejected', 'completed')) = (finished_at is not null)),
  add check (btrim(objective) <> ''), add check (btrim(first_assessment) <> '');
alter table ai_work.assignment_keys add foreign key (made_by) references access.users (id), add check (expires_at = made_at + interval '24 hours');
alter table ai_work.assignment_calls add check (outcome in ('done', 'refused', 'failed')), add check ((outcome = 'done') = (message = '')), add check (outcome = 'done' or wrote = '[]'::jsonb);
alter table ai_work.assignment_questions add foreign key (answered_by) references access.users (id), add check (btrim(question) <> '' and btrim(reason) <> ''),
  add check ((answer is null) = (answered_by is null) and (answer is null) = (answered_at is null) and (answer is null) = (answered_by_name is null)), add check (btrim(answer) <> '');
alter table ai_work.prepared_records add foreign key (target_item_id) references kernel.items (id), add foreign key (base_revision_id) references kernel.item_revisions (id), add foreign key (assignment_id, replaces) references ai_work.prepared_records (assignment_id, number),
  add check ((target_item_id is null) = (base_revision_id is null) and (target_item_id is null) = (base_hash is null) and (target_item_id is null) = (base is null)), add check (replaces < number);
alter table ai_work.prepared_decisions add foreign key (item_id) references kernel.items (id), add foreign key (revision_id) references kernel.item_revisions (id), add foreign key (record_id) references kernel.records (id), add foreign key (decided_by) references access.users (id),
  add check (decision in ('accepted', 'edited', 'rejected')), add check ((decision = 'rejected') = (btrim(reason) <> '')), add check ((decision = 'rejected') = (content is null)),
  add check ((item_id is null) = (revision_id is null)), add check ((decision = 'rejected') = (item_id is null and record_id is null));
alter table ai_work.assignment_reviews add foreign key (decided_by) references access.users (id), add check (decision in ('returned', 'approved', 'rejected', 'completed')), add check (decision in ('approved', 'completed') or btrim(note) <> '');
--> statement-breakpoint
create function ai_work.guard_assignment() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'assignments are never deleted'; end if;
  if (new.id, new.key, new.objective, new.product_item_id, new.first_assessment, new.requested_by, new.requested_by_name, new.requested_at)
    is distinct from (old.id, old.key, old.objective, old.product_item_id, old.first_assessment, old.requested_by, old.requested_by_name, old.requested_at) then raise exception 'what was asked for never changes'; end if;
  if old.status in ('rejected', 'completed') then raise exception '% is finished', old.key; end if;
  if new.status = 'completed' and old.status <> 'approved' then raise exception 'a person approves an assignment before it is completed (AIW-1)'; end if;
  if new.status = 'approved' and old.status <> 'ready_for_review' then raise exception 'an assignment is reviewed before it is approved (AIW-1)'; end if;
  if new.status in ('approved', 'rejected', 'completed') and not exists (select 1 from ai_work.assignment_reviews r where r.assignment_id = new.id and r.decision = new.status and r.xmin = pg_current_xact_id()::xid) then raise exception 'only a person ends a review (AIW-1)'; end if;
  return new;
end $$;
create trigger guard before update or delete on ai_work.assignments for each row execute function ai_work.guard_assignment();
create function ai_work.guard_assignment_key() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'keys are never deleted'; end if;
  if tg_op = 'INSERT' then
    if not exists (select 1 from ai_work.assignments a where a.id = new.assignment_id and a.status not in ('rejected', 'completed')) then raise exception 'a finished assignment gets no key'; end if;
    return new;
  end if;
  if old.ended_at is not null or new.ended_at is null or (new.id, new.assignment_id, new.key_hash, new.made_by, new.made_by_name, new.made_at, new.expires_at) is distinct from (old.id, old.assignment_id, old.key_hash, old.made_by, old.made_by_name, old.made_at, old.expires_at) then raise exception 'a key can only be ended'; end if;
  return new;
end $$;
create trigger guard before insert or update or delete on ai_work.assignment_keys for each row execute function ai_work.guard_assignment_key();
create function ai_work.guard_question() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'questions are never deleted'; end if;
  if old.answer is not null or (new.assignment_id, new.number, new.question, new.reason, new.asked_at) is distinct from (old.assignment_id, old.number, old.question, old.reason, old.asked_at) then raise exception 'a question can only be answered once'; end if;
  return new;
end $$;
create trigger guard before update or delete on ai_work.assignment_questions for each row execute function ai_work.guard_question();
create function ai_work.guard_prepared_decision() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from ai_work.assignments a where a.id = new.assignment_id and a.status not in ('rejected', 'completed')) then raise exception 'this assignment is finished'; end if;
  if exists (select 1 from ai_work.prepared_records p where p.assignment_id = new.assignment_id and p.replaces = new.number) then raise exception 'this prepared record was replaced'; end if;
  if new.decision <> 'rejected' and not new.checked_unsourced and exists (select 1 from ai_work.prepared_records p, jsonb_array_elements(p.claims) c where p.assignment_id = new.assignment_id and p.number = new.number and c->'source' = 'null'::jsonb) then raise exception 'statements without a source must be checked (AIW-6)'; end if;
  return new;
end $$;
create trigger guard before insert on ai_work.prepared_decisions for each row execute function ai_work.guard_prepared_decision();
--> statement-breakpoint
do $$ declare t text; begin
  foreach t in array array['assignment_calls', 'prepared_records', 'prepared_decisions', 'assignment_reviews'] loop
    execute format('create trigger permanent before update or delete on ai_work.%I for each row execute function kernel.refuse_change()', t);
  end loop;
  foreach t in array array['assignments', 'assignment_keys', 'assignment_calls', 'assignment_questions', 'prepared_records', 'prepared_decisions', 'assignment_reviews'] loop
    execute format('create constraint trigger require_audit after insert or update or delete on ai_work.%I deferrable initially deferred for each row execute function kernel.require_audit()', t);
    execute format('grant select, insert on ai_work.%I to qms_app', t);
  end loop;
end $$;
grant update on ai_work.assignments, ai_work.assignment_keys, ai_work.assignment_questions to qms_app;
revoke execute on all functions in schema ai_work from public;
