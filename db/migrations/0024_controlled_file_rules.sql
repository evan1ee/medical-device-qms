-- Controlled files are protected like other content (REL-1).
alter table documents.controlled_files add foreign key (revision_id) references kernel.item_revisions (id), add foreign key (product_item_id) references kernel.items (id),
  add foreign key (file_id) references kernel.evidence_files (id), add check (source in ('supplier', 'external', 'own'));
create trigger guard before insert or update or delete on documents.controlled_files for each row execute function kernel.guard_content('revision_id');
create constraint trigger require_audit after insert or update or delete on documents.controlled_files deferrable initially deferred for each row execute function kernel.require_audit();
grant select, insert, update on documents.controlled_files to qms_app;
-- Only CAD files may be larger than 25 MB, and none is larger than 100 MB (ADR-021).
alter table kernel.evidence_files add check (kind in ('cad', 'pdf', 'other')), add check (size <= case when kind = 'cad' then 104857600 else 26214400 end);
