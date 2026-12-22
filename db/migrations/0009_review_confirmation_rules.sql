-- DES-2: a confirmation covers one exact content and is permanent.
alter table design.review_confirmations add constraint review_confirmations_rationale check (rationale <> ''),
  add foreign key (review_id) references kernel.records (id), add foreign key (revision_id) references kernel.item_revisions (id);
create trigger permanent before update or delete on design.review_confirmations for each row execute function kernel.refuse_change();
create constraint trigger require_audit after insert or update or delete on design.review_confirmations deferrable initially deferred for each row execute function kernel.require_audit();
grant select, insert on design.review_confirmations to qms_app;
