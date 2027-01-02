// ============================================================================
// OmniFlow — AuthProvider (Supabase email auth, multi-user accounts).
//
// Wraps @supabase/supabase-js auth. Exposes the current user + a small set of
// actions. Data lives ONLY in the Supabase DB (per-user encrypted vault row),
// so signing in is required for any persistence — the gate that presents the
// sign-in / sign-up choice is part of the app entry point (App.tsx), not of
// this provider.
//
// Single-credential design: the account password doubles as the vault key.
// It is held in memory (never persisted) and handed to the vault store for
// PBKDF2 -> AES-GCM after sign-in / email-code confirmations. The auth layer
// never touches the encrypted vault itself — only the password that keys it.
//
// Password recovery (Task 019): GoTrue email recovery links land back on
// this app (?code=…&type=recovery); detectSessionInUrl (services/supabase.ts)
// exchanges the code and emits PASSWORD_RECOVERY, which arms `pendingRecovery`
// — App then shows RecoveryGate (set new password + vault reconciliation)
// instead of the lock screen.
// ============================================================================

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { User } from '@supabase/supabase-js';
import { getSupabase, isCloudEnabled } from '../services/supabase';

export const SIGNUP_PENDING_NOTICE = 'If a new account can be created for this email, check your inbox for a confirmation link. If you already have an account, sign in or reset your password.';

export interface AuthStore {
  /** Cloud (Supabase) is configured and reachable as a client. */
  cloudAvailable: boolean;
  /** Current signed-in user, or null when logged out. */
  user: User | null;
  /** True while restoring an existing session on first load. */
  restoring: boolean;
  lastError: string | null;

  /**
   * The account password that just authenticated this session. In-memory
   * only (never written to storage). This is also the vault encryption key —
   * the store re-encrypts and auto-unlocks the vault with it.
   */
  accountPassword: string | null;
  /** Store the account password for the current session (in memory only). */
  setAccountPassword: (p: string) => void;

  /**
   * The Supabase session access token (JWT), or null when signed out.
   * Consumed by the unload-time keepalive vault flush (cloudVault): a raw
   * PostgREST upsert carrying this token is the only way to persist the last
   * encrypted blob when the tab closes mid-save.
   */
  accessToken: string | null;

  signUp: (email: string, password: string, displayName: string) => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: (scope?: 'local' | 'global') => Promise<void>;
  /** Change the Supabase auth password (used by the vault-key migration). */
  updateAccountPassword: (current: string, next: string) => Promise<void>;
  verifyAccountPassword:(current:string)=>Promise<void>;
  /**
   * Request a GoTrue password-recovery email. The recovery link lands back on
   * this app (origin + base path), where detectSessionInUrl completes the
   * code exchange and emits PASSWORD_RECOVERY — which arms `pendingRecovery`.
   */
  resetPassword: (email: string) => Promise<void>;
  /**
   * Set the new auth password after a recovery link (updateUser). The new
   * password becomes the in-memory vault key immediately; the vault store's
   * auto-flow reconciles: unlock under it, or create if no row yet.
   */
  resetAccountPassword: (next: string) => Promise<void>;
  /**
   * True while a password-recovery link has just landed and the new password
   * has not been set yet (App shows RecoveryGate). Disarmed on sign-out and
   * by clearRecovery().
   */
  pendingRecovery: boolean;
  /** Dismiss the recovery gate (after the new password is set + vault reconciled). */
  clearRecovery: () => void;
  clearError: () => void;
}

const Ctx = createContext<AuthStore | null>(null);

export function useOptionalAuthStore(): AuthStore | null {
  return useContext(Ctx);
}

