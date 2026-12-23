-- A third kind of task: possible gaps in the traceability of one product.
alter table ai_work.instructions drop constraint instructions_task_type_check, add check (task_type in ('draft_design_inputs', 'propose_change_impacts', 'check_traceability'));
alter table ai_work.tasks drop constraint tasks_type_check, add check (type in ('draft_design_inputs', 'propose_change_impacts', 'check_traceability')),
  drop constraint tasks_check3, add constraint about_a_product check ((type <> 'propose_change_impacts') = (product_item_id is not null));
-- Both now depend on the kind of task, so guard_decision checks them.
alter table ai_work.decisions drop constraint decisions_check, drop constraint decisions_check1;
alter table ai_work.gap_solutions add foreign key (solved_by) references access.users (id), add check (btrim(note) <> '');
--> statement-breakpoint
create or replace function ai_work.guard_decision() returns trigger language plpgsql as $$
declare gap boolean := exists (select 1 from ai_work.tasks t where t.id = new.task_id and t.type = 'check_traceability');
begin
  if not exists (select 1 from ai_work.tasks t join ai_work.proposals p on p.task_id = t.id where t.id = new.task_id and t.status = 'proposed' and new.suggestion between 1 and jsonb_array_length(p.content->'suggestions')) then raise exception 'there is no such suggestion to decide'; end if;
  -- A gap goes onto a list and changes no record. Every decision about one needs a reason.
  if gap and (new.revision_id is not null or btrim(new.reason) = '') then raise exception 'a possible gap is decided with a reason and changes no record'; end if;
  if not gap and ((new.decision = 'rejected') <> (btrim(new.reason) <> '') or (new.decision = 'rejected') <> (new.revision_id is null)) then raise exception 'a rejection needs a reason, and an accepted suggestion the draft it went into'; end if;
  -- AIW-1: only into a draft.
  if new.revision_id is not null and not exists (select 1 from kernel.item_revisions r where r.id = new.revision_id and r.item_id = new.item_id and r.status = 'draft') then raise exception 'a suggestion can be accepted only into a draft (AIW-1)'; end if;
  -- AIW-6: what has no source was checked by the person.
  if new.decision <> 'rejected' and not new.checked_unsourced and exists (select 1 from ai_work.proposals p, jsonb_array_elements(p.content->'suggestions'->(new.suggestion - 1)->'claims') c where p.task_id = new.task_id and c->'source' = 'null'::jsonb) then raise exception 'a suggestion without a source needs a check (AIW-6)'; end if;
  return new;
end $$;
create function ai_work.guard_gap_solution() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from ai_work.decisions d join ai_work.tasks t on t.id = d.task_id where d.task_id = new.task_id and d.suggestion = new.suggestion and d.decision <> 'rejected' and t.type = 'check_traceability') then raise exception 'only an accepted gap can be solved'; end if;
  return new;
end $$;
revoke execute on function ai_work.guard_gap_solution() from public;
create trigger guard before insert on ai_work.gap_solutions for each row execute function ai_work.guard_gap_solution();
create trigger permanent before update or delete on ai_work.gap_solutions for each row execute function kernel.refuse_change();
create constraint trigger require_audit after insert or update or delete on ai_work.gap_solutions deferrable initially deferred for each row execute function kernel.require_audit();
grant select, insert on ai_work.gap_solutions to qms_app;
