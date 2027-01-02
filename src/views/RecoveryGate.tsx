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
//        - 'locked'    -> keep the existing encrypted vault intact and offer sign-out.
//        - 'unavailable' -> retry when back online.
// ============================================================================

import { useId, useState, type FormEvent } from 'react';
import { useAuthStore } from '../auth/AuthProvider';
import { useVaultStore } from '../store/store';
import { ILock, IShield } from '../icons';
import { ArchiveLockedVault } from '../components/ArchiveLockedVault';

type Stage = 'set' | 'reconcile';
type ReconcileResult = 'idle' | 'preserved' | 'unavailable';

export function RecoveryGate({ onDone }: { onDone: () => void }) {
  const auth = useAuthStore();
  const store = useVaultStore();

  const [stage, setStage] = useState<Stage>('set');
  const [result, setResult] = useState<ReconcileResult>('idle');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [previous, setPrevious] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [acceptedVaultRisk, setAcceptedVaultRisk] = useState(false);
  const warningId = useId();

  const finish = () => {
    onDone();
  };

  // Password recovery owns reconciliation; ordinary automatic unlock is paused.
  const attemptReconcile = async () => {
    const st = await store.unlockWithAccountPassword(pw);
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
    // under the old password). Leave the existing ciphertext untouched.
    setStage('reconcile');
    setResult('preserved');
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
    if (!store.managedRecovery && !acceptedVaultRisk) {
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

  const recoverPrevious = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !previous) return;
    setBusy(true);
    setErr(null);
    try {
      const st = await store.recoverVault(previous, pw);
      if (st === 'unlocked') finish();
      else setErr(st === 'unavailable' ? 'Could not confirm the update. Your data remains protected. Try again.' : 'Previous vault password is incorrect.');
    } catch {
      setErr('Could not recover your vault. No data was erased.');
    } finally { setBusy(false); }
  };

  const leaveRecovery = async () => {
    if (busy) return;
    setBusy(true);
    setErr(null);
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
            {store.managedRecovery?<><strong>Automatic recovery is enabled.</strong> Your new password changes how you sign in; your existing encrypted data can be opened through your verified account.</>:<><strong>A new password usually cannot unlock your old vault.</strong> Resetting your password changes how you sign in. It does not erase your data or change the key that encrypted it. If you can still open your vault on another device, back it up there before continuing.</>}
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
            {!store.managedRecovery&&<label className="recovery-ack">
              <input
                type="checkbox"
                checked={acceptedVaultRisk}
                onChange={(e) => { setAcceptedVaultRisk(e.target.checked); setErr(null); }}
                aria-describedby={warningId}
                disabled={busy}
              />
              <span>I understand that resetting my password may leave my old vault locked.</span>
            </label>}
            <button className="btn" style={{ width: '100%', marginTop: 8 }} disabled={busy || store.openingAccount || (!store.managedRecovery&&!acceptedVaultRisk)} type="submit">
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
  // Stage 2: preserve the encrypted data or retry.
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
              Your login password is updated. On this device, we still need the
              password that previously encrypted your data, once only. If you
              remember it, we can safely reconnect your data to your new password.
              Otherwise, keep any unlocked device open and export a backup.
            </p>
            <form onSubmit={recoverPrevious}>
              <label className="field"><span>Previous vault password</span>
                <input type="password" value={previous} onChange={e => setPrevious(e.target.value)} autoComplete="off" />
              </label>
              <button type="submit" className="btn" style={{width:'100%'}} disabled={busy || !previous}>Reconnect my data</button>
            </form>
            <ArchiveLockedVault onArchive={()=>store.archiveLockedVault(pw)} onReady={finish} disabled={busy}/>
            <button type="button" className="link" style={{ display: 'block', margin: '12px auto 0' }} disabled={busy} onClick={() => void leaveRecovery()}>
              Keep my data and sign out
            </button>
          </>
        )}

        <div className="err" role="status">{err ?? ''}</div>

        <p className="muted small" style={{ marginTop: 14 }}>
          <IShield size={13} /> {store.managedRecovery?'Your data key remains protected in managed recovery.':'The previous password is required to open data encrypted under it.'}
        </p>
      </div>
    </div>
  );
}
