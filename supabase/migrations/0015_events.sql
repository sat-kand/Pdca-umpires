-- Our own, light usage counts: one row per key action ("round published", "report sent" ...). No names, emails or notes: only
-- which association, an anonymous id for the signed-in account, and the kind of device. Only the platform owner can read them.
create table if not exists events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  name text not null check (name ~ '^[a-z_]{2,40}$'),
  association_id text,
  who uuid default auth.uid(),
  device text check (device in ('app', 'phone', 'desktop'))
);
create index if not exists events_at_idx on events (at desc);
alter table events enable row level security;
-- Anyone signed in can add a count about themselves; nobody but the platform owner can read them.
create policy ev_insert on events for insert to authenticated with check (who = auth.uid());
create policy ev_read on events for select to authenticated using (is_platform_admin());
grant insert, select on events to authenticated;

-- To read them: Supabase -> Table Editor (or SQL Editor) -> these three views. They follow the table's row-level rules
-- (security_invoker), so through the app's own connection only the platform owner would see anything.
create or replace view usage_actions with (security_invoker = true) as
  select name as action, count(*) as times, count(distinct who) as accounts, count(distinct association_id) as associations,
         min(at) as first_seen, max(at) as last_seen
  from events where at > now() - interval '30 days' group by name order by times desc;
create or replace view usage_daily with (security_invoker = true) as
  select (at at time zone 'Australia/Sydney')::date as day, count(distinct who) as accounts, count(*) filter (where name = 'app_open') as app_opens
  from events group by 1 order by 1 desc;
create or replace view usage_devices with (security_invoker = true) as
  select coalesce(device, 'unknown') as device, count(distinct who) as accounts
  from events where name = 'app_open' and at > now() - interval '30 days' group by device order by accounts desc;
grant select on usage_actions, usage_daily, usage_devices to authenticated;
