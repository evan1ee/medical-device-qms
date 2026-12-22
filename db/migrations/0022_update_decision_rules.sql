-- DOC-6: a decision that a released document needs no update is permanent and always has a reason.
alter table documents.update_decisions add foreign key (revision_id) references kernel.item_revisions (id), add check (reason ~ '\S');
create function documents.guard_decision() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from kernel.item_revisions r join documents.documents d on d.revision_id = r.id where r.id = new.revision_id and r.status = 'released') then
    raise exception 'only a released document can be judged as needing no update (DOC-6)';
  end if;
  return new;
end $$;
create trigger guard before insert on documents.update_decisions for each row execute function documents.guard_decision();
create trigger permanent before update or delete on documents.update_decisions for each row execute function kernel.refuse_change();
create constraint trigger require_audit after insert on documents.update_decisions deferrable initially deferred for each row execute function kernel.require_audit();
revoke execute on function documents.guard_decision() from public;
grant select, insert on documents.update_decisions to qms_app;
