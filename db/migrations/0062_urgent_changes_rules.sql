-- CHG-18: only an accepted or merged request is marked urgent, and the decision says why.
alter table change.triage_decisions add constraint "CHG-18" check (safety_case is null or (btrim(safety_case) <> '' and decision in ('accepted', 'merged') and btrim(reason) <> ''));
