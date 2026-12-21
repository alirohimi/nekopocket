begin;

create schema neko_ai_private;
revoke all on schema neko_ai_private from public, anon, authenticated;
create table neko_ai_private.credentials (
  user_id uuid primary key references auth.users(id) on delete cascade,
  version smallint not null check (version = 1),
  nonce text not null check(char_length(nonce) = 16),
  ciphertext text not null check(char_length(ciphertext) between 24 and 4096)
);
create table neko_ai_private.account_quota (
  user_id uuid primary key references auth.users(id) on delete cascade,
  bucket_day date not null,
  units integer not null check(units between 0 and 30)
);
create table neko_ai_private.shared_quota (
  singleton boolean primary key check(singleton),
  bucket_day date not null,
  units integer not null check(units between 0 and 200)
);
revoke all on all tables in schema neko_ai_private from public, anon, authenticated;
alter table neko_ai_private.credentials enable row level security;
alter table neko_ai_private.account_quota enable row level security;
alter table neko_ai_private.shared_quota enable row level security;

create function public.neko_ai_get(p_user uuid) returns jsonb
language sql security definer set search_path = '' as $$
  select jsonb_build_object('version',version,'nonce',nonce,'ciphertext',ciphertext)
  from neko_ai_private.credentials where user_id=p_user;
$$;
create function public.neko_ai_put(p_user uuid,p_version smallint,p_nonce text,p_ciphertext text) returns void
language sql security definer set search_path = '' as $$
  insert into neko_ai_private.credentials(user_id,version,nonce,ciphertext)
  values(p_user,p_version,p_nonce,p_ciphertext)
  on conflict(user_id) do update set
    version=excluded.version,nonce=excluded.nonce,ciphertext=excluded.ciphertext;
$$;
create function public.neko_ai_remove(p_user uuid) returns void
language sql security definer set search_path = '' as $$
  delete from neko_ai_private.credentials where user_id=p_user;
$$;
create function public.neko_ai_charge(p_user uuid,p_units integer,p_shared boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare d date := (statement_timestamp() at time zone 'UTC')::date;
begin
  if p_units is null or p_units not in (1,2) or p_shared is null then return false; end if;
  if p_shared then
    -- Row-level locking in ON CONFLICT makes parallel charges serialize.
    -- Daily shared lock is acquired before the per-account lock.
    insert into neko_ai_private.shared_quota as s(singleton,bucket_day,units) values(true,d,p_units)
    on conflict(singleton) do update set bucket_day=d, units=case when s.bucket_day=d then s.units+p_units else p_units end
    where s.bucket_day<d or (s.bucket_day=d and s.units+p_units<=200);
    if not found then return false; end if;
  end if;
  insert into neko_ai_private.account_quota as a(user_id,bucket_day,units) values(p_user,d,p_units)
  on conflict(user_id) do update set bucket_day=d, units=case when a.bucket_day=d then a.units+p_units else p_units end
  where a.bucket_day<d or (a.bucket_day=d and a.units+p_units<=30);
  if not found then
    -- The exception block rolls back a prior successful shared charge too.
    raise exception using errcode='NP001',message='AI quota exhausted';
  end if;
  return true;
exception when sqlstate 'NP001' then return false;
end;
$$;

revoke all on function public.neko_ai_get(uuid),public.neko_ai_put(uuid,smallint,text,text),
  public.neko_ai_remove(uuid),public.neko_ai_charge(uuid,integer,boolean) from public,anon,authenticated;
grant execute on function public.neko_ai_get(uuid),public.neko_ai_put(uuid,smallint,text,text),
  public.neko_ai_remove(uuid),public.neko_ai_charge(uuid,integer,boolean) to service_role;

commit;
