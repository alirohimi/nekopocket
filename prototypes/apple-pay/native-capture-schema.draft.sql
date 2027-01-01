-- NOT APPLIED. Developer draft for a new isolated staging migration.
-- Explicit service_role-only access: owner identity is verified in the Edge handler.
-- No merchant, amount, currency, timestamp, friendly alias, raw token or private key columns.
create table public.neko_native_capture_devices (
  device_id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  credential_hash text not null unique check (credential_hash ~ '^[a-f0-9]{64}$'),
  alias_fingerprint text not null check (alias_fingerprint ~ '^[a-f0-9]{64}$'),
  public_key jsonb not null check (jsonb_typeof(public_key) = 'object' and octet_length(public_key::text) <= 4096),
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index neko_native_capture_devices_owner_idx on public.neko_native_capture_devices(owner_id);
create table public.neko_native_capture_receipts (
  device_id uuid not null references public.neko_native_capture_devices(device_id) on delete cascade,
  event_id uuid not null,
  fingerprint text not null check (fingerprint ~ '^[a-f0-9]{64}$'),
  -- Clear ciphertext after durable owner acknowledgement; keep a keyed digest tombstone for replay.
  envelope jsonb check (envelope is null or (jsonb_typeof(envelope) = 'object' and octet_length(envelope::text) <= 12288)),
  created_at timestamptz not null default now(),
  acknowledged_at timestamptz,
  primary key(device_id,event_id),
  check ((envelope is null) = (acknowledged_at is not null))
);
alter table public.neko_native_capture_devices enable row level security;
alter table public.neko_native_capture_receipts enable row level security;
revoke all on public.neko_native_capture_devices, public.neko_native_capture_receipts from PUBLIC, anon, authenticated;
grant select,insert,update on public.neko_native_capture_devices to service_role;
grant select,insert,update on public.neko_native_capture_receipts to service_role;

-- Lock paired device so revoke and ingest cannot race. All callers are service role;
-- validate token hash against stored binding again inside the transaction.
create function public.neko_native_capture_enqueue(p_device uuid,p_token_hash text,p_event uuid,p_fingerprint text,p_envelope jsonb)
returns text language plpgsql security invoker set search_path = '' as $$
declare old_fingerprint text; pending_count bigint; event_count bigint; binding public.neko_native_capture_devices%rowtype;
begin
  select * into binding from public.neko_native_capture_devices where device_id = p_device for update;
  if not found or binding.revoked_at is not null or binding.credential_hash <> p_token_hash then return 'unauthorized'; end if;
  select fingerprint into old_fingerprint from public.neko_native_capture_receipts where device_id=p_device and event_id=p_event;
  if found then if old_fingerprint=p_fingerprint then return 'replay'; else return 'conflict'; end if; end if;
  select count(*) filter (where envelope is not null), count(*) into pending_count,event_count from public.neko_native_capture_receipts where device_id=p_device;
  if pending_count>=500 or event_count>=10000 then return 'capacity'; end if;
  insert into public.neko_native_capture_receipts(device_id,event_id,fingerprint,envelope) values (p_device,p_event,p_fingerprint,p_envelope);
  return 'queued';
end $$;
revoke all on function public.neko_native_capture_enqueue(uuid,text,uuid,text,jsonb) from PUBLIC, anon, authenticated;
grant execute on function public.neko_native_capture_enqueue(uuid,text,uuid,text,jsonb) to service_role;

-- Owner ID must be derived from verified Auth session; never from request body.
create function public.neko_native_capture_ack(p_owner uuid,p_device uuid,p_events uuid[])
returns integer language plpgsql security invoker set search_path = '' as $$
declare n integer;
begin
  if coalesce(array_length(p_events,1),0)>500 then raise exception 'ack limit'; end if;
  update public.neko_native_capture_receipts r set envelope=null, acknowledged_at=now()
  where r.device_id=p_device and r.event_id=any(p_events) and r.envelope is not null
  and exists(select 1 from public.neko_native_capture_devices d where d.device_id=r.device_id and d.owner_id=p_owner);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.neko_native_capture_ack(uuid,uuid,uuid[]) from PUBLIC,anon,authenticated;
grant execute on function public.neko_native_capture_ack(uuid,uuid,uuid[]) to service_role;
