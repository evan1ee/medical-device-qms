alter table product.batches add constraint batches_values check (number = to_char(produced_on, 'YYYYMMDD') || '-' || split_part(number, '-', 2)
  and split_part(number, '-', 2) ~ '^\d{3,9}$' and quantity > 0);
--> statement-breakpoint
-- BAT-1: a number is given once. The number, the part number and the day never change, and a batch is never deleted.
create function product.guard_batch() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'batches are never deleted (BAT-1)'; end if;
  if (new.id, new.number, new.part_number_id, new.produced_on, new.added_by, new.added_by_name, new.added_at)
    is distinct from (old.id, old.number, old.part_number_id, old.produced_on, old.added_by, old.added_by_name, old.added_at)
    then raise exception 'a batch number is given once and never changes (BAT-1)'; end if;
  return new;
end $$;
create trigger guard before update or delete on product.batches for each row execute function product.guard_batch();
create constraint trigger require_audit after insert or update or delete on product.batches deferrable initially deferred for each row execute function kernel.require_audit();
--> statement-breakpoint
revoke execute on function product.guard_batch() from public;
grant select, insert, update on product.batches to qms_app;
