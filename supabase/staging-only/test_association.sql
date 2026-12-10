-- STAGING ONLY. Run once in the STAGING Supabase project's SQL editor (never the live project).
-- Creates "Third Umpire Test Association" (id testassoc) for the end-to-end tests, so they do not depend on Parramatta's
-- season dates. Safe to run again: nothing is changed if it already exists.
--
-- The test accounts are the ones the tests already use:
--   test-officer@thirdumpire.test   an admin (officer) of the test association
--   test-umpire@thirdumpire.test    an approved member of it
--   test-applicant@thirdumpire.test asks to join it during the test, and is removed again afterwards
-- Its fixtures are made up by the test itself on each run (dated from today), so there is nothing else to load.

insert into associations (id, name, plan, playhq_org_id, timezone, week_start, created_by, config)
values ('testassoc', 'Third Umpire Test Association', 'trial', '00000000-0000-4000-8000-00000000e2e0', 'Australia/Sydney', 1, 'oxleytech@gmail.com',
        '{"timezone":"Australia/Sydney",
          "joining":{"open":true,"fields":{"dob":"required","phone":"required","address":"off","accreditation":"optional","accreditationProvider":"optional"},"membershipRequired":true},
          "membership":{"types":[{"fee":0,"name":"Existing Member"},{"fee":0,"name":"New Member"}]}}'::jsonb)
on conflict (id) do nothing;

insert into officers (association_id, email)
values ('testassoc', 'test-officer@thirdumpire.test'), ('testassoc', 'oxleytech@gmail.com')
on conflict do nothing;

insert into memberships (association_id, email, pid, active, approved, membership, member_since)
values ('testassoc', 'test-umpire@thirdumpire.test', 'p-test-umpire', true, true, 'Ordinary member', current_date)
on conflict do nothing;

select a.id, a.name, (select count(*) from officers o where o.association_id = a.id) as officers,
       (select count(*) from memberships m where m.association_id = a.id) as members
from associations a where a.id = 'testassoc';
