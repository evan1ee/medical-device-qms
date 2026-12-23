-- IMP-2: the source of an imported record is written once, while the record is a draft, and never changes.
alter table kernel.import_sources add constraint import_sources_complete check (old_number <> '' and document <> '' and document_revision <> '' and place <> '' and "row" > 1);
create trigger guard before insert on kernel.import_sources for each row execute function kernel.guard_content('revision_id');
create trigger permanent before update or delete on kernel.import_sources for each row execute function kernel.refuse_change();
--> statement-breakpoint

-- An import can be undone once. Nothing else about it changes.
alter table kernel.imports add constraint imports_undone check (num_nonnulls(undone_by, undone_at, undo_reason) in (0, 3) and undo_reason <> '');
create function kernel.guard_import() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'imports are never deleted'; end if;
  if old.undone_at is not null or (new.id, new.key, new.file_name, new.size, new.sha256, new.author_ids, new.imported_by, new.imported_at) is distinct from (old.id, old.key, old.file_name, old.size, old.sha256, old.author_ids, old.imported_by, old.imported_at) then
    raise exception 'an import cannot change (IMP-2)';
  end if;
  if exists (select 1 from kernel.import_sources s join kernel.item_revisions r on r.id = s.revision_id where s.import_id = new.id and r.status <> 'discarded') then
    raise exception 'an import is undone only together with all its drafts (IMP-1)';
  end if;
  return new;
end $$;
create trigger guard before update or delete on kernel.imports for each row execute function kernel.guard_import();
revoke execute on function kernel.guard_import() from public;
create constraint trigger require_audit after insert or update or delete on kernel.imports deferrable initially deferred for each row execute function kernel.require_audit();
create constraint trigger require_audit after insert or update or delete on kernel.import_sources deferrable initially deferred for each row execute function kernel.require_audit();
grant select, insert, update on kernel.imports to qms_app;
grant select, insert on kernel.import_sources to qms_app;
