-- Released content is protected in every content table (REL-1), and references name existing items.
do $$
declare t text;
begin
  foreach t in array array['product.products','product.parts','design.user_needs','design.design_inputs','design.design_outputs'] loop
    execute format('alter table %s add foreign key (revision_id) references kernel.item_revisions (id)', t);
    execute format('create trigger guard before insert or update or delete on %s for each row execute function kernel.guard_content(''revision_id'')', t);
    execute format('create constraint trigger require_audit after insert or update or delete on %s deferrable initially deferred for each row execute function kernel.require_audit()', t);
    if t <> 'product.products' then execute format('alter table %s add foreign key (product_item_id) references kernel.items (id)', t); end if;
  end loop;
end $$;
alter table design.design_outputs add foreign key (part_item_id) references kernel.items (id);
--> statement-breakpoint
revoke all on schema product, design from public;
grant usage on schema product, design to qms_app;
grant select, insert, update on all tables in schema product, design to qms_app;
