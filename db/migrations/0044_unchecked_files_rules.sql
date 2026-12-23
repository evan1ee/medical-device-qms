-- FIL-1: a file stored without a malware check stays marked until a check gives a clear result. The mark is never removed, only ended, once.
alter table kernel.unchecked_files add constraint unchecked_files_subject check (num_nonnulls(evidence_file_id, import_id) = 1);
alter table kernel.unchecked_files add constraint unchecked_files_ended check (num_nonnulls(checked_at, signatures) in (0, 2) and signatures <> '');
create function kernel.guard_unchecked_file() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if new.checked_at is not null then raise exception 'a mark starts without a check (FIL-1)'; end if;
    return new;
  end if;
  if tg_op = 'DELETE' then raise exception 'the mark of an unchecked file is never deleted (FIL-1)'; end if;
  if old.checked_at is not null or new.checked_at is null or (new.id, new.evidence_file_id, new.import_id) is distinct from (old.id, old.evidence_file_id, old.import_id) then
    raise exception 'the mark of an unchecked file only ends, once (FIL-1)';
  end if;
  return new;
end $$;
create trigger guard before insert or update or delete on kernel.unchecked_files for each row execute function kernel.guard_unchecked_file();
revoke execute on function kernel.guard_unchecked_file() from public;
create constraint trigger require_audit after insert or update or delete on kernel.unchecked_files deferrable initially deferred for each row execute function kernel.require_audit();
grant select, insert, update on kernel.unchecked_files to qms_app;
