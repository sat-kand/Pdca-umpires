-- Start-up in one request. The app used to ask eight or so separate questions (your memberships, your officer roles, your
-- associations, the association's features, your member details, your permissions) one after another before it could draw
-- anything. This function answers them all at once. It runs as the person asking (not security definer), so the same row-level
-- rules apply: it returns nothing they could not already read.
create or replace function start_context() returns jsonb
language sql stable set search_path = public
as $$
  with mine as (
    select association_id from memberships where email = jwt_email()
    union
    select association_id from officers where email = jwt_email()
  )
  select jsonb_build_object(
    'memberships', coalesce((select jsonb_agg(to_jsonb(m) || jsonb_build_object('people', to_jsonb(p)))
                             from memberships m left join people p on p.email = m.email where m.email = jwt_email()), '[]'::jsonb),
    'officers',    coalesce((select jsonb_agg(jsonb_build_object('association_id', o.association_id, 'perms', to_jsonb(o.perms)))
                             from officers o where o.email = jwt_email()), '[]'::jsonb),
    'associations', coalesce((select jsonb_agg(to_jsonb(a)) from associations a where a.id in (select association_id from mine)), '[]'::jsonb),
    'defaults',    coalesce((select jsonb_agg(jsonb_build_object('key', f.key, 'enabled_by_default', f.enabled_by_default)) from feature_flags f), '[]'::jsonb),
    'flags',       coalesce((select jsonb_agg(jsonb_build_object('association_id', af.association_id, 'key', af.key, 'enabled', af.enabled))
                             from association_flags af where af.association_id in (select association_id from mine)), '[]'::jsonb)
  );
$$;
grant execute on function start_context() to authenticated;
