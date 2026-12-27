-- Controlled content like every other record. A file names one product and one exact revision of the requirements.
alter table regulatory.companies add foreign key (revision_id) references kernel.item_revisions (id);
alter table regulatory.requirement_lists add foreign key (revision_id) references kernel.item_revisions (id);
alter table regulatory.market_files add foreign key (revision_id) references kernel.item_revisions (id), add foreign key (product_item_id) references kernel.items (id), add foreign key (requirements_revision_id) references kernel.item_revisions (id);
alter table regulatory.market_file_lines add check (applies in ('', 'yes', 'no')), add check (jsonb_typeof(evidence) = 'array');
--> statement-breakpoint
do $$ declare t text; begin
  foreach t in array array['regulatory.companies', 'regulatory.requirement_lists', 'regulatory.requirements', 'regulatory.market_files', 'regulatory.market_file_lines'] loop
    execute format('create trigger guard before insert or update or delete on %s for each row execute function kernel.guard_content(''revision_id'')', t);
    execute format('create constraint trigger require_audit after insert or update or delete on %s deferrable initially deferred for each row execute function kernel.require_audit()', t);
  end loop;
end $$;
--> statement-breakpoint
revoke all on schema regulatory from public;
grant usage on schema regulatory to qms_app;
grant select, insert, update on all tables in schema regulatory to qms_app;
-- The lines of a draft are written anew when it is saved.
grant delete on regulatory.requirements, regulatory.market_file_lines to qms_app;
