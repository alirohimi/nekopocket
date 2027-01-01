// ============================================================================
// VaultGate — the app's zero-trust front door.
//
// Single credential: the account password is the vault key.
//   - First run / returning user who just signed in: auto-creates or auto-
//     unlocks in-memory (no screen shown).
//   - Page refresh / manual lock: shows the one-field unlock screen.
//   - No vault row under the account yet: shows the
//     "Set up your vault" screen — without this the user would spin forever.
//   - DB unreachable: shows a retry screen.
// ============================================================================

import { InstallApp } from '../components/InstallApp';
import { ReportDemoLink } from '../components/ReportDemoLink';
import { useState } from 'react';
import { useVaultStore } from '../store/store';
import { useAuthStore } from '../auth/AuthProvider';
import { IShield, ILock } from '../icons';

export function VaultGate({ onReady }: { onReady: () => void }) {
  const auth = useAuthStore();
  const { status, error, unlock, createVault } = useVaultStore();
  const [pass, setPass] = useState('');
  const [busy, setBusy] = useState(false);
  const [localErr, setLocalErr] = useState<string | null>(null);
  // DB unreachable (network / PostgREST down) — show retry, never wipe.
  if (status === 'unavailable') {
    return (
      <div className="gate">
        <div className="panel">
          <div className="emblem"><ILock size={40} /></div>
          <h1>Locked out</h1>
          <p>{error ?? 'Could not reach your data store. Your encrypted data is intact — retry when the network is back.'}</p>
          <button className="btn ghost sm" onClick={() => location.reload()}>Retry</button>
        </div>
      </div>
    );
  }

  // Auto-unlock / auto-create already ran (or will run): the app renders.
  if (status === 'unlocked') return null;

  if (!auth.cloudAvailable) {
    const startSession = async () => {
      setLocalErr(null);
      setBusy(true);
      try {
        await createVault(crypto.randomUUID());
        onReady();
      } catch (e) {
        setLocalErr(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    };
    return (
      <div className="gate">
        <div className="panel">
          <h1>Start a temporary session</h1>
          <p>Your entries are kept in this tab. Refreshing or closing it clears them.</p>
          <p>To keep a copy, export your transactions from Settings before you leave.</p>
          <button className="btn" type="button" disabled={busy} onClick={() => void startSession()}>
            {busy ? 'Starting…' : 'Start session'}
          </button>
          <InstallApp />
          <ReportDemoLink />
          {(localErr || error) && <div className="err" role="alert">{localErr ?? error}</div>}
        </div>
      </div>
    );
  }

  // A new account has no existing encrypted row. The store rechecks this
  // before creating a vault so password changes cannot overwrite old data.
  if (status === 'creating') {
    const submit = async () => {
      setLocalErr(null);
      setBusy(true);
      try {
        await createVault(pass);
        onReady();
      } catch (e) {
        setLocalErr(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    };
    return (
      <div className="gate">
        <div className="panel">
          <div className="emblem"><IShield size={40} /></div>
          <h1>Set up your vault</h1>
          <p>
            This account has no data yet. Pick a password to create a fresh encrypted vault — you will use it to
            unlock on every new session.
          </p>
          <label className="field">
            <span>Password</span>
            <input
              type="password"
              value={pass}
              onChange={(e) => setPass(e.target.value)}
              placeholder="min 4 characters"
              autoFocus
              autoComplete="new-password"
              onKeyDown={(e) => {
                if (e.key === 'Enter') void submit();
              }}
            />
          </label>
          <button className="btn" style={{ width: '100%', marginTop: 8 }} disabled={busy || pass.length < 4} onClick={submit}>
            {busy ? 'Creating…' : 'Create vault'}
          </button>
          <div className="err">{localErr ?? error ?? ''}</div>
          <InstallApp />
          <p className="muted small" style={{ marginTop: 14 }}>
            <IShield size={13} /> Data is decrypted only in your browser. The
            database never sees plaintext.
          </p>
        </div>
      </div>
    );
  }

  // 'locked': the user has a session but no in-memory key (refresh / lock).
  const submit = async () => {
    setLocalErr(null);
    setBusy(true);
    try {
      await unlock(pass);
      onReady();
    } catch (e) {
      setLocalErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="gate">
      <div className="panel">
        <div className="emblem"><IShield size={40} /></div>
        <h1>Unlock NekoPocket</h1>
        <p>
          Enter your password to decrypt your data locally.
          Your data stays encrypted at rest; the cloud only holds ciphertext.
        </p>

        <label className="field">
          <span>Password</span>
          <input
            type="password"
            value={pass}
            onChange={(e) => setPass(e.target.value)}
            placeholder="••••••••"
            autoFocus
            autoComplete="current-password"
            onKeyDown={(e) => {
              if (e.key === 'Enter') void submit();
            }}
          />
        </label>

        <button className="btn" style={{ width: '100%', marginTop: 8 }} disabled={busy || !pass} onClick={submit}>
          {busy ? 'Decrypting…' : 'Unlock'}
        </button>

        <div className="err">{localErr ?? error ?? ''}</div>
          <InstallApp />

        {auth.cloudAvailable && (localErr ?? error) && (
          <div className="notice" style={{ marginTop: 12 }}>
            No data has been erased. If you reset your password recently, try the password that originally encrypted this vault.
            If another device is still unlocked, keep it open and export a backup there.
          </div>
        )}

        <p className="muted small" style={{ marginTop: 14 }}>
          <IShield size={13} /> Data is decrypted only in your browser. The
          database never sees plaintext.
        </p>
      </div>
    </div>
  );
}
