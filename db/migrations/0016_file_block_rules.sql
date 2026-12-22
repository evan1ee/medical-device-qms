-- FIL-4: a block is never deleted. It changes only once, when it is lifted with a reason.
alter table kernel.file_blocks add constraint file_blocks_subject check (num_nonnulls(evidence_file_id, import_id) = 1 and finding <> '');
alter table kernel.file_blocks add constraint file_blocks_lifted check (num_nonnulls(lifted_by, lifted_at, lift_reason) in (0, 3) and lift_reason <> '');
alter table kernel.file_checks add constraint file_checks_count check (clean between 0 and files);
create function kernel.guard_file_block() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if new.lifted_at is not null then raise exception 'a block starts active (FIL-4)'; end if;
    return new;
  end if;
  if tg_op = 'DELETE' then raise exception 'blocks are never deleted (FIL-4)'; end if;
  if old.lifted_at is not null or (new.id, new.evidence_file_id, new.import_id, new.finding, new.signatures, new.found_at) is distinct from (old.id, old.evidence_file_id, old.import_id, old.finding, old.signatures, old.found_at) then
    raise exception 'a block can only be lifted, once (FIL-4)';
  end if;
  return new;
end $$;
create trigger guard before insert or update or delete on kernel.file_blocks for each row execute function kernel.guard_file_block();
create trigger permanent before update or delete on kernel.file_checks for each row execute function kernel.refuse_change();
revoke execute on function kernel.guard_file_block() from public;
create constraint trigger require_audit after insert or update or delete on kernel.file_blocks deferrable initially deferred for each row execute function kernel.require_audit();
create constraint trigger require_audit after insert or update or delete on kernel.file_checks deferrable initially deferred for each row execute function kernel.require_audit();
grant select, insert, update on kernel.file_blocks to qms_app;
grant select, insert on kernel.file_checks to qms_app;
