alter table product.part_numbers add constraint part_numbers_values check (number = btrim(number) and number <> ''
  and type in ('part', 'assembly', 'tool', 'packaging') and origin in ('assigned', 'existing'));
--> statement-breakpoint
-- The numbers of earlier Part records join the register, so that none of them is given out again.
with found as (
  insert into product.part_numbers (id, number, type, description, origin, added_by_name)
  select gen_random_uuid(), x.number, case when x.assembly then 'assembly' else 'part' end, coalesce(nullif(btrim(x.name), ''), x.number), 'existing', 'migration'
  from (
    select distinct on (lower(btrim(p.part_number))) btrim(p.part_number) as number, p.name,
      exists (select 1 from product.boms b where b.assembly_item_id = r.item_id) as assembly
    from product.parts p join kernel.item_revisions r on r.id = p.revision_id
    where btrim(p.part_number) <> ''
    order by lower(btrim(p.part_number)), r.created_at desc
  ) x
  returning id, number, type, description, origin
)
insert into kernel.audit_entries (actor_name, action, object_type, object_id, after)
select 'migration', 'part number added', 'part number', id::text, jsonb_build_object('number', number, 'type', type, 'description', description, 'origin', origin) from found;
--> statement-breakpoint
-- PNR-1: a number is given once. It is never changed or deleted, and an assigned one keeps its type.
create function product.guard_part_number() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'part numbers are never deleted (PNR-1)'; end if;
  if (new.id, new.number, new.origin, new.added_by, new.added_by_name, new.added_at) is distinct from (old.id, old.number, old.origin, old.added_by, old.added_by_name, old.added_at)
    or (old.origin = 'assigned' and new.type <> old.type) then raise exception 'a part number is given once and never changes (PNR-1)'; end if;
  return new;
end $$;
create trigger guard before update or delete on product.part_numbers for each row execute function product.guard_part_number();
create constraint trigger require_audit after insert or update or delete on product.part_numbers deferrable initially deferred for each row execute function kernel.require_audit();
--> statement-breakpoint
revoke execute on function product.guard_part_number() from public;
grant select, insert, update on product.part_numbers to qms_app;
