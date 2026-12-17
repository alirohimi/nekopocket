-- Customer beta: keep operator-managed AI credentials admin-only, and let
-- members see only their own directory row. No records or stored keys change.
begin;
set local lock_timeout = '5s';

drop policy if exists "llm_default_readable_by_all" on public.omniflow_llm_default;
drop policy if exists "llm_policy_self_read" on public.omniflow_llm_policy;
-- The existing admin-only ALL policies still allow the operator to manage both tables.

drop policy if exists "members_readable_by_all" on public.omniflow_members;
drop policy if exists "members_readable_by_authenticated" on public.omniflow_members;
drop policy if exists "members_self_or_admin_read" on public.omniflow_members;
create policy "members_self_or_admin_read"
  on public.omniflow_members for select to authenticated
  using ((select auth.uid()) = user_id or (select public.omniflow_is_admin()));

drop policy if exists "admins_readable_by_all" on public.omniflow_admins;
drop policy if exists "admins_readable_by_authenticated" on public.omniflow_admins;
drop policy if exists "admins_self_read" on public.omniflow_admins;
-- Admins still see the registry via admins_admin_write (ALL).
create policy "admins_self_read"
  on public.omniflow_admins for select to authenticated
  using ((select auth.uid()) = user_id);

alter policy "omniflow_vaults_self" on public.omniflow_vaults to authenticated;

revoke all privileges
  on public.omniflow_vaults, public.omniflow_members, public.omniflow_admins,
     public.omniflow_llm_default, public.omniflow_llm_policy
  from anon, public;
revoke truncate, references, trigger
  on public.omniflow_vaults, public.omniflow_members, public.omniflow_admins,
     public.omniflow_llm_default, public.omniflow_llm_policy
  from authenticated;
commit;
