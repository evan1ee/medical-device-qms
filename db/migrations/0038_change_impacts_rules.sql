-- A second kind of task: further impacts of a change.
alter table ai_work.instructions drop constraint instructions_task_type_check, add check (task_type in ('draft_design_inputs', 'propose_change_impacts'));
alter table ai_work.tasks drop constraint tasks_type_check, add check (type in ('draft_design_inputs', 'propose_change_impacts')),
  add foreign key (change_request_id) references change.change_requests (id),
  add check ((type = 'draft_design_inputs') = (product_item_id is not null)), add check ((type = 'propose_change_impacts') = (change_request_id is not null)),
  -- AIW-5: the person's own assessment is part of the task.
  add constraint first_assessment check (type <> 'propose_change_impacts' or coalesce(jsonb_array_length(snapshot->'firstAssessment'->'decided') > 0, false));
--> statement-breakpoint
create or replace function ai_work.guard_task() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'agent tasks are never deleted'; end if;
  if (new.id, new.key, new.type, new.product_item_id, new.change_request_id, new.instructions_revision_id, new.snapshot, new.snapshot_hash, new.continues_task_id, new.created_by, new.created_by_name, new.created_at)
    is distinct from (old.id, old.key, old.type, old.product_item_id, old.change_request_id, old.instructions_revision_id, old.snapshot, old.snapshot_hash, old.continues_task_id, old.created_by, old.created_by_name, old.created_at) then raise exception 'the content of a task never changes (AIW-3)'; end if;
  if (old.status, new.status) not in (('ready', 'issued'), ('ready', 'cancelled'), ('issued', 'proposed'), ('issued', 'reviewed'), ('issued', 'cancelled'), ('proposed', 'reviewed')) then raise exception 'a task cannot go from % to %', old.status, new.status; end if;
  if old.issued_at is not null and (new.issued_by, new.issued_by_name, new.issued_at) is distinct from (old.issued_by, old.issued_by_name, old.issued_at) then raise exception 'who issued a task never changes'; end if;
  if new.status in ('proposed', 'reviewed') and not exists (select 1 from ai_work.proposals p where p.task_id = new.id) then raise exception 'this task has no proposal'; end if;
  if new.status = 'reviewed' and (select count(*) from ai_work.decisions d where d.task_id = new.id) <> (select jsonb_array_length(p.content->'suggestions') from ai_work.proposals p where p.task_id = new.id) then raise exception 'a suggestion is not decided yet'; end if;
  return new;
end $$;
