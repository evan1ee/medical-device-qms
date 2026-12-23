-- Released templates and documents are protected like other content (REL-1). A document names one exact template revision.
alter table documents.templates add foreign key (revision_id) references kernel.item_revisions (id), add check (jsonb_typeof(blocks) = 'array');
alter table documents.documents add foreign key (revision_id) references kernel.item_revisions (id), add foreign key (product_item_id) references kernel.items (id),
  add foreign key (template_revision_id) references kernel.item_revisions (id), add check (jsonb_typeof(texts) = 'array');
do $$
declare t text;
begin
  foreach t in array array['documents.templates','documents.documents'] loop
    execute format('create trigger guard before insert or update or delete on %s for each row execute function kernel.guard_content(''revision_id'')', t);
    execute format('create constraint trigger require_audit after insert or update or delete on %s deferrable initially deferred for each row execute function kernel.require_audit()', t);
  end loop;
end $$;
revoke all on schema documents from public;
grant usage on schema documents to qms_app;
grant select, insert, update on all tables in schema documents to qms_app;
