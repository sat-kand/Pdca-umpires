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

-- The summary page: counts per action per day, plus how many different accounts, for the last `days` days.
create or replace function usage_summary(days int default 30) returns jsonb
language plpgsql stable security definer set search_path = public
as $$
begin
  if not is_platform_admin() then raise exception 'not allowed'; end if;
  return jsonb_build_object(
    'actions', coalesce((select jsonb_agg(r order by r->>'name') from (
      select jsonb_build_object('name', name, 'total', count(*), 'people', count(distinct who), 'associations', count(distinct association_id)) r
      from events where at > now() - make_interval(days => least(greatest(days, 1), 400)) group by name) x), '[]'::jsonb),
    'daily', coalesce((select jsonb_agg(r order by r->>'day') from (
      select jsonb_build_object('day', d, 'people', count(distinct who), 'opens', count(*) filter (where name = 'app_open')) r
      from (select (at at time zone 'Australia/Sydney')::date d, who, name from events where at > now() - make_interval(days => least(greatest(days, 1), 400))) e
      group by d) y), '[]'::jsonb),
    'devices', coalesce((select jsonb_agg(r) from (
      select jsonb_build_object('device', device, 'people', count(distinct who)) r
      from events where name = 'app_open' and at > now() - make_interval(days => least(greatest(days, 1), 400)) group by device) z), '[]'::jsonb)
  );
end $$;
grant execute on function usage_summary(int) to authenticated;
