-- Evidence Reviews and Release Decisions are protected like other content (REL-1).
alter table change.reviews add foreign key (revision_id) references kernel.item_revisions (id), add foreign key (plan_revision_id) references change.plans (revision_id),
  add check (jsonb_typeof(records) = 'array' and jsonb_typeof(tests) = 'array');
alter table change.release_decisions add foreign key (revision_id) references kernel.item_revisions (id);
create trigger guard before insert or update or delete on change.reviews for each row execute function kernel.guard_content('revision_id');
create trigger guard before insert or update or delete on change.release_decisions for each row execute function kernel.guard_content('revision_id');
create constraint trigger require_audit after insert or update or delete on change.reviews deferrable initially deferred for each row execute function kernel.require_audit();
create constraint trigger require_audit after insert or update or delete on change.release_decisions deferrable initially deferred for each row execute function kernel.require_audit();
grant select, insert, update on change.reviews, change.release_decisions to qms_app;
--> statement-breakpoint
-- CHG-11: a draft belongs to one change. Another change may take it over only while it is a draft outside any package.
alter table change.drafts add foreign key (revision_id) references kernel.item_revisions (id), add foreign key (taken_by) references access.users (id);
create function change.guard_draft() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'which change held a draft is never deleted'; end if;
  if tg_op = 'UPDATE' and new.revision_id <> old.revision_id then raise exception 'a draft cannot be exchanged'; end if;
  if not exists (select 1 from kernel.item_revisions r join kernel.items i on i.id = r.item_id where r.id = new.revision_id and r.status = 'draft' and i.held_by_package_id is null) then raise exception 'only a draft outside a package can be taken by a change (CHG-11)'; end if;
  if not exists (select 1 from change.change_requests c where c.id = new.change_request_id and c.status = 'accepted') then raise exception 'only an accepted change can hold a draft (CHG-1)'; end if;
  return new;
end $$;
create trigger guard before insert or update or delete on change.drafts for each row execute function change.guard_draft();
create constraint trigger require_audit after insert or update or delete on change.drafts deferrable initially deferred for each row execute function kernel.require_audit();
grant select, insert, update on change.drafts to qms_app;
