-- Released mappings are protected like other content (REL-1). A mapping names an FMEA and one exact Risk Plan revision.
alter table risk.rating_mappings add foreign key (revision_id) references kernel.item_revisions (id), add foreign key (fmea_item_id) references kernel.items (id), add foreign key (risk_plan_revision_id) references kernel.item_revisions (id);
alter table risk.rating_mappings add check (jsonb_typeof(entries) = 'array');
create trigger guard before insert or update or delete on risk.rating_mappings for each row execute function kernel.guard_content('revision_id');
create constraint trigger require_audit after insert or update or delete on risk.rating_mappings deferrable initially deferred for each row execute function kernel.require_audit();
grant select, insert, update on risk.rating_mappings to qms_app;
