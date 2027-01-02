-- Individual, explicit managed recovery. Existing encrypted rows stay private.
-- Supabase Vault encrypts the per-user random data key using its separate root.
alter table public.omniflow_vaults add column if not exists managed_recovery boolean not null default false;
create schema if not exists neko_recovery_private;
revoke all on schema neko_recovery_private from public, anon, authenticated;
grant usage on schema neko_recovery_private to authenticated;
create table neko_recovery_private.bindings(
 user_id uuid primary key references public.omniflow_vaults(user_id) on delete cascade,
 generation integer not null check(generation>1),
 secret_id uuid unique not null references vault.secrets(id) on delete restrict,
 consent_version text not null check(consent_version='managed-recovery-v1'),
 enabled_at timestamptz not null default now()
);
alter table neko_recovery_private.bindings enable row level security;
revoke all on neko_recovery_private.bindings from public, anon, authenticated;
-- The session check is inside every privileged entrypoint, not just a UI guard.
create function neko_recovery_private.active_owner() returns uuid
language plpgsql stable security definer set search_path='' as $$
declare u uuid := (select auth.uid()); sid text := (select auth.jwt()->>'session_id');
begin
 if u is null or sid is null or sid !~ '^[0-9a-fA-F-]{36}$' or (select auth.jwt()->>'role') is distinct from 'authenticated' then
   raise exception 'Recovery session unavailable' using errcode='42501';
 end if;
 if not exists(select 1 from auth.sessions s join auth.users a on a.id=s.user_id
    where s.id::text=sid and s.user_id=u and (s.not_after is null or s.not_after>now())
      and not a.is_anonymous and a.email_confirmed_at is not null and (a.banned_until is null or a.banned_until<now())) then
   raise exception 'Recovery session unavailable' using errcode='42501';
 end if;
 return u;
end; $$;
revoke all on function neko_recovery_private.active_owner() from public, anon, authenticated;
-- Prevent a browser from toggling mode or advancing a managed generation without binding.
create function neko_recovery_private.check_mode() returns trigger
language plpgsql security definer set search_path='' as $$
declare binding_generation integer;
begin
 select b.generation into binding_generation from neko_recovery_private.bindings b where b.user_id=new.user_id;
 if new.managed_recovery is distinct from (binding_generation is not null) or
    (new.managed_recovery and binding_generation is distinct from new.v) then
   raise exception 'Vault recovery mode changed; refresh and sign in again' using errcode='23514';
 end if;
 return new;
end; $$;
revoke all on function neko_recovery_private.check_mode() from public, anon, authenticated;
create trigger omniflow_managed_mode_guard after insert or update on public.omniflow_vaults
 for each row execute function neko_recovery_private.check_mode();
-- Cleanup is inseparable from binding deletion, including account/vault deletion.
create function neko_recovery_private.discard_secret() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 delete from vault.secrets where id=old.secret_id;
 return old;
end; $$;
revoke all on function neko_recovery_private.discard_secret() from public, anon, authenticated;
create trigger managed_recovery_remove_key after delete on neko_recovery_private.bindings
 for each row execute function neko_recovery_private.discard_secret();
create function neko_recovery_private.get_key(p_generation integer) returns text
language plpgsql security definer set search_path='' as $$
declare owner uuid := neko_recovery_private.active_owner(); k text;
begin
 select s.decrypted_secret into k from neko_recovery_private.bindings b
 join public.omniflow_vaults v on v.user_id=b.user_id and v.v=b.generation and v.managed_recovery
 join vault.decrypted_secrets s on s.id=b.secret_id
 where b.user_id=owner and b.generation=p_generation;
 if k is null or k !~ '^[a-f0-9]{64}$' then raise exception 'Recovery key unavailable' using errcode='P0001'; end if;
 return k;
