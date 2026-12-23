-- REL-4: what a document shows is fixed while it is submitted and never changes afterwards.
alter table documents.frozen_documents add foreign key (revision_id) references kernel.item_revisions (id), add foreign key (package_id) references kernel.packages (id);
alter table documents.pinned_revisions add foreign key (revision_id) references kernel.item_revisions (id);
create trigger guard before insert on documents.frozen_documents for each row execute function kernel.guard_content('revision_id');
create function documents.guard_pin() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from documents.frozen_documents f join kernel.item_revisions r on r.id = f.revision_id where f.id = new.frozen_id and r.status = 'draft') then
    raise exception 'the records a document shows are pinned only while it is submitted (REL-4)';
  end if;
  return new;
end $$;
create trigger guard before insert on documents.pinned_revisions for each row execute function documents.guard_pin();
do $$
declare t text;
begin
  foreach t in array array['documents.frozen_documents','documents.pinned_revisions'] loop
    execute format('create trigger permanent before update or delete on %s for each row execute function kernel.refuse_change()', t);
    execute format('create constraint trigger require_audit after insert on %s deferrable initially deferred for each row execute function kernel.require_audit()', t);
  end loop;
end $$;
revoke execute on function documents.guard_pin() from public;
grant select, insert on documents.frozen_documents, documents.pinned_revisions to qms_app;
