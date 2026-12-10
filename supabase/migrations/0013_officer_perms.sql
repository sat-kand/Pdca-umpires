-- Admin permissions. Each admin (officer) has a list of what they may do; no list means Full Admin.
--   allocate      Allocate and Past Allocations: rounds, umpires, pull-outs (saved, not published)
--   publish       send rounds and changes out to umpires
--   availability  Availabilities: see answers, add dates and groups, notify members
--   members       Members: add, approve, edit, remove
--   reports       Match Reports: read them, set the questions, reopen them
-- Settings and admins are Full Admin only. Everyone who is an admin today stays a Full Admin.

alter table officers add column if not exists perms text[];
alter table officers drop constraint if exists officers_perms_known;
alter table officers add constraint officers_perms_known
  check (perms is null or perms <@ array['allocate','publish','availability','members','reports']::text[]);

create or replace function is_full_officer(aid text) returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from officers where association_id = aid and email = jwt_email() and perms is null) $$;

create or replace function officer_can(aid text, p text) returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from officers where association_id = aid and email = jwt_email() and (perms is null or p = any(perms))) $$;

-- ----- officers: only a Full Admin adds, changes or removes admins -----
drop policy if exists off_add on officers;
create policy off_add on officers for insert to authenticated with check (is_full_officer(association_id) or is_platform_admin());
drop policy if exists off_upd on officers;
create policy off_upd on officers for update to authenticated
  using (is_full_officer(association_id) or is_platform_admin()) with check (is_full_officer(association_id) or is_platform_admin());
drop policy if exists off_del on officers;
create policy off_del on officers for delete to authenticated using ((is_full_officer(association_id) and email <> jwt_email()) or is_platform_admin());

-- Nobody changes their own permissions, and every association keeps at least one Full Admin.
create or replace function guard_officers() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if new.email <> old.email or new.association_id <> old.association_id then raise exception 'An admin''s email cannot be changed'; end if;
    if old.email = jwt_email() and new.perms is distinct from old.perms and not is_platform_admin() then
      raise exception 'You cannot change your own permissions';
    end if;
  end if;
  if old.perms is null and (tg_op = 'DELETE' or new.perms is not null)
     and not exists (select 1 from officers where association_id = old.association_id and email <> old.email and perms is null)
     and exists (select 1 from associations where id = old.association_id) then
    raise exception 'An association needs at least one Full Admin';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists trg_guard_officers on officers;
create trigger trg_guard_officers before update or delete on officers for each row execute function guard_officers();

-- ----- publishing a round: only admins who may publish -----
create or replace function guard_publish() returns trigger language plpgsql as $$
begin
  if is_platform_admin() or officer_can(new.association_id, 'publish') then return new; end if;
  if tg_op = 'INSERT' then
    if new.published then raise exception 'You do not have permission to publish'; end if;
    return new;
  end if;
  if new.published is distinct from old.published
     or (new.data -> 'publishedAlloc') is distinct from (old.data -> 'publishedAlloc')
     or (new.data -> 'publishedAt') is distinct from (old.data -> 'publishedAt') then
    raise exception 'You do not have permission to publish';
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_publish on rounds;
create trigger trg_guard_publish before insert or update on rounds for each row execute function guard_publish();

-- ----- association settings: who may change which part -----
-- Name, time zone, player umpires and the Terms are Full Admin only; joining and membership types need Members;
-- the match report form needs Match Reports. Anything else (groups from PlayHQ, grades) any admin may change.
create or replace function guard_assoc_perms() returns trigger language plpgsql as $$
declare k text; need text;
begin
  if is_platform_admin() or is_full_officer(old.id) then return new; end if;
  if new.name is distinct from old.name or new.notify_email is distinct from old.notify_email
     or new.week_start is distinct from old.week_start or new.playhq_org_id is distinct from old.playhq_org_id
     or new.timezone is distinct from old.timezone then
    raise exception 'Only a Full Admin can change the association''s settings';
  end if;
  for k in select jsonb_object_keys(coalesce(old.config, '{}') || coalesce(new.config, '{}')) loop
    continue when (new.config -> k) is not distinct from (old.config -> k);
    need := case
      when k in ('timezone', 'playerUmpire', 'termsAccepted') then 'full'
      when k in ('joining', 'membership', 'memberImport') then 'members'
      when k = 'reportForm' then 'reports'
      else null end;
    if need = 'full' or (need is not null and not officer_can(old.id, need)) then
      raise exception 'You do not have permission to change %', k;
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists trg_guard_assoc_perms on associations;
create trigger trg_guard_assoc_perms before update on associations for each row execute function guard_assoc_perms();

