-- Rules that must hold even if application code is wrong. Rule IDs are defined in docs/invariants.md.

alter table kernel.item_revisions add constraint item_revisions_status check (status in ('draft','in_review','released','superseded','withdrawn','discarded'));
alter table kernel.packages add constraint packages_kind check (kind in ('baseline','administrative','settings','change'));
alter table kernel.packages add constraint packages_status check (status in ('open','in_review','approved','released','cancelled'));
alter table kernel.packages add constraint packages_path check ((kind = 'change') = (path is not null) and (path is null or path in ('minor','major')));
alter table kernel.package_entries add constraint package_entries_action check (action = 'release' or (action = 'withdraw' and reason is not null));
alter table kernel.signatures add constraint signatures_meaning check (meaning in ('authored','reviewed','approved') and (meaning = 'approved') = (approval_function is not null));
create unique index signatures_one_per_function on kernel.signatures (package_id, manifest_hash, approval_function) where meaning = 'approved';
alter table access.roster_entries add constraint roster_entries_values check (approval_function in ('engineering','quality','risk') and capacity in ('approver','delegate'));
alter table access.roster_entries add constraint roster_entries_revision foreign key (revision_id) references kernel.item_revisions (id);
alter table access.delegations add constraint delegations_period check (ends_at > starts_at and ends_at <= starts_at + interval '30 days' and from_user_id <> to_user_id);
--> statement-breakpoint

-- REL-1, REL-3, REL-6: revisions follow fixed steps, never lose content and are never deleted.
create function kernel.guard_revision() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'revisions are never deleted (REL-6)'; end if;
  if (new.id, new.item_id, new.number, new.created_at) is distinct from (old.id, old.item_id, old.number, old.created_at) then
    raise exception 'the identity of a revision cannot change (REL-1)';
  end if;
  if new.content_hash is distinct from old.content_hash and not (old.status = 'draft' and new.status = 'draft') then
    raise exception 'only a draft can change (REL-1)';
  end if;
  if new.status is distinct from old.status then
    if (old.status, new.status) not in (('draft','in_review'), ('draft','discarded'), ('in_review','draft'), ('in_review','released'), ('released','superseded'), ('released','withdrawn'), ('draft','released')) then
      raise exception 'a revision cannot go from % to %', old.status, new.status;
    end if;
    if new.status in ('released', 'withdrawn') and not exists (
      select 1 from kernel.package_entries e join kernel.packages p on p.id = e.package_id where e.revision_id = new.id and p.status = 'approved'
    ) and exists (select 1 from kernel.item_revisions where released_at is not null) then
      raise exception 'a revision is released or withdrawn only through an approved package (REL-3)';
    end if;
    if old.status = 'draft' and new.status = 'released' and exists (select 1 from kernel.item_revisions where released_at is not null) then
      raise exception 'a draft must be reviewed before release (REL-3)';
    end if;
  end if;
  if new.released_at is distinct from old.released_at and not (old.released_at is null and new.status = 'released' and old.status <> 'released') then
    raise exception 'the release time cannot change (REL-1)';
  end if;
  return new;
end $$;
create trigger guard before update or delete on kernel.item_revisions for each row execute function kernel.guard_revision();
--> statement-breakpoint

create function kernel.guard_new_revision() returns trigger language plpgsql as $$
begin
  if new.status <> 'draft' or new.released_at is not null then raise exception 'a revision starts as a draft'; end if;
  return new;
end $$;
create trigger guard_new before insert on kernel.item_revisions for each row execute function kernel.guard_new_revision();
--> statement-breakpoint

-- REL-1 for content. Every context attaches this to each table that holds controlled content.
-- Argument: the column with the revision id.
create function kernel.guard_content() returns trigger language plpgsql as $$
declare rev uuid; state text;
begin
  foreach rev in array array[
    case when tg_op <> 'INSERT' then (to_jsonb(old) ->> tg_argv[0])::uuid end,
    case when tg_op <> 'DELETE' then (to_jsonb(new) ->> tg_argv[0])::uuid end]
  loop
    continue when rev is null;
    select status into state from kernel.item_revisions where id = rev;
    if state is distinct from 'draft' then raise exception 'content can change only while its revision is a draft (REL-1)'; end if;
  end loop;
  return coalesce(new, old);
