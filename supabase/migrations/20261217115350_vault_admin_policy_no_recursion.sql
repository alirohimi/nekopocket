-- Stop the admin registry policy from recursively querying itself through
-- public.omniflow_is_admin(). Keep the already-authenticated caller's scope.
-- No vault, member, admin, or provider credential rows are written.
begin;
set local lock_timeout = '5s';

create schema if not exists omniflow_private;
revoke all on schema omniflow_private from public, anon, authenticated;
grant usage on schema omniflow_private to authenticated;

-- Policies need a registry lookup without invoking the registry's own RLS.
-- The helper is not in a Data API schema. It accepts no user-supplied ID,
-- SQL or relation; it looks up only the caller identity from the auth context.
create or replace function omniflow_private.caller_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.omniflow_admins a
    where a.user_id = (select auth.uid())
  );
$$;

alter function omniflow_private.caller_is_admin() owner to postgres;
revoke all on function omniflow_private.caller_is_admin() from public, anon, authenticated;
grant execute on function omniflow_private.caller_is_admin() to authenticated;

-- Keep the policy dependency and public signature; reject lookups for any
-- other user, and do not expose a definer function through the public RPC.
create or replace function public.omniflow_is_admin(uid uuid default null)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select case
    when uid is null or uid = (select auth.uid())
      then omniflow_private.caller_is_admin()
    else false
  end;
$$;

revoke all on function public.omniflow_is_admin(uuid) from public, anon, authenticated;
grant execute on function public.omniflow_is_admin(uuid) to authenticated;
commit;
