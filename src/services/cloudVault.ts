// ============================================================================
// OmniFlow — per-user cloud vault sync (Supabase Postgres).
//
// Stores ONLY the encrypted VaultCipher (v, salt, iv, body) for a given user,
// in the `omniflow_vaults` table scoped to `user_id = auth.uid()` via RLS.
// Ciphertext is the payload; no plaintext ever reaches the database.
//
// Each method is a no-op (resolves undefined / null) when the cloud client is
// not configured, so callers can always invoke it and rely on local mode.
// ============================================================================

import type { SupabaseClient } from '@supabase/supabase-js';
import type { VaultCipher } from '../security/vault';
import { cloudEndpoints, getSupabase, isCloudEnabled } from './supabase';

/**
 * The per-user table that carries the encrypted vault blob. Configurable so a
 * project renamed the schema or points the stack at another deployment can
 * switch without touching client code.
 */
export const VAULT_TABLE = import.meta.env.VITE_OWNIFLOW_VAULT_TABLE?.trim() || 'omniflow_vaults';

/** Raw PostgREST path for the vault table, used by the keepalive flush. */
const VAULT_REST_PATH = `/rest/v1/${VAULT_TABLE}`;

interface VaultRow {
  user_id: string;
  v: number;
  salt: string;
  iv: string;
  body: string;
  managed_recovery?: boolean;
}

/**
 * Strict read: `undefined` only on a genuine no-row, but THROWS on any
 * database / network error. Callers that must distinguish "no data" from
 * "couldn't reach the DB" (e.g. the auto-create path) use this so a
 * transient failure can never be mistaken for first-run and wipe a real
 * vault. The lenient `fetchCloudVault` above is kept for fire-and-forget
 * reads that are happy to treat an error as "no row yet".
 */
export async function fetchCloudVaultStrict(userId: string): Promise<VaultCipher | undefined> {
  if (!isCloudEnabled()) return undefined;
  const sb: SupabaseClient = getSupabase()!;
  const { data, error } = await sb
    .from(VAULT_TABLE)
    .select('v, salt, iv, body, managed_recovery')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) {
    // Permission errors are not evidence of a missing vault.
    throw error;
  }
  const r = data as unknown as VaultRow | null;
  if (!r) return undefined;
  return { v: r.v, salt: r.salt, iv: r.iv, body: r.body, managedRecovery: r.managed_recovery === true };
}

/** Read the encrypted blob for a user, or undefined when none / cloud off. */
export async function fetchCloudVault(userId: string): Promise<VaultCipher | undefined> {
  if (!isCloudEnabled()) return undefined;
  const sb: SupabaseClient = getSupabase()!;
  const { data, error } = await sb
    .from(VAULT_TABLE)
    .select('v, salt, iv, body, managed_recovery')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) {
    // RLS deny (no policy yet) surfaces as a PostgREST permission error — treat
    // as "no cloud row" rather than crashing the local flow.
    console.warn('[cloudVault] fetch:', error.message);
    return undefined;
  }
  const r = data as unknown as VaultRow | null;
  if (!r) return undefined;
  return { v: r.v, salt: r.salt, iv: r.iv, body: r.body, managedRecovery: r.managed_recovery === true };
}

/** Upsert the encrypted blob for a user. Returns true on success. */
export async function saveCloudVault(userId: string, cipher: VaultCipher): Promise<boolean> {
  if (!isCloudEnabled()) return false;
  const sb: SupabaseClient = getSupabase()!;
  const { error } = await sb.from(VAULT_TABLE).upsert({
    user_id: userId,
    v: cipher.v,
    salt: cipher.salt,
    iv: cipher.iv,
    body: cipher.body,
    updated_at: new Date().toISOString(),
  });
  if (error) {
    console.warn('[cloudVault] save:', error.message);
    return false;
  }
  return true;
}

/** Replace a specific encrypted revision, never insert or overwrite a changed row. */
export async function replaceCloudVault(userId: string, expected: VaultCipher, cipher: VaultCipher): Promise<boolean> {
  if (!isCloudEnabled()) return false;
  const sb = getSupabase()!;
  const { data, error } = await sb.from(VAULT_TABLE)
    .update({ v: cipher.v, salt: cipher.salt, iv: cipher.iv, body: cipher.body })
    .eq('user_id', userId).eq('iv', expected.iv).eq('v', expected.v)
    .select('user_id').maybeSingle();
  if (error) throw error;
  return data?.user_id === userId;
}

/** Atomic archive + new encrypted row. The RPC derives owner from auth.uid(). */
export async function archiveCloudVault(userId:string, expected:VaultCipher, cipher:VaultCipher):Promise<boolean>{
  if(!isCloudEnabled()||cipher.v!==expected.v+1)return false;
  const sb=getSupabase()!;
  const session=(await sb.auth.getSession()).data.session;
  if(session?.user.id!==userId)return false;
  const {data,error}=await sb.rpc('omniflow_archive_locked_vault',{
    p_expected_v:expected.v,p_expected_iv:expected.iv,p_new_salt:cipher.salt,p_new_iv:cipher.iv,p_new_body:cipher.body
  });
  if(error)throw error;
  return data===true;
}
/** Pin the JWT to the verified account before sending a sensitive recovery RPC.
 * Never log response text or key material, and do not follow redirects. */
