// ============================================================================
// RecoveryGate — set a new password after the "Forgot password?" recovery
// email link lands (Task 019).
//
// Shown while `auth.pendingRecovery` is armed: the PASSWORD_RECOVERY event
// fires when the recovery link's ?code= is exchanged on load
// (detectSessionInUrl in services/supabase.ts). Steps:
//   1. Set the new account password (GoTrue updateUser). It immediately
//      becomes the in-memory vault key.
//   2. Reconcile the vault under the new key:
//        - 'unlocked'  -> old key happened to match, or a device handle opened
//                         it. Done.
//        - 'creating'  -> no vault row existed for this account yet: create a
//                         fresh one under the new key. Done.
//        - 'locked'    -> the row exists but was encrypted under the OLD
//                         password; the new key cannot open it (zero-trust:
//                         no server-side recovery). Offer an explicit, two-tap
//                         "erase and start fresh" (wipe the row + new vault).
//        - 'unavailable' -> DB unreachable; retry when back online.
//
// Zero-trust consequence, stated plainly to the user: once you set a new
// password you can only keep your existing data if that new key happens to
// open it (it won't, since it was made under the old key). The only escape
// from truly-forgotten-data is to erase it — irreversible by design.
// ============================================================================

import { useId, useState, type FormEvent } from 'react';
import { useAuthStore } from '../auth/AuthProvider';
import { useVaultStore } from '../store/store';
import { ILock, IShield } from '../icons';

type Stage = 'set' | 'reconcile';
type ReconcileResult = 'idle' | 'escape' | 'unavailable';