end; $$;
revoke all on function neko_recovery_private.get_key(integer) from public, anon, authenticated;
grant execute on function neko_recovery_private.get_key(integer) to authenticated;
create function neko_recovery_private.switch_mode(
 p_expected_v integer,p_expected_iv text,p_new_salt text,p_new_iv text,p_new_body text,p_mode text,p_key text,p_consent text
) returns boolean language plpgsql security definer set search_path='' as $$
declare owner uuid := neko_recovery_private.active_owner(); prior public.omniflow_vaults%rowtype; secret uuid; enabling boolean;
begin
 if p_mode is null or p_mode not in ('managed','private') then return false; end if;
 enabling:=p_mode='managed';
 if p_expected_v is null or p_expected_v<1 or p_expected_v>=2147483647 or p_expected_iv is null
   or p_new_salt is null or p_new_iv is null or p_new_body is null
   or p_new_salt !~ '^[A-Za-z0-9+/]{22}==$' or p_new_iv !~ '^[A-Za-z0-9+/]{16}$'
   or length(p_new_body) not between 24 and 16777216 or length(p_new_body)%4<>0 or p_new_body !~ '^[A-Za-z0-9+/]+={0,2}$'
   or (enabling and (p_key is null or p_key !~ '^[a-f0-9]{64}$' or p_consent is distinct from 'managed-recovery-v1'))
   or (not enabling and (p_key is not null or p_consent is distinct from 'disable-recovery-v1')) then return false; end if;
 select * into prior from public.omniflow_vaults where user_id=owner for update;
 if not found or prior.v<>p_expected_v or prior.iv<>p_expected_iv or prior.iv=p_new_iv or prior.managed_recovery=enabling then return false; end if;
 if enabling then
   -- Retain exact private ciphertext as a recovery safety net before replacing it.
   insert into public.omniflow_vault_archives(user_id,v,salt,iv,body)
    values(owner,prior.v,prior.salt,prior.iv,prior.body) on conflict(user_id,v) do nothing;
   if not exists(select 1 from public.omniflow_vault_archives a where a.user_id=owner and a.v=prior.v and a.salt=prior.salt and a.iv=prior.iv and a.body=prior.body) then
     raise exception 'Archived revision differs';
   end if;
   secret:=vault.create_secret(p_key);
   insert into neko_recovery_private.bindings(user_id,generation,secret_id,consent_version)
    values(owner,prior.v+1,secret,'managed-recovery-v1');
 else
   delete from neko_recovery_private.bindings b where b.user_id=owner and b.generation=prior.v;
   if not found then raise exception 'Recovery binding unavailable'; end if;
 end if;
 update public.omniflow_vaults set v=prior.v+1,salt=p_new_salt,iv=p_new_iv,body=p_new_body,managed_recovery=enabling
 where user_id=owner and v=prior.v and iv=prior.iv;
 if not found then raise exception 'Vault changed during recovery'; end if;
 return true;
end; $$;
revoke all on function neko_recovery_private.switch_mode(integer,text,text,text,text,text,text,text) from public, anon, authenticated;
grant execute on function neko_recovery_private.switch_mode(integer,text,text,text,text,text,text,text) to authenticated;
-- Public invoker wrappers; only authenticated role can execute, private functions
-- independently validate owner/session and have no owner argument.
create function public.nekopocket_managed_recovery_key(p_generation integer) returns text
language sql security invoker set search_path='' as $$ select neko_recovery_private.get_key(p_generation) $$;
create function public.nekopocket_switch_recovery(p_expected_v integer,p_expected_iv text,p_new_salt text,p_new_iv text,p_new_body text,p_mode text,p_key text,p_consent text) returns boolean
language sql security invoker set search_path='' as $$ select neko_recovery_private.switch_mode(p_expected_v,p_expected_iv,p_new_salt,p_new_iv,p_new_body,p_mode,p_key,p_consent) $$;
revoke all on function public.nekopocket_managed_recovery_key(integer) from public,anon;
revoke all on function public.nekopocket_switch_recovery(integer,text,text,text,text,text,text,text) from public,anon;
grant execute on function public.nekopocket_managed_recovery_key(integer) to authenticated;
grant execute on function public.nekopocket_switch_recovery(integer,text,text,text,text,text,text,text) to authenticated;

-- Old clients must never archive a managed vault just because they lack the random key.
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
 if not found or previous.managed_recovery or previous.v<>p_expected_v or previous.iv<>p_expected_iv or previous.iv=p_new_iv then return false; end if;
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
