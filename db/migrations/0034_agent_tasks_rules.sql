-- Task instructions and declared AI help are protected like other content (REL-1).
alter table ai_work.instructions add foreign key (revision_id) references kernel.item_revisions (id), add check (task_type in ('draft_design_inputs'));
create trigger guard before insert or update or delete on ai_work.instructions for each row execute function kernel.guard_content('revision_id');
alter table ai_work.ai_help add foreign key (revision_id) references kernel.item_revisions (id), add foreign key (declared_by) references access.users (id), add check (btrim(tool) <> '' and btrim(use) <> '');
create trigger guard before insert or update or delete on ai_work.ai_help for each row execute function kernel.guard_content('revision_id');
alter table ai_work.personal_data_marks add foreign key (item_id) references kernel.items (id), add foreign key (marked_by) references access.users (id);
--> statement-breakpoint
alter table ai_work.tasks add foreign key (product_item_id) references kernel.items (id), add foreign key (instructions_revision_id) references kernel.item_revisions (id), add foreign key (continues_task_id) references ai_work.tasks (id),
  add foreign key (created_by) references access.users (id), add foreign key (issued_by) references access.users (id),
  add check (type in ('draft_design_inputs')), add check (status in ('ready', 'issued', 'proposed', 'reviewed', 'cancelled')),
  add check ((issued_by is null) = (issued_at is null) and (issued_by is null) = (issued_by_name is null)), add check (status in ('ready', 'cancelled') or issued_at is not null), add check ((status in ('reviewed', 'cancelled')) = (finished_at is not null));
alter table ai_work.task_records add foreign key (item_id) references kernel.items (id), add foreign key (revision_id) references kernel.item_revisions (id);
alter table ai_work.proposals add foreign key (received_by) references access.users (id), add check (received_via in ('file'));
alter table ai_work.decisions add foreign key (item_id) references kernel.items (id), add foreign key (revision_id) references kernel.item_revisions (id), add foreign key (decided_by) references access.users (id),
  add check (decision in ('accepted', 'edited', 'rejected')), add check ((decision = 'rejected') = (btrim(reason) <> '')),
  add check ((decision = 'rejected') = (revision_id is null)), add check ((decision = 'rejected') = (content is null)), add check ((item_id is null) = (revision_id is null));
--> statement-breakpoint
-- AIW-3: what a task contains never changes, and records are added only while it is being made.
create function ai_work.guard_task() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'agent tasks are never deleted'; end if;
  if (new.id, new.key, new.type, new.product_item_id, new.instructions_revision_id, new.snapshot, new.snapshot_hash, new.continues_task_id, new.created_by, new.created_by_name, new.created_at)
    is distinct from (old.id, old.key, old.type, old.product_item_id, old.instructions_revision_id, old.snapshot, old.snapshot_hash, old.continues_task_id, old.created_by, old.created_by_name, old.created_at) then raise exception 'the content of a task never changes (AIW-3)'; end if;
  if (old.status, new.status) not in (('ready', 'issued'), ('ready', 'cancelled'), ('issued', 'proposed'), ('issued', 'reviewed'), ('issued', 'cancelled'), ('proposed', 'reviewed')) then raise exception 'a task cannot go from % to %', old.status, new.status; end if;
  if old.issued_at is not null and (new.issued_by, new.issued_by_name, new.issued_at) is distinct from (old.issued_by, old.issued_by_name, old.issued_at) then raise exception 'who issued a task never changes'; end if;
  if new.status in ('proposed', 'reviewed') and not exists (select 1 from ai_work.proposals p where p.task_id = new.id) then raise exception 'this task has no proposal'; end if;
  if new.status = 'reviewed' and (select count(*) from ai_work.decisions d where d.task_id = new.id) <> (select jsonb_array_length(p.content->'suggestions') from ai_work.proposals p where p.task_id = new.id) then raise exception 'a suggestion is not decided yet'; end if;
  return new;
end $$;
create trigger guard before update or delete on ai_work.tasks for each row execute function ai_work.guard_task();
create function ai_work.guard_task_record() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from ai_work.tasks t where t.id = new.task_id and t.status = 'ready' and t.xmin = pg_current_xact_id()::xid) then raise exception 'the content of a task never changes (AIW-3)'; end if;
  return new;
end $$;
create trigger guard before insert on ai_work.task_records for each row execute function ai_work.guard_task_record();
--> statement-breakpoint
create function ai_work.guard_proposal() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from ai_work.tasks t where t.id = new.task_id and t.status = 'issued') then raise exception 'only an issued task can receive a proposal'; end if;
  return new;
end $$;
create trigger guard before insert on ai_work.proposals for each row execute function ai_work.guard_proposal();
create function ai_work.guard_decision() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from ai_work.tasks t join ai_work.proposals p on p.task_id = t.id where t.id = new.task_id and t.status = 'proposed' and new.suggestion between 1 and jsonb_array_length(p.content->'suggestions')) then raise exception 'there is no such suggestion to decide'; end if;
  -- AIW-1: only into a draft.
  if new.revision_id is not null and not exists (select 1 from kernel.item_revisions r where r.id = new.revision_id and r.item_id = new.item_id and r.status = 'draft') then raise exception 'a suggestion can be accepted only into a draft (AIW-1)'; end if;
  -- AIW-6: what has no source was checked by the person.
  if new.decision <> 'rejected' and not new.checked_unsourced and exists (select 1 from ai_work.proposals p, jsonb_array_elements(p.content->'suggestions'->(new.suggestion - 1)->'claims') c where p.task_id = new.task_id and c->'source' = 'null'::jsonb) then raise exception 'a suggestion without a source needs a check (AIW-6)'; end if;
  return new;
end $$;
create trigger guard before insert on ai_work.decisions for each row execute function ai_work.guard_decision();
--> statement-breakpoint
do $$
declare t text;
begin
  foreach t in array array['task_records', 'proposals', 'decisions'] loop
    execute format('create trigger permanent before update or delete on ai_work.%I for each row execute function kernel.refuse_change()', t);
  end loop;
  foreach t in array array['instructions', 'ai_help', 'personal_data_marks', 'tasks', 'task_records', 'proposals', 'decisions'] loop
    execute format('create constraint trigger require_audit after insert or update or delete on ai_work.%I deferrable initially deferred for each row execute function kernel.require_audit()', t);
  end loop;
end $$;
--> statement-breakpoint
revoke all on schema ai_work from public;
revoke execute on all functions in schema ai_work from public;
grant usage on schema ai_work to qms_app;
grant select, insert on all tables in schema ai_work to qms_app;
grant update on ai_work.instructions, ai_work.tasks to qms_app;
grant delete on ai_work.ai_help, ai_work.personal_data_marks to qms_app;
