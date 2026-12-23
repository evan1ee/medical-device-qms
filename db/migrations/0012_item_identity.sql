-- IMP-3: a system number is given once and never replaced, for example by an old number from an import.
create function kernel.guard_item() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'items are never deleted (REL-6)'; end if;
  if (new.id, new.type, new.key, new.created_at) is distinct from (old.id, old.type, old.key, old.created_at) then raise exception 'the identity of an item cannot change (IMP-3)'; end if;
  return new;
end $$;
create trigger guard before update or delete on kernel.items for each row execute function kernel.guard_item();
revoke execute on function kernel.guard_item() from public;
