-- Quality records, evidence and their signatures. Rule IDs are defined in docs/invariants.md.

alter table kernel.record_versions add constraint record_versions_status check (status in ('open','complete') and (status = 'complete') = (completed_at is not null));
alter table kernel.record_versions add constraint record_versions_reason check (number = 1 or correction_reason is not null);
alter table kernel.records add constraint records_cancelled check ((cancelled_at is null) = (cancel_reason is null));
alter table kernel.evidence_files add constraint evidence_files_replacement check ((replaces_file_id is null) = (replacement_reason is null) and size > 0);
alter table kernel.evidence_sets add constraint evidence_sets_status check (status in ('in_review','approved','returned') and (status = 'returned') = (return_reason is not null));
alter table kernel.evidence_assessments add constraint evidence_assessments_rationale check (rationale <> '');
-- SIG-1: one subject and a meaning that fits it.
alter table kernel.signatures drop constraint signatures_meaning;
alter table kernel.signatures add constraint signatures_subject check (num_nonnulls(package_id, record_version_id, evidence_set_id) = 1);
alter table kernel.signatures add constraint signatures_meaning check (
  (meaning = 'approved') = (approval_function is not null) and case
    when package_id is not null then meaning in ('authored','reviewed','approved')
    when evidence_set_id is not null then meaning = 'approved'
    else meaning in ('performed','closed','participated') end);
create unique index signatures_one_per_evidence_function on kernel.signatures (evidence_set_id, manifest_hash, approval_function) where evidence_set_id is not null;
create unique index signatures_one_per_record_signer on kernel.signatures (record_version_id, manifest_hash, user_id) where record_version_id is not null;
alter table risk.control_conclusions add check (aspect in ('implemented','effective') and result in ('','yes','no'));
alter table risk.risk_evaluations add check (result in ('','acceptable','not_acceptable'));
alter table verification.protocols add check (purpose in ('verification','validation') and (sample_size is null or sample_size > 0));
alter table verification.deviations add check (disposition in ('','results_valid','retest','design_change'));
--> statement-breakpoint

-- REL-5: a completed version never changes, and nothing is deleted.
create function kernel.guard_record() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'records are never deleted (REL-5)'; end if;
  if (new.id, new.type, new.key, new.created_by, new.created_at) is distinct from (old.id, old.type, old.key, old.created_by, old.created_at) or old.cancelled_at is not null then
    raise exception 'the identity of a record cannot change (REL-5)';
  end if;
  if exists (select 1 from kernel.record_versions where record_id = new.id and status = 'complete') then raise exception 'a completed record cannot be cancelled (REL-5)'; end if;
  return new;
end $$;
create trigger guard before update or delete on kernel.records for each row execute function kernel.guard_record();

create function kernel.guard_record_version() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'open' or new.completed_at is not null then raise exception 'a record version starts open'; end if;
    return new;
  end if;
  if tg_op = 'DELETE' then raise exception 'records are never deleted (REL-5)'; end if;
  if old.status <> 'open' then raise exception 'a completed record version cannot change (REL-5)'; end if;
  if (new.id, new.record_id, new.number, new.correction_reason, new.created_by, new.created_at) is distinct from (old.id, old.record_id, old.number, old.correction_reason, old.created_by, old.created_at) then
    raise exception 'the identity of a record version cannot change (REL-5)';
  end if;
  if new.status = 'complete' and (new.content_hash <> old.content_hash or not exists (select 1 from kernel.signatures where record_version_id = new.id and manifest_hash = new.content_hash)) then
    raise exception 'a record is completed only by a signature on its exact content (SIG-1)';
  end if;
  return new;
end $$;
create trigger guard before insert or update or delete on kernel.record_versions for each row execute function kernel.guard_record_version();
--> statement-breakpoint

-- Every context attaches this to each table that holds the content of a quality record.
create function kernel.guard_record_content() returns trigger language plpgsql as $$
declare v uuid;
begin
  foreach v in array array[case when tg_op <> 'INSERT' then old.version_id end, case when tg_op <> 'DELETE' then new.version_id end] loop
    if v is not null and not exists (select 1 from kernel.record_versions rv join kernel.records r on r.id = rv.record_id where rv.id = v and rv.status = 'open' and r.cancelled_at is null) then
      raise exception 'a completed or cancelled record cannot change (REL-5)';
    end if;
  end loop;
  return coalesce(new, old);
