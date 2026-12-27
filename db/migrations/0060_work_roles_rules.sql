-- Nobody loses a right at the update (ADR-036): whoever has an active account keeps preparing and testing. Quality then ends what is not needed.
with given as (
  insert into access.work_roles (id, user_id, role)
  select gen_random_uuid(), u.id, r.role from access.users u cross join (values ('contributor'), ('tester')) r (role) where u.active returning user_id, role
)
insert into kernel.audit_entries (actor_name, action, object_type, object_id, after, reason)
select 'Update of the system', role || ' role given', 'user', user_id::text, jsonb_build_object('role', role), 'Existing accounts kept their rights when these roles were introduced (ADR-036)' from given order by user_id, role;
--> statement-breakpoint
-- ACC-8: a role that was given is only ever ended, once and by a person.
create function access.guard_work_role() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' or old.ended_at is not null or (to_jsonb(new) - 'ended_by' - 'ended_at') is distinct from (to_jsonb(old) - 'ended_by' - 'ended_at') then
    raise exception 'a role can only be ended, and only once (ACC-8)';
  end if;
  return new;
end $$;
--> statement-breakpoint
revoke execute on all functions in schema access from public;
alter table access.work_roles add check (role in ('contributor', 'tester')), add check (num_nonnulls(ended_by, ended_at) in (0, 2));
create trigger guard before update or delete on access.work_roles for each row execute function access.guard_work_role();
create constraint trigger require_audit after insert or update or delete on access.work_roles deferrable initially deferred for each row execute function kernel.require_audit();
--> statement-breakpoint
grant select, insert, update on access.work_roles to qms_app;
