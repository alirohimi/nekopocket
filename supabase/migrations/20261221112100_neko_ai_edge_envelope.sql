begin;
do $$
begin
 if exists (select 1 from neko_ai_private.credentials) then
   raise exception 'AI credentials exist; review encryption migration first';
 end if;
 if not exists (select 1 from vault.secrets where name='nekopocket_ai_edge_envelope_v1') then
   perform vault.create_secret(encode(extensions.gen_random_bytes(32),'base64'),
     'nekopocket_ai_edge_envelope_v1','NekoPocket AI connection encryption',null);
 end if;
end;
$$;
create function neko_ai_private.edge_envelope() returns text
 language sql stable security definer set search_path = '' as $$
 select decrypted_secret from vault.decrypted_secrets where name='nekopocket_ai_edge_envelope_v1';
$$;
revoke all on function neko_ai_private.edge_envelope() from public, anon, authenticated;
grant usage on schema neko_ai_private to service_role;
grant execute on function neko_ai_private.edge_envelope() to service_role;
create function public.neko_ai_edge_envelope() returns text
 language sql stable security invoker set search_path = '' as $$
 select neko_ai_private.edge_envelope();
$$;
revoke all on function public.neko_ai_edge_envelope() from public, anon, authenticated;
grant execute on function public.neko_ai_edge_envelope() to service_role;
commit;