end $$;
create trigger guard before insert or update or delete on kernel.trace_links for each row execute function kernel.guard_content('dependent_revision_id');
create trigger guard before insert or update or delete on kernel.revision_authors for each row execute function kernel.guard_content('revision_id');
create trigger guard before insert or update or delete on access.roster_entries for each row execute function kernel.guard_content('revision_id');
--> statement-breakpoint

create function kernel.guard_package() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'packages are never deleted'; end if;
  if old.status in ('released','cancelled') then raise exception 'a % package cannot change', old.status; end if;
  if (new.id, new.number, new.kind, new.path, new.title, new.change_request_ref, new.created_by) is distinct from (old.id, old.number, old.kind, old.path, old.title, old.change_request_ref, old.created_by) then
    raise exception 'package details cannot change';
  end if;
  if new.status is distinct from old.status and (old.status, new.status) not in (('open','in_review'), ('open','cancelled'), ('in_review','open'), ('in_review','approved'), ('in_review','cancelled'), ('approved','open'), ('approved','released'), ('approved','cancelled')) then
    raise exception 'a package cannot go from % to %', old.status, new.status;
  end if;
  if new.round < old.round or (new.status = 'in_review' and old.status = 'open' and new.round <> old.round + 1) then raise exception 'each submission starts a new review round (SIG-2)'; end if;
  return new;
end $$;
create trigger guard before update or delete on kernel.packages for each row execute function kernel.guard_package();
--> statement-breakpoint

create function kernel.guard_package_entry() returns trigger language plpgsql as $$
begin
  if exists (select 1 from kernel.packages where id in (new.package_id, old.package_id) and status <> 'open') then
    raise exception 'the content of a package can change only while it is open (SIG-2)';
  end if;
  return coalesce(new, old);
end $$;
create trigger guard before insert or update or delete on kernel.package_entries for each row execute function kernel.guard_package_entry();
--> statement-breakpoint

create function kernel.refuse_change() returns trigger language plpgsql as $$
begin raise exception '% is permanent', tg_table_name; end $$;
create trigger permanent before update or delete on kernel.signatures for each row execute function kernel.refuse_change();
create trigger permanent before update or delete on kernel.link_assessments for each row execute function kernel.refuse_change();
create trigger permanent before update or delete on kernel.audit_entries for each row execute function kernel.refuse_change();
--> statement-breakpoint

-- AUD-1: a transaction that changes controlled data cannot commit without an audit entry.
create function kernel.note_audit() returns trigger language plpgsql as $$
begin perform set_config('qms.audited_transaction', pg_current_xact_id()::text, true); return new; end $$;
create trigger note after insert on kernel.audit_entries for each row execute function kernel.note_audit();

create function kernel.require_audit() returns trigger language plpgsql as $$
begin
  if current_setting('qms.audited_transaction', true) is distinct from pg_current_xact_id()::text then
    raise exception 'a change to % needs an audit entry in the same transaction (AUD-1)', tg_table_name;
  end if;
  return null;
end $$;
--> statement-breakpoint
do $$
declare t text;
begin
  foreach t in array array['kernel.items','kernel.item_revisions','kernel.packages','kernel.package_entries','kernel.signatures','kernel.trace_links','kernel.link_assessments','access.roster_entries','access.delegations'] loop
    execute format('create constraint trigger require_audit after insert or update or delete on %s deferrable initially deferred for each row execute function kernel.require_audit()', t);
  end loop;
end $$;
-- Counting failed sign-ins is not a controlled change; everything else about a user is.
create constraint trigger require_audit after insert or delete or update of username, full_name, system_administrator, active, password_hash, must_change_password on access.users
  deferrable initially deferred for each row execute function kernel.require_audit();
--> statement-breakpoint

-- AUD-2: the application and the sealing job get only what they need. Login accounts are created by the operator and granted these roles.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'qms_app') then create role qms_app nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'qms_sealer') then create role qms_sealer nologin; end if;
end $$;
revoke all on schema kernel, access from public;
revoke execute on all functions in schema kernel from public;
grant usage on schema kernel, access to qms_app;
grant select, insert on all tables in schema kernel, access to qms_app;
grant update on kernel.items, kernel.item_revisions, kernel.packages, access.users, access.sessions, access.identity_confirmations, access.delegations to qms_app;
grant delete on kernel.package_entries, kernel.trace_links, access.roster_entries to qms_app;
grant usage on schema kernel to qms_sealer;
grant select, maintain on kernel.audit_entries to qms_sealer; -- "maintain" allows the lock that makes the seal safe
