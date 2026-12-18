-- Removal of bulk data erasure is a permission-only change. Existing
-- ciphertext and the explicit admin deletion policy are not modified.
begin;
create policy "omniflow_vaults_self_select" on public.omniflow_vaults
  for select to authenticated using (auth.uid() = user_id);
create policy "omniflow_vaults_self_insert" on public.omniflow_vaults
  for insert to authenticated with check (auth.uid() = user_id);
create policy "omniflow_vaults_self_update" on public.omniflow_vaults
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy "omniflow_vaults_self" on public.omniflow_vaults;
commit;