end $$;
create function kernel.guard_evidence_set() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'evidence approvals are never deleted'; end if;
  if old.status <> 'in_review' or (new.id, new.key, new.title, new.manifest_hash, new.created_by, new.created_at) is distinct from (old.id, old.key, old.title, old.manifest_hash, old.created_by, old.created_at) then
    raise exception 'an evidence approval cannot change (SIG-2)';
  end if;
  if new.status = 'approved' and (select count(distinct user_id) from kernel.signatures where evidence_set_id = new.id and manifest_hash = new.manifest_hash) < 2 then
    raise exception 'evidence needs the approval of two people (IND-4)';
  end if;
  return new;
end $$;
create trigger guard before update or delete on kernel.evidence_sets for each row execute function kernel.guard_evidence_set();
create function kernel.guard_evidence_entry() returns trigger language plpgsql as $$
begin
  if tg_op <> 'INSERT' or exists (select 1 from kernel.signatures where evidence_set_id = new.set_id) or not exists (select 1 from kernel.evidence_sets where id = new.set_id and status = 'in_review') then
    raise exception 'the content of an evidence approval cannot change (SIG-2)';
  end if;
  return new;
end $$;
create trigger guard before insert or update or delete on kernel.evidence_set_entries for each row execute function kernel.guard_evidence_entry();
create trigger guard before insert or update or delete on kernel.evidence_links for each row execute function kernel.guard_content('dependent_revision_id');
create trigger permanent before update or delete on kernel.evidence_files for each row execute function kernel.refuse_change();
create trigger permanent before update or delete on kernel.evidence_assessments for each row execute function kernel.refuse_change();
create trigger permanent before update or delete on design.closed_actions for each row execute function kernel.refuse_change();
revoke execute on all functions in schema kernel from public;
--> statement-breakpoint

do $$
declare t text;
begin
  foreach t in array array['kernel.records','kernel.record_versions','kernel.evidence_files','kernel.evidence_sets','kernel.evidence_set_entries','kernel.evidence_links','kernel.evidence_assessments','design.closed_actions',
    'design.reviews','verification.tests','verification.deviations','verification.protocols','risk.control_conclusions','risk.risk_evaluations'] loop
    execute format('create constraint trigger require_audit after insert or update or delete on %s deferrable initially deferred for each row execute function kernel.require_audit()', t);
  end loop;
  foreach t in array array['verification.protocols','risk.control_conclusions','risk.risk_evaluations'] loop
    execute format('alter table %s add foreign key (revision_id) references kernel.item_revisions (id)', t);
    execute format('create trigger guard before insert or update or delete on %s for each row execute function kernel.guard_content(''revision_id'')', t);
  end loop;
  foreach t in array array['design.reviews','verification.tests','verification.deviations'] loop
    execute format('alter table %s add foreign key (version_id) references kernel.record_versions (id)', t);
    execute format('create trigger guard before insert or update or delete on %s for each row execute function kernel.guard_record_content()', t);
  end loop;
  foreach t in array array['verification.protocols','risk.risk_evaluations','design.reviews'] loop
    execute format('alter table %s add foreign key (product_item_id) references kernel.items (id)', t);
  end loop;
end $$;
alter table verification.tests add foreign key (protocol_item_id) references kernel.items (id), add foreign key (protocol_revision_id) references kernel.item_revisions (id),
  add foreign key (output_item_id) references kernel.items (id), add foreign key (output_revision_id) references kernel.item_revisions (id), add foreign key (retest_of_id) references kernel.records (id);
alter table verification.deviations add foreign key (test_id) references kernel.records (id);
alter table design.closed_actions add foreign key (review_id) references kernel.records (id);
--> statement-breakpoint

revoke all on schema verification from public;
grant usage on schema verification to qms_app;
grant select, insert on kernel.records, kernel.record_versions, kernel.evidence_files, kernel.evidence_sets, kernel.evidence_set_entries, kernel.evidence_links, kernel.evidence_assessments, design.closed_actions to qms_app;
grant update on kernel.records, kernel.record_versions, kernel.evidence_sets to qms_app;
grant delete on kernel.evidence_links to qms_app;
grant select, insert, update on verification.protocols, verification.tests, verification.deviations, design.reviews, risk.control_conclusions, risk.risk_evaluations to qms_app;
