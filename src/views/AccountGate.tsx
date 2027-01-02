// ============================================================================
// AccountGate — multi-user account picker (Supabase email auth).
//
// Shown when a cloud DB is configured and no account is signed in. Data lives
// ONLY in the database (one encrypted vault row per user, RLS-scoped to
// auth.uid()). The account password doubles as the vault key: on first run
// the vault is auto-created under it, on later sign-ins it auto-unlocks.
// There is no second passphrase — one credential, end to end.
//
// "Forgot password?" (Task 019) requests a GoTrue recovery email; the link
// lands back on this app and RecoveryGate handles the rest.
// ============================================================================

import { InstallApp } from '../components/InstallApp';
import { ReportDemoLink } from '../components/ReportDemoLink';
import { useId, useState, type FormEvent } from 'react';
import { SIGNUP_PENDING_NOTICE, useAuthStore } from '../auth/AuthProvider';
import { IShield } from '../icons';

type Mode = 'signin' | 'signup';
const validEmail = (email: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email);

export function AccountGate() {
  const auth = useAuthStore();
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [invalidField, setInvalidField] = useState<'email' | 'password' | null>(null);
  const errorId = useId();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || resetBusy) return;
    const address = email.trim();
    setErr(null);
    setInvalidField(null);
    setResetSent(false);
    auth.clearError?.();
    if (!validEmail(address)) {
      setInvalidField('email');
      setErr('Enter a valid email address.');
      return;
    }
    if (!password || (mode === 'signup' && password.length < 6)) {
      setInvalidField('password');
      setErr(mode === 'signup' ? 'Use at least 6 characters for your password.' : 'Enter your password.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'signup') {
        await auth.signUp(address, password, name.trim() || address.split('@')[0]);
        // If a session was returned we land on the vault gate automatically.
      } else {
        await auth.signIn(address, password);
      }
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : String(ex));
    } finally {
      setBusy(false);
    }
  };

  // "Forgot password?": request the GoTrue recovery email. GoTrue accepts the
  // request without revealing whether the account exists, so we always show
  // the same confirmation; a real Supabase error (misconfigured, blocked)
  // surfaces in the err slot.
  const forgotPassword = async () => {
    if (busy || resetBusy) return;
    setErr(null);
    setInvalidField(null);
    setResetSent(false);
    if (!validEmail(email.trim())) {
      setInvalidField('email');
      setErr('Enter a valid email address.');
      return;
    }
    setResetBusy(true);
    try {
      await auth.resetPassword(email.trim());
      setResetSent(true);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : String(ex));
    } finally {
      setResetBusy(false);
    }
  };

  // Surface "email confirmation pending" from the sign-up path.
  const notice = mode === 'signup' && auth.lastError === SIGNUP_PENDING_NOTICE ? auth.lastError : null;

  return (
    <div className="gate">
      <div className="panel">
        <div className="emblem account-emblem">
          <img src={`${import.meta.env.BASE_URL}nekopocket-mark.svg`} width="56" height="56" alt="" />
        </div>
        <h1>{mode === 'signin' ? 'Sign in to NekoPocket' : 'Create an account'}</h1>
        <p>
          Each account syncs its own <em>encrypted</em> vault across devices.
          In private mode your password protects your vault. Optional automatic recovery stores a protected data key after your consent. Vault records are encrypted in your browser before syncing. Natural AI can share relevant financial summaries and your messages with your configured AI provider after a one-time privacy choice.
        </p>

        {notice && (
          <div className="notice" role="status">{notice}</div>
        )}

        <form onSubmit={submit} noValidate>
          <label className="field">
            <span>Email</span>
            <input
              type="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (invalidField === 'email') { setInvalidField(null); setErr(null); }
              }}
              aria-invalid={invalidField === 'email' || undefined}
              aria-describedby={invalidField === 'email' ? errorId : undefined}
              placeholder="you@email.com"
              required
              autoComplete="email"
            />
          </label>

          {mode === 'signup' && (
            <label className="field">
              <span>Display name (optional)</span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name"
              />
            </label>
          )}

          <label className="field">
            <span>Password</span>
            <input
              type="password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (invalidField === 'password') { setInvalidField(null); setErr(null); }
              }}
              aria-invalid={invalidField === 'password' || undefined}
              aria-describedby={invalidField === 'password' ? errorId : undefined}
              placeholder="••••••••"
              required
              minLength={mode === 'signup' ? 6 : undefined}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            />
          </label>

          <button className="btn" style={{ width: '100%', marginTop: 8 }} disabled={busy || resetBusy} type="submit">
            {busy ? 'Working…' : mode === 'signin' ? 'Sign in' : 'Create account'}
          </button>
        </form>

        {mode === 'signin' && (
          <button
            className="link"
            style={{ display: 'block', margin: '10px auto 0' }}
            disabled={busy || resetBusy}
            onClick={() => void forgotPassword()}
          >
            {resetBusy ? 'Sending…' : 'Forgot password?'}
          </button>
        )}

        {resetSent && (
          <div className="notice" role="status">
            If that email has an account, a password reset link has been sent.
            Check your inbox (and spam) — the link opens back here, where you
            set the new password.
          </div>
        )}

        <div className="err" id={errorId} role="status">{err ?? ''}</div>

        <button
          className="btn ghost sm"
          style={{ width: '100%', marginTop: 8 }}
          disabled={busy || resetBusy}
          onClick={() => {
            auth.clearError?.();
            setPassword('');
            setErr(null);
            setInvalidField(null);
            setResetSent(false);
            setMode((m) => (m === 'signin' ? 'signup' : 'signin'));
          }}
        >
          {mode === 'signin' ? 'New here? Create an account' : 'Already have one? Sign in'}
        </button>

        <InstallApp />
        <ReportDemoLink />
        <p className="muted small" style={{ marginTop: 12 }}>
          <IShield size={13} /> Supabase handles sign-in. Your financial vault is
          encrypted in your browser before it syncs.
        </p>
      </div>
    </div>
  );
}