export function RecoveryGate({ onDone }: { onDone: () => void }) {
  const auth = useAuthStore();
  const store = useVaultStore();

  const [stage, setStage] = useState<Stage>('set');
  const [result, setResult] = useState<ReconcileResult>('idle');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [eraseArmed, setEraseArmed] = useState(false);
  const [acceptedVaultRisk, setAcceptedVaultRisk] = useState(false);
  const warningId = useId();

  const finish = () => {
    onDone();
  };

  // Password recovery owns reconciliation; ordinary automatic unlock is paused.
  const attemptReconcile = async () => {
    const st = await store.unlock(pw);
    if (st === 'unlocked') {
      finish();
      return;
    }
    if (st === 'creating') {
      // No vault row yet under this account — create a fresh one under the
      // new key, then we're in.
      await store.createVault(pw);
      finish();
      return;
    }
    if (st === 'unavailable') {
      setStage('reconcile');
      setResult('unavailable');
      return;
    }
    // 'locked': the row exists but the new key cannot open it (it was made
    // under the old password). Zero-trust: the only escape is erase+recreate.
    setStage('reconcile');
    setResult('escape');
  };

  const reconcileAfterReset = async () => {
    try {
      await attemptReconcile();
    } catch (ex) {
      setStage('reconcile');
      setResult('unavailable');
      setErr(ex instanceof Error ? ex.message : String(ex));
    }
  };

  const retryReconcile = async () => {
    if (busy) return;
    setBusy(true);
    setErr(null);
    try {
      await reconcileAfterReset();
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (busy) return;
    if (!acceptedVaultRisk) {
      setErr('Confirm that you understand the effect on your old vault.');
      return;
    }
    if (pw.length < 6) {
      setErr('Password must be at least 6 characters.');
      return;
    }
    if (pw2 !== pw) {
      setErr('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      // Step 1: set the new auth password (and the in-memory vault key).
      await auth.resetAccountPassword(pw);
      // Step 2: reconcile the vault under the new key.
      await reconcileAfterReset();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : String(ex));
    } finally {
      setBusy(false);
    }
  };

  const leaveRecovery = async () => {
    if (busy) return;
    setBusy(true);
    setErr(null);
    setEraseArmed(false);
    try {
      // End only the recovery session. Another device may still have
      // the original vault unlocked; do not sign that device out.
      await auth.signOut('local');
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : String(ex));
    } finally {
      setBusy(false);
    }
  };

  // Step 3 (escape): two-tap armed wipe of the unrecoverable row, then a
  // fresh vault under the current password (same pattern as the Settings
  // danger zone).
  const startFresh = async () => {
    if (busy) return;
    if (!eraseArmed) {
      setEraseArmed(true);
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await store.eraseAll();
      await store.createVault(pw);
      finish();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : String(ex));
    } finally {
      setBusy(false);
      setEraseArmed(false);
    }
  };

  // ------------------------------------------------------------------
  // Stage 1: set the new password.
  // ------------------------------------------------------------------
  if (stage === 'set') {
    return (
      <div className="gate">
        <div className="panel">
          <div className="emblem"><IShield size={40} /></div>
          <h1>Set a new password</h1>
          <p id={warningId}>
            <strong>A new password usually cannot unlock your old vault.</strong>{' '}
            Resetting your password changes how you sign in. It does not erase
            your data or change the key that encrypted it. If you can still
            open your vault on another device, back it up there before continuing.
          </p>
          <form onSubmit={submit} noValidate>
            <label className="field">
              <span>New password</span>
              <input
                type="password"
                value={pw}
                onChange={(e) => setPw(e.target.value)}
                placeholder="min 6 characters"
                autoFocus
                autoComplete="new-password"
              />
            </label>
            <label className="field">
              <span>Confirm new password</span>
              <input
                type="password"
                value={pw2}
                onChange={(e) => setPw2(e.target.value)}
                placeholder="repeat it"
                autoComplete="new-password"
              />
            </label>
            <label className="recovery-ack">
              <input
                type="checkbox"
                checked={acceptedVaultRisk}
                onChange={(e) => { setAcceptedVaultRisk(e.target.checked); setErr(null); }}
                aria-describedby={warningId}
                disabled={busy}
              />
              <span>I understand that resetting my password may leave my old vault locked.</span>
            </label>
            <button className="btn" style={{ width: '100%', marginTop: 8 }} disabled={busy || !acceptedVaultRisk} type="submit">
              {busy ? 'Saving…' : 'Set password'}
            </button>
          </form>
          <div className="err" role="status">{err ?? ''}</div>
          <button type="button" className="link" style={{ display: 'block', margin: '12px auto 0' }} disabled={busy} onClick={() => void leaveRecovery()}>
            Cancel reset and sign out
          </button>
        </div>
      </div>
    );
  }

  // ------------------------------------------------------------------
  // Stage 2/3: reconcile result (unrecoverable-data escape, or DB retry).
  // ------------------------------------------------------------------
  return (
    <div className="gate">
      <div className="panel">
        <div className="emblem"><ILock size={40} /></div>

        {result === 'unavailable' ? (
          <>
            <h1>Can't reach your data</h1>
            <p>
              Your new password is saved, but we couldn't finish checking your
              vault — the data store is unreachable. Retry when you're back
              online.
            </p>
            <button className="btn" style={{ width: '100%', marginTop: 8 }} disabled={busy} onClick={() => void retryReconcile()}>
              {busy ? 'Checking…' : 'Try again'}
            </button>
            <button type="button" className="link" style={{ display: 'block', margin: '12px auto 0' }} disabled={busy} onClick={() => void leaveRecovery()}>
              Keep my data and sign out
            </button>
          </>
        ) : (
          <>
            <h1>Old data can't be opened</h1>
            <p>
              Your previous data was encrypted with your old password and
              cannot be recovered with the new one — by design, no copy of the
              key exists on our servers. You can sign out and keep the
              old vault intact while you check for a backup or unlocked device.
            </p>
            <button type="button" className="btn" style={{ width: '100%', marginTop: 8 }} disabled={busy} onClick={() => void leaveRecovery()}>
              Keep my data and sign out
            </button>
            <button
              className={`btn danger sm${eraseArmed ? ' active' : ''}`}
              style={{ width: '100%', marginTop: 8 }}
              disabled={busy}
              onClick={() => void startFresh()}
            >
              {busy
                ? 'Erasing…'
                : eraseArmed
                  ? 'Tap again to erase everything (irreversible)'
                  : 'Erase old data and start fresh'}
            </button>
          </>
        )}

        <div className="err" role="status">{err ?? ''}</div>

        <p className="muted small" style={{ marginTop: 14 }}>
          <IShield size={13} /> Erasing is permanent: your old ciphertext was
          keyed to your previous password and cannot be recovered.
        </p>
      </div>
    </div>
  );
}
