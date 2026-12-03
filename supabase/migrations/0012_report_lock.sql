-- Match reports lock after their due date. An admin can open one report again for 24 hours (to correct a mistake).
-- Safe to run again. The due date is the game's last day plus reportForm.dueDays (no dueDays: never locks), counted in the
-- association's time zone (config.timezone, set in Settings; Australia/Sydney only for one that has not set it yet).

create table if not exists report_reopens (
  association_id text not null references associations(id) on delete cascade,
  game_id        text not null,
  pid            text not null,
  until          timestamptz not null,                    -- editing is open until then
  by_email       text,
  created_at     timestamptz not null default now(),
  primary key (association_id, game_id, pid)
);
alter table report_reopens enable row level security;

create or replace function report_editable(aid text, gid text, p text) returns boolean language sql stable security definer set search_path = public
as $$
  with a as (select config from associations where id = aid),
  d as (select case jsonb_typeof(config #> '{reportForm,dueDays}') when 'null' then null when 'number' then (config #>> '{reportForm,dueDays}')::numeric::int else 2 end as days,
                coalesce(nullif(config ->> 'timezone', ''), 'Australia/Sydney') as tz from a)
  select exists (select 1 from report_reopens where association_id = aid and game_id = gid and pid = p and until > now())
      or exists (select 1 from d where days is null)
      or exists (select 1 from d, (select max(date) as last from game_days where association_id = aid and game_id = gid) g
                 where g.last is not null and (now() at time zone d.tz)::date <= g.last + d.days)
$$;

drop policy if exists rr_read on report_reopens;
drop policy if exists rr_ins on report_reopens;
drop policy if exists rr_upd on report_reopens;
drop policy if exists rr_del on report_reopens;
create policy rr_read on report_reopens for select to authenticated using (is_officer(association_id) or own_pid(association_id, pid));
create policy rr_ins on report_reopens for insert to authenticated with check (is_officer(association_id) and assoc_open(association_id) and until <= now() + interval '25 hours');
create policy rr_upd on report_reopens for update to authenticated using (is_officer(association_id) and assoc_open(association_id))
  with check (is_officer(association_id) and until <= now() + interval '25 hours');
create policy rr_del on report_reopens for delete to authenticated using (is_officer(association_id) and assoc_open(association_id));
grant select, insert, update, delete on report_reopens to authenticated;
grant all on report_reopens to service_role;
drop trigger if exists audit_report_reopens on report_reopens;
create trigger audit_report_reopens after insert or update or delete on report_reopens for each row execute function write_audit();

-- Sending or changing a report now also needs it to be open.
drop policy if exists mr_ins on match_reports;
drop policy if exists mr_upd on match_reports;
create policy mr_ins on match_reports for insert to authenticated with check (
  assoc_open(association_id) and email = jwt_email() and own_pid(association_id, pid) and appointed_to(association_id, game_id, pid)
  and report_editable(association_id, game_id, pid));
create policy mr_upd on match_reports for update to authenticated
  using (assoc_open(association_id) and email = jwt_email() and report_editable(association_id, game_id, pid))
  with check (email = jwt_email() and own_pid(association_id, pid) and appointed_to(association_id, game_id, pid) and report_editable(association_id, game_id, pid));
