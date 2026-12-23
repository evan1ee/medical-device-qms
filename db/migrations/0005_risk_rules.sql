-- Released content is protected in every content table (REL-1), and references name existing items.
do $$
declare t text;
begin
  foreach t in array array['risk.risk_plans','risk.hazards','risk.fmeas','risk.risk_controls','risk.fmea_lines'] loop
    execute format('alter table %s add foreign key (revision_id) references kernel.item_revisions (id)', t);
    execute format('create trigger guard before insert or update or delete on %s for each row execute function kernel.guard_content(''revision_id'')', t);
    execute format('create constraint trigger require_audit after insert or update or delete on %s deferrable initially deferred for each row execute function kernel.require_audit()', t);
    if t <> 'risk.fmea_lines' then execute format('alter table %s add foreign key (product_item_id) references kernel.items (id)', t); end if;
  end loop;
end $$;
alter table risk.fmea_lines add foreign key (fmea_item_id) references kernel.items (id), add foreign key (hazard_item_id) references kernel.items (id);
alter table risk.fmea_lines add check (trigger_type in ('failure','use_error','normal_use') and classification in ('safety','quality_only'));
alter table risk.hazards add check (applicability in ('applies','not_applicable'));
alter table risk.fmeas add check (type in ('design','process','use'));
alter table risk.risk_controls add check (type in ('design','protective','information') and new_hazards in ('','none','found'));
--> statement-breakpoint
revoke all on schema risk from public;
grant usage on schema risk to qms_app;
grant select, insert, update on all tables in schema risk to qms_app;
