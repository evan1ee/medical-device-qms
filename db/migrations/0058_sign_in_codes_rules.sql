-- ACC-3: a session starts on an installation for official records only when its owner has set up an app for codes.
create function access.require_app() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from kernel.installation i where i.test) and not exists (select 1 from access.app_codes a where a.user_id = new.user_id and a.confirmed_at is not null) then
    raise exception 'a sign-in needs an app for codes on an installation for official records (ACC-3)';
  end if;
  return new;
end $$;
--> statement-breakpoint
create trigger app_needed before insert on access.sessions for each row execute function access.require_app();
revoke execute on all functions in schema access from public;
--> statement-breakpoint
alter table access.app_codes add check (confirmed_at is null or (secret is not null and set_up_key_hash is null and set_up_token_hash is null)), add check (num_nonnulls(set_up_key_hash, set_up_key_expires_at) in (0, 2));
-- Using a code is not a controlled change; everything else about an app is.
create constraint trigger require_audit after insert or delete or update of set_up_key_hash, set_up_key_expires_at, set_up_token_hash, secret, confirmed_at on access.app_codes
  deferrable initially deferred for each row execute function kernel.require_audit();
create trigger permanent before update or delete on access.account_checks for each row execute function kernel.refuse_change();
create constraint trigger require_audit after insert on access.account_checks deferrable initially deferred for each row execute function kernel.require_audit();
--> statement-breakpoint
grant select, insert, update on access.app_codes to qms_app;
grant select, insert on access.account_checks to qms_app;
