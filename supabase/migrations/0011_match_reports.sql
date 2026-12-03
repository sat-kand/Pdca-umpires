-- Match reports. After a game each appointed umpire answers the association's questions
-- (the questions themselves are kept in associations.config.reportForm, which every member can read).
-- One report per umpire per game. Safe to run again.

create table if not exists match_reports (
  association_id text not null references associations(id) on delete cascade,
  game_id        text not null,
  pid            text not null,
  email          text not null check (email = lower(email)),
  round_id       text,
  game_date      date,                                   -- the game's last day: reports are read a week at a time
  data           jsonb not null default '{}'::jsonb,     -- the answers, the questions as they were asked, the game
  submitted_at   timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  primary key (association_id, game_id, pid)
);
create index if not exists match_reports_week on match_reports (association_id, game_date);
alter table match_reports enable row level security;

-- The member id is the person's own in that association.
create or replace function own_pid(aid text, p text) returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from memberships where association_id = aid and email = jwt_email() and pid = p) $$;
-- They were put on that game, in a round that has been published.
create or replace function appointed_to(aid text, gid text, p text) returns boolean language sql stable security definer set search_path = public
as $$ select game_round_published(aid, gid) and exists (select 1 from appointments where association_id = aid and game_id = gid and pid = p) $$;

drop policy if exists mr_read on match_reports;
drop policy if exists mr_ins on match_reports;
drop policy if exists mr_upd on match_reports;
drop policy if exists mr_del on match_reports;
-- Admins read every report in their association; an umpire reads only their own.
create policy mr_read on match_reports for select to authenticated using (is_officer(association_id) or email = jwt_email());
-- Only the umpire writes their report: as themselves, and only for a published game they were on.
create policy mr_ins on match_reports for insert to authenticated with check (
  assoc_open(association_id) and email = jwt_email() and own_pid(association_id, pid) and appointed_to(association_id, game_id, pid));
create policy mr_upd on match_reports for update to authenticated
  using (assoc_open(association_id) and email = jwt_email())
  with check (email = jwt_email() and own_pid(association_id, pid) and appointed_to(association_id, game_id, pid));
-- An admin can remove a report (sent for the wrong game, say), so the umpire can send it again.
create policy mr_del on match_reports for delete to authenticated using (is_officer(association_id) and assoc_open(association_id));

grant select, insert, update, delete on match_reports to authenticated;
grant all on match_reports to service_role;

drop trigger if exists audit_match_reports on match_reports;
create trigger audit_match_reports after insert or update or delete on match_reports for each row execute function write_audit();
