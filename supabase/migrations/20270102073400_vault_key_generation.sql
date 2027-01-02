-- v is a monotonic encryption-key generation, beginning at 1. A rotated
-- vault must never accept stale ciphertext from an older client/device.
create or replace function public.omniflow_vault_guard_key_generation()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.v < old.v then
    raise exception 'Vault key changed; refresh and sign in again' using errcode = '23514';
  end if;
  return new;
end;
$$;
create or replace trigger omniflow_vault_guard_generation before update on public.omniflow_vaults
for each row execute function public.omniflow_vault_guard_key_generation();
