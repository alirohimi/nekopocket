-- Recovery without the old key: preserve the exact ciphertext atomically before
-- installing a new vault. No old data is decrypted, exposed or deleted.
create table if not exists public.omniflow_vault_archives (
 user_id uuid not null references auth.users(id) on delete cascade,
 v integer not null,
 salt text not null,
 iv text not null,
 body text not null,
 archived_at timestamptz not null default now(),
 primary key(user_id,v)
);
alter table public.omniflow_vault_archives enable row level security;
revoke all on public.omniflow_vault_archives from anon, authenticated;
grant select, insert on public.omniflow_vault_archives to authenticated;
create policy vault_archive_self_read on public.omniflow_vault_archives for select to authenticated
 using ((select auth.uid())=user_id);
create policy vault_archive_exact_current on public.omniflow_vault_archives for insert to authenticated
 with check ((select auth.uid())=user_id and exists (
  select 1 from public.omniflow_vaults x where x.user_id=omniflow_vault_archives.user_id
    and x.v=omniflow_vault_archives.v and x.iv=omniflow_vault_archives.iv
    and x.salt=omniflow_vault_archives.salt and x.body=omniflow_vault_archives.body
 ));
create or replace function public.omniflow_archive_locked_vault(
 p_expected_v integer, p_expected_iv text, p_new_salt text, p_new_iv text, p_new_body text
) returns boolean language plpgsql security invoker set search_path='' as $$
declare previous public.omniflow_vaults%rowtype; owner uuid := (select auth.uid());
begin
 if owner is null then return false; end if;
 if p_expected_v is null or p_expected_iv is null or p_new_salt is null or p_new_iv is null or p_new_body is null or
    p_new_salt !~ '^[A-Za-z0-9+/]{22}==$' or p_new_iv !~ '^[A-Za-z0-9+/]{16}$' or
    p_new_body !~ '^[A-Za-z0-9+/]+={0,2}$' or length(p_new_body) not between 24 and 131072
    or length(p_new_body)%4<>0 then return false; end if;
 select * into previous from public.omniflow_vaults where user_id=owner for update;
 if not found or previous.v<>p_expected_v or previous.iv<>p_expected_iv or previous.iv=p_new_iv then return false; end if;
 insert into public.omniflow_vault_archives(user_id,v,salt,iv,body)
 values(previous.user_id,previous.v,previous.salt,previous.iv,previous.body);
 update public.omniflow_vaults set v=previous.v+1,salt=p_new_salt,iv=p_new_iv,body=p_new_body
 where user_id=owner and v=previous.v and iv=previous.iv;
 if not found then raise exception 'Vault changed during recovery'; end if;
 return true;
end;
$$;
revoke all on function public.omniflow_archive_locked_vault(integer,text,text,text,text) from public, anon;
grant execute on function public.omniflow_archive_locked_vault(integer,text,text,text,text) to authenticated;