export function useAuthStore(): AuthStore {
  const ctx = useOptionalAuthStore();
  if (!ctx) throw new Error('useAuthStore must be used within <AuthProvider>');
  return ctx;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [restoring, setRestoring] = useState(true);
  const [lastError, setLastError] = useState<string | null>(null);
  // The account password that authenticated this session. In-memory only — it
  // is the vault encryption key (PBKDF2 -> AES-GCM), held here so the vault
  // store can auto-create / auto-unlock after sign-in without a second gate.
  const [credential, setAccountPasswordState] = useState<{userId: string; value: string} | null>(null);
  // A late auth event or account switch must never reuse another account's password.
  const accountPassword = credential?.userId === user?.id ? credential?.value ?? null : null;
  // The session access token (JWT), kept in sync for the unload-time
  // keepalive vault flush. A stale token only matters at refresh boundaries;
  // auto-refresh updates it via TOKEN_REFRESHED events, handled below.
  const [accessToken, setAccessToken] = useState<string | null>(null);
  // Armed when a password-recovery link has just landed (PASSWORD_RECOVERY
  // event) and the new password has not been set yet — App shows the
  // RecoveryGate instead of the lock screen, because the vault key is about
  // to change. Mirrored in sessionStorage so a refresh mid-flow re-arms it.
  const [pendingRecovery, setPendingRecovery] = useState<boolean>(() => {
    try { return sessionStorage.getItem('of:pendingRecovery') === '1'; } catch { return false; }
  });

  const setAccountPassword = useCallback((p: string) => setAccountPasswordState(p && user ? {userId: user.id, value: p} : null), [user?.id]);
  // clearRecovery disarms the gate AND drops the sessionStorage mirror so a
  // later refresh starts clean.
  const clearRecovery = useCallback(() => {
    setPendingRecovery(false);
    try { sessionStorage.removeItem('of:pendingRecovery'); } catch { /* ignore */ }
  }, []);
  const cloudAvailable = isCloudEnabled();

  // Restore any persisted session + subscribe to auth changes on mount.
  useEffect(() => {
    if (!cloudAvailable) {
      setRestoring(false);
      return;
    }
    const sb = getSupabase()!;
    let mounted = true;
    // Safety: even if getSession() hangs or rejects (offline, blocked, bot
    // wall), `restoring` must clear so the app can't get stuck on the old
    // local-only screen. 8s is well past a normal restore.
    const watchdog = window.setTimeout(() => {
      if (mounted) setRestoring(false);
    }, 8000);
    sb.auth
      .getSession()
      .then(({ data }) => {
        if (!mounted) return;
        setUser(data.session?.user ?? null);
        setAccessToken(data.session?.access_token ?? null);
        setRestoring(false);
      })
      .catch(() => {
        if (!mounted) return;
        setRestoring(false);
      })
      .finally(() => window.clearTimeout(watchdog));
    const { data: sub } = sb.auth.onAuthStateChange((event, session) => {
      setUser(session?.user ?? null);
      // Keep the token current: SIGNED_IN / TOKEN_REFRESHED both carry a
      // session; SIGNED_OUT has none. This is what the keepalive flush reads.
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'SIGNED_OUT') {
        setAccessToken(session?.access_token ?? null);
      }
      // The recovery email's link lands on this app with ?code=…&type=recovery;
      // detectSessionInUrl (services/supabase.ts) exchanges it on mount and
      // emits PASSWORD_RECOVERY. Arm the recovery gate so App shows the
      // set-new-password screen instead of the lock screen. The
      // sessionStorage mirror re-arms it across a refresh mid-flow.
      if (event === 'SIGNED_OUT') {
        // Auth can discard the local session even if its remote logout failed.
        // Never carry the in-memory password or recovery flag to the next login.
        setAccountPasswordState(null);
        clearRecovery();
      }
      if (event === 'PASSWORD_RECOVERY') {
        setPendingRecovery(true);
        try { sessionStorage.setItem('of:pendingRecovery', '1'); } catch { /* ignore */ }
      }
    });
    return () => {
      mounted = false;
      window.clearTimeout(watchdog);
      sub.subscription.unsubscribe();
    };
  }, [cloudAvailable, clearRecovery]);

  const signUp = useCallback(
    async (email: string, password: string, displayName: string) => {
      setLastError(null);
      const sb = getSupabase();
      if (!sb) throw new Error('Cloud sync is not configured.');
      // The email-confirmation link must land back on THIS app (with ?code=),
      // where detectSessionInUrl completes the session. Always send the live
      // origin + base path — never the Supabase project's default site URL
      // (which often still points at a dev machine).
      const emailRedirectTo =
        window.location.origin + (import.meta.env.BASE_URL || '/');
      const { data, error } = await sb.auth.signUp({
        email,
        password,
        options: {
          data: { display_name: displayName },
          emailRedirectTo,
        },
      });
      if (error) {
        // Keep the same notice for a duplicate that this project reports
        // explicitly, rather than leaking account existence in the UI.
        if (error.code === 'user_already_exists' || error.code === 'email_exists') {
          setLastError(SIGNUP_PENDING_NOTICE);
          return;
        }
        setLastError(error.message);
        throw error;
      }
      // With confirmation enabled GoTrue may return a decoy user for an
      // existing account. No session means no claim of a new account.
      if (!data.session) {
        setLastError(SIGNUP_PENDING_NOTICE);
        return;
      }
      setAccountPasswordState({userId: data.session.user.id, value: password});
    },
    [],
  );

  const signIn = useCallback(async (email: string, password: string) => {
    setLastError(null);
    const sb = getSupabase();
    if (!sb) throw new Error('Cloud sync is not configured.');
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) {
      setLastError(error.message);
      throw error;
    }
    setUser(data.user);
    // Single credential: the password that just signed in is the vault key.
    if (data.user) setAccountPasswordState({userId: data.user.id, value: password});
  }, []);

  const signOut = useCallback(async (scope: 'local' | 'global' = 'global') => {
    const sb = getSupabase();
    // Revoke any per-user device unlock handle BEFORE the session goes away,
    // so a sign-out never leaves a stored key that a different account could
    // later reuse. The handle is keyed by Supabase user id. Cancelling
    // recovery should leave an existing device's per-user unlock handle intact.
    if (sb && scope === 'global') {
      const session = await sb.auth.getSession().catch(() => ({ data: { session: null } }));
      const u = session.data.session?.user?.id;
      if (u) { try { localStorage.removeItem(`ofv:pass:${u}`); } catch { /* ignore */ } }
    }
    if (sb) {
      const { error } = await sb.auth.signOut({ scope });
      if (scope === 'local' && error) throw error;
    }
    setUser(null);
    setLastError(null);
    // Wipe the in-memory vault key on sign-out — zero-trust: nothing
    // survives the session.
    setAccountPasswordState(null);
    // Drop the JWT too so no keepalive flush can fire after sign-out.
    setAccessToken(null);
    // A new sign-in must start clean: a stale armed recovery gate from the
    // previous session must not leak into the next one.
    clearRecovery();
  }, [clearRecovery]);

  const verifyAccountPassword=useCallback(async(current:string)=>{
    const sb=getSupabase();if(!sb)throw Error('Cloud sync is not configured.');
    const prior=(await sb.auth.getSession()).data.session;
    if(!prior?.user.email||!current)throw Error('Sign in again.');
    const {data,error}=await sb.auth.signInWithPassword({email:prior.user.email,password:current});
    if(error||data.user?.id!==prior.user.id)throw Error('Current password is incorrect.');
    setAccountPasswordState({userId:prior.user.id,value:current});
  },[]);

  const updateAccountPassword = useCallback(
    async (current: string, next: string) => {
      await verifyAccountPassword(current);
      const sb = getSupabase();
      if (!sb) throw new Error('Cloud sync is not configured.');
      const { data, error } = await sb.auth.updateUser({
        password: next, current_password:current,
      });
      if (error) {
        setLastError(error.message);
        throw error;
      }
      if (data.user) setUser(data.user);
      // The new password becomes the active vault key.
      if (data.user) setAccountPasswordState({userId: data.user.id, value: next});
    },
    [verifyAccountPassword],
  );

  const resetPassword = useCallback(async (email: string) => {
    setLastError(null);
    const sb = getSupabase();
    if (!sb) throw new Error('Cloud sync is not configured.');
    // The recovery link must land back on THIS app (origin + base path),
    // where detectSessionInUrl completes the code exchange — same rule as the
    // sign-up confirmation link. Never the Supabase project's default site
    // URL. (Option name `redirectTo` per installed @supabase/auth-js 2.117.2.)
    const redirectTo = window.location.origin + (import.meta.env.BASE_URL || '/');
    const { data, error } = await sb.auth.resetPasswordForEmail(email, { redirectTo });
    if (error) {
      setLastError(error.message);
      throw error;
    }
    // GoTrue never reveals whether the account exists (no user-enumeration
    // leak) — success just means the request was accepted.
    void data;
  }, []);

  const resetAccountPassword = useCallback(
    async (next: string) => {
      const sb = getSupabase();
      if (!sb) throw new Error('Cloud sync is not configured.');
      const { data, error } = await sb.auth.updateUser({
        password: next,
      });
      if (error) {
        setLastError(error.message);
        throw error;
      }
      if (data.user) setUser(data.user);
      // The new password becomes the active in-memory vault key. The store's
      // auto-flow picks it up and reconciles the vault: unlock under it, or
      // create a fresh row if none exists for this scope yet.
      if (data.user) setAccountPasswordState({userId: data.user.id, value: next});
      // NOTE: pendingRecovery is intentionally NOT cleared here — the
      // RecoveryGate must stay mounted to finish vault reconciliation.
      // It disarms via clearRecovery() when App's onDone fires.
    },
    [],
  );

  const clearError = useCallback(() => setLastError(null), []);

  const store = useMemo<AuthStore>(
    () => ({
      cloudAvailable,
      user,
      restoring,
      lastError,
      accountPassword,
      setAccountPassword,
      accessToken,
      signUp,
      signIn,
      signOut,
      updateAccountPassword,
      verifyAccountPassword,
      resetPassword,
      resetAccountPassword,
      pendingRecovery,
      clearRecovery,
      clearError,
    }),
    [cloudAvailable, user, restoring, lastError, accountPassword, setAccountPassword, accessToken, signUp, signIn, signOut, updateAccountPassword, verifyAccountPassword, resetPassword, resetAccountPassword, pendingRecovery, clearRecovery, clearError],
  );

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}
