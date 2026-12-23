-- AUD-4: what was handed out as the audit package of a change can always be checked against its recorded hash.
alter table change.audit_packages add foreign key (made_by) references access.users (id), add check (sha256 ~ '^[0-9a-f]{64}$'), add check (size > 0 and files > 0), add check (jsonb_typeof(evidence_file_ids) = 'array');
--> statement-breakpoint
create function change.guard_audit_package() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from change.release_decisions d join kernel.item_revisions r on r.id = d.revision_id where d.change_request_id = new.change_request_id and r.released_at is not null)
    and not exists (select 1 from kernel.packages p where p.change_request_id = new.change_request_id and p.status = 'released' and p.kind <> 'change') then raise exception 'only a released change has an audit package'; end if;
  if new.closed and not exists (select 1 from change.closures c where c.change_request_id = new.change_request_id) then raise exception 'this change is not closed'; end if;
  return new;
end $$;
revoke execute on function change.guard_audit_package() from public;
create trigger guard before insert on change.audit_packages for each row execute function change.guard_audit_package();
create trigger permanent before update or delete on change.audit_packages for each row execute function kernel.refuse_change();
create constraint trigger require_audit after insert on change.audit_packages deferrable initially deferred for each row execute function kernel.require_audit();
grant select, insert on change.audit_packages to qms_app;