-- ----- members: adding, approving, editing and removing need Members -----
-- (An admin with Availabilities may still add a person found in an imported availability sheet, as a non-member.)
create or replace function guard_member_perms() returns trigger language plpgsql as $$
declare aid text := coalesce(new.association_id, old.association_id);
        who text := coalesce(new.email, old.email);
begin
  if is_platform_admin() or who = jwt_email() or not is_officer(aid) or officer_can(aid, 'members') then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'INSERT' and officer_can(aid, 'availability') and coalesce(new.non_member, false) and not new.active then return new; end if;
  raise exception 'You do not have permission to change members';
end $$;
drop trigger if exists trg_guard_member_perms on memberships;
create trigger trg_guard_member_perms before insert or update or delete on memberships for each row execute function guard_member_perms();

create or replace function officer_add_person(aid text, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare e text := lower(p->>'email');
begin
  if not (officer_can(aid, 'members') or officer_can(aid, 'availability')) then raise exception 'Only an admin of this association can add members'; end if;
  if exists (select 1 from people where email = e) then
    if not exists (select 1 from memberships where association_id = aid and email = e) then return; end if;
    update people set
      first_name = coalesce(first_name, nullif(p->>'first_name', '')),
      last_name = coalesce(last_name, nullif(p->>'last_name', '')),
      name = coalesce(name, nullif(p->>'name', '')),
      dob = coalesce(dob, nullif(p->>'dob', '')::date),
      address = coalesce(address, nullif(p->>'address', '')),
      phone = coalesce(phone, nullif(p->>'phone', '')),
      accreditation = coalesce(accreditation, nullif(p->>'accreditation', '')),
      accreditation_provider = coalesce(accreditation_provider, nullif(p->>'accreditation_provider', '')),
      updated_at = now()
    where email = e;
    return;
  end if;
  insert into people (email, first_name, last_name, name, dob, address, phone, accreditation, accreditation_provider)
  values (e, nullif(p->>'first_name', ''), nullif(p->>'last_name', ''), nullif(p->>'name', ''),
          nullif(p->>'dob', '')::date, nullif(p->>'address', ''), nullif(p->>'phone', ''),
          nullif(p->>'accreditation', ''), nullif(p->>'accreditation_provider', ''))
  on conflict (email) do nothing;
end $$;
revoke all on function officer_add_person(text, jsonb) from public;
grant execute on function officer_add_person(text, jsonb) to authenticated;

-- ----- match reports: reading and reopening need Match Reports (an umpire always reads their own) -----
drop policy if exists mr_read on match_reports;
create policy mr_read on match_reports for select to authenticated using (officer_can(association_id, 'reports') or email = jwt_email());
drop policy if exists mr_del on match_reports;
create policy mr_del on match_reports for delete to authenticated using (officer_can(association_id, 'reports') and assoc_open(association_id));
drop policy if exists rr_ins on report_reopens;
create policy rr_ins on report_reopens for insert to authenticated
  with check (officer_can(association_id, 'reports') and assoc_open(association_id) and until <= now() + interval '25 hours');
drop policy if exists rr_upd on report_reopens;
create policy rr_upd on report_reopens for update to authenticated
  using (officer_can(association_id, 'reports') and assoc_open(association_id))
  with check (officer_can(association_id, 'reports') and until <= now() + interval '25 hours');
drop policy if exists rr_del on report_reopens;
create policy rr_del on report_reopens for delete to authenticated using (officer_can(association_id, 'reports') and assoc_open(association_id));