async function recoveryRpc(userId:string,name:string,body:object):Promise<unknown>{
  const sb=getSupabase(), ep=cloudEndpoints();
  if(!sb||!ep)throw Error('Recovery service unavailable.');
  const session=(await sb.auth.getSession()).data.session;
  if(session?.user.id!==userId||!session.access_token)throw Error('Sign in again.');
  const response=await fetch(ep.url.replace(/\/$/,'')+'/rest/v1/rpc/'+name,{method:'POST',cache:'no-store',credentials:'omit',redirect:'error',headers:{apikey:ep.anonKey,authorization:'Bearer '+session.access_token,'content-type':'application/json'},body:JSON.stringify(body)});
  if(!response.ok)throw Error('Recovery service unavailable. Sign in again or retry.');
  const result=await response.json();
  if((await sb.auth.getSession()).data.session?.user.id!==userId)throw Error('Account changed.');
  return result;
}
export async function getManagedRecoveryKey(userId:string,generation:number):Promise<string>{
  const key=await recoveryRpc(userId,'nekopocket_managed_recovery_key',{p_generation:generation});
  if(typeof key!=='string'||!/^[a-f0-9]{64}$/.test(key))throw Error('Recovery key unavailable.');
  return key;
}
export async function switchManagedRecovery(userId:string,expected:VaultCipher,next:VaultCipher,key:string|null):Promise<boolean>{
  if(next.v!==expected.v+1||next.managedRecovery!==(key!==null))return false;
  const result=await recoveryRpc(userId,'nekopocket_switch_recovery',{p_expected_v:expected.v,p_expected_iv:expected.iv,p_new_salt:next.salt,p_new_iv:next.iv,p_new_body:next.body,p_mode:key?'managed':'private',p_key:key,p_consent:key?'managed-recovery-v1':'disable-recovery-v1'});
  return result===true;
}
export interface VaultArchive {v:number;archived_at:string}
export async function listVaultArchives(userId:string):Promise<VaultArchive[]>{
  const sb=getSupabase();if(!sb)return [];
  const {data,error}=await sb.from('omniflow_vault_archives').select('v,archived_at').eq('user_id',userId).order('archived_at',{ascending:false});
  if(error)throw error;
  return (data??[]) as VaultArchive[];
}
export async function downloadVaultArchive(userId:string,v:number):Promise<VaultCipher>{
  const sb=getSupabase();if(!sb)throw Error('Sign in first.');
  const {data,error}=await sb.from('omniflow_vault_archives').select('v,salt,iv,body').eq('user_id',userId).eq('v',v).single();
  if(error||!data)throw Error('Archive unavailable.');
  return data as VaultCipher;
}

// ---------------------------------------------------------------------------
// Keepalive flush (unload-time last save)
// ---------------------------------------------------------------------------

/**
 * Best-effort keepalive upsert of the last encrypted vault blob.
 *
 * The normal save path (saveCloudVault, via the Supabase SDK) is
 * fire-and-forget: if the tab reloads or closes while the last upsert is in
 * flight, that fetch is aborted and the newest vault change (chat history,
 * expenses) never reaches the DB. A raw fetch with `keepalive: true` is the
 * only transport that survives document teardown, so on visibility-hidden /
 * pagehide the store re-sends the last encrypted blob here.
 *
 * It talks to PostgREST directly (POST {url}/rest/v1/omniflow_vaults with
 * Prefer: resolution=merge-duplicates, i.e. an upsert) using the session JWT
 * as Bearer, because the SDK cannot attach keepalive. The payload is
 * ciphertext only — a leaked body reveals nothing. Idempotent: re-sending
 * the same blob changes no data (the touch trigger may refresh updated_at,
 * which is harmless).
 *
 * Known limit: some engines cap keepalive request bodies (~64KB in older
 * Chromium). A very large vault may not flush reliably — still strictly
 * better than never flushing, since the background save has usually
 * completed by the time the user leaves.
 *
 * @param userId    the signed-in user's uuid (auth.uid() for RLS)
 * @param cipher    the last encrypted blob (VaultCipher)
 * @param accessToken the session access token (JWT) — required; without a
 *                    valid JWT, RLS auth.uid() is null and the upsert is
 *                    denied, so we skip instead of failing.
 * @param endpoints optional PostgREST base + anon key (defaults to the
 *                    configured cloud endpoints); injectable for tests.
 */
export function flushVaultKeepalive(
  userId: string,
  cipher: VaultCipher,
  accessToken: string | null,
  endpoints?: { url: string; anonKey: string } | null,
): void {
  const ep = endpoints === undefined ? cloudEndpoints() : endpoints;
  if (!ep || !accessToken) return; // cloud off, or nothing we can authenticate with
  try {
    void fetch(`${ep.url}${VAULT_REST_PATH}`, {
      method: 'POST',
      keepalive: true,
      headers: {
        apikey: ep.anonKey,
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates',
      },
      body: JSON.stringify({
        user_id: userId,
        v: cipher.v,
        salt: cipher.salt,
        iv: cipher.iv,
        body: cipher.body,
        updated_at: new Date().toISOString(),
      }),
    }).catch(() => {
      /* Best-effort: nothing left to do once the document is gone. */
    });
  } catch {
    /* fetch unavailable in the engine — skip silently. */
  }
}
