import { ManagedRecoverySettings } from '../components/ManagedRecoverySettings';
import { VaultArchives } from '../components/VaultArchives';
import { NekoAiConnection } from '../components/NekoAiConnection';
import { privateNekoAi, nekoAiClient } from '../services/nekoAiClient';
// ============================================================================
// Settings — preferences, BYOK LLM keys, security and data exports.
// ============================================================================

import { useEffect, useState, useRef } from 'react';
import { useVaultStore } from '../store/store';
import { useLiveData } from '../hooks/useLiveData';
import { useAuthStore } from '../auth/AuthProvider';
import { CURRENCIES } from '../domain/enums';
import { ThemedSelect } from '../components/ThemedSelect';
import { displayPlatformConfig, canReusePlatformKey, makeAdminProbe, platformBaseForSave, validPlatformConfig, type PlatformAiProvider } from '../lib/platformAiConfig';
import type { MemberRow, VaultSyncRow } from '../services/admin';
import { downloadCsv, expensesToCsv, holdingsToCsv } from '../services/exportCsv';
import { pnlToCsv, type ToBase } from '../insights';
import { fxService } from '../services';
import { fingerprintSecret } from '../security/vault';
import { probeLlm, type ProbeResult } from '../lib/llmProbe';


export function SettingsView() {
  const store = useVaultStore();
  const auth = useAuthStore();
  const live = useLiveData();
  const { vault } = store;
  if (!vault) return null;

  const [msg, setMsg] = useState<string | null>(null);

  // change-password form
  const [pwCurrent, setPwCurrent] = useState('');
  const [pwNext, setPwNext] = useState('');
  const [pwNext2, setPwNext2] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwMsg, setPwMsg] = useState<string | null>(null);

  // ---- admin: single shared AI model + member directory. Only the 0003
  // platform-default row matters; there is no per-user BYOK or per-user
  // lock. ----
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [vaultSync, setVaultSync] = useState<VaultSyncRow[]>([]);
  const [adminIds, setAdminIds] = useState<string[]>([]);
  const [adminMsg, setAdminMsg] = useState<string | null>(null);
  // Platform-default LLM (0003 migration) — the one and only AI config.
  const [defProvider, setDefProvider] = useState<PlatformAiProvider>(
    displayPlatformConfig(store.defaultLlm).provider,
  );
  const [defKey, setDefKey] = useState('');
  const [defModel, setDefModel] = useState(displayPlatformConfig(store.defaultLlm).model);
  // 'openai-compat' only: the endpoint's base URL (e.g. https://openrouter.ai/api/v1).
  const [defBaseUrl, setDefBaseUrl] = useState(displayPlatformConfig(store.defaultLlm).baseUrl);
  // Platform-level reasoning effort — the coach + all AI surfaces follow it.
  const [defThinking, setDefThinking] = useState<'low' | 'medium' | 'high'>('medium');
  // A key already sits in the platform-default row; show it masked so the
  // admin does not re-type it and can read the active model.
  const defKeyMasked = canReusePlatformKey(store.defaultLlm,defProvider,defBaseUrl);
  const validSelection = validPlatformConfig(defProvider,defBaseUrl,defModel);
  const [defKeyVisible, setDefKeyVisible] = useState(false);
  const [defBusy, setDefBusy] = useState(false);
  // "Test key" probe — pings the active LLM config (typed values, or the
  // stored key when the field is left blank) with a one-token call so the
  // admin can see WHY a coach/categorizer call would fail (relay down,
  // quota, invalid model) instead of silently falling back to the
  // on-device rule engine.
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ProbeResult | null>(null);
  // Clear a success as soon as the operator edits any part of the request;
  // an earlier async response cannot mark a changed selection ready.
  const testGeneration=useRef(0);
  useEffect(()=>{testGeneration.current++;setTestResult(null);},[defProvider,defModel,defBaseUrl,defKey,defThinking,store.defaultLlm?.updated_at]);

  // Re-sync the provider/model inputs when the saved row changes (e.g. right
  // after a successful save, or on first mount when a default already exists).
  // The key itself is never auto-filled — only a masked indicator is shown —
  // so the raw secret stays out of the visible input.
  useEffect(() => {
    const def = store.defaultLlm;
    if (!def) return;
    const config=displayPlatformConfig(def);
    setDefProvider(config.provider);
    setDefModel(config.model);
    setDefBaseUrl(config.baseUrl);
    setDefThinking(def.thinking === 'low' || def.thinking === 'high' ? def.thinking : 'medium');
  }, [store.defaultLlm]);

  const runKeyTest = async () => {
    const input=makeAdminProbe(store.defaultLlm,defProvider,defBaseUrl,defModel,defKey);
    if(!input){
      setTestResult({ok:false,detail:'Choose a valid endpoint and model, and enter a new key if the provider or endpoint changed.'});
      return;
    }
    const version=++testGeneration.current;
    setTesting(true);
    setTestResult(null);
    let result:ProbeResult;
    try{
      if(privateNekoAi){
        const verified=await nekoAiClient.adminTest(input);
        result=verified.ok?{ok:true,detail:'Synthetic chat verified through the live AI adapter.'}:{ok:false,detail:'Chat verification failed.'};
      }else{
        // Local-only/legacy application path. Do not reuse a stored key for a
        // different destination, and never report provider error bodies.
        const keySource=input.key??(defKeyMasked?store.defaultLlm?.api_key:'');
        if(!keySource)throw Error('Enter an API key.');
        const tested=await probeLlm({provider:defProvider,apiKey:keySource,model:input.model,baseUrl:input.baseUrl??undefined,thinking:defThinking});
        result=tested.ok?{ok:true,detail:'Local connection verified.'}:{ok:false,detail:'Could not verify the local AI connection.'};
      }
    }catch(e){result={ok:false,detail:e instanceof Error?e.message:'Could not verify the AI connection.'};}
    finally{setTesting(false);}
    if(testGeneration.current===version)setTestResult(result);
  };

  const myUserId = auth.user?.id ?? '';

  const refreshAdmin = async () => {
    if (!store.isAdminUser || !auth.cloudAvailable || !auth.user) return;
    const [ms, vs, ids] = await Promise.all([
      store.adminMembers(),
      store.adminVaultSync(),
      store.adminIds(),
    ]);
    setMembers(ms);
    setVaultSync(vs);
    setAdminIds(ids);
  };

  useEffect(() => {
    void refreshAdmin();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.isAdminUser, auth.cloudAvailable, auth.user?.id]);

  const saveDefaultLlm = async () => {
    if(!validSelection || (defProvider!=='none'&&!defKey.trim()&&!defKeyMasked)){
      setAdminMsg('Choose a valid model and approved endpoint. Enter a new key if the provider or endpoint changed.');
      return;
    }
    const safeBase=platformBaseForSave(defProvider,defBaseUrl);
    setDefBusy(true);
    setAdminMsg(null);
    const k = defKey.trim();
    if (defProvider === 'none') {
      const ok = await store.adminSetLlmDefault('none', '', '', '');
      setDefBusy(false);
      if (ok) {
        setAdminMsg('Admin AI model cleared. Coach will use on-device rules.');
        window.dispatchEvent(new Event('neko-ai-config-changed'));
        void refreshAdmin();
      } else setAdminMsg('Could not update - you may not be an admin, or the 0003 migration has not been applied yet.');
      return;
    }
    if (!k) {
      // No key typed: fall back to the already-stored key (if any) so the
      // admin can edit the model without re-entering the secret.
      const existing = defKeyMasked ? store.defaultLlm?.api_key : '';
      if (!existing) {
        setDefBusy(false);
        setAdminMsg('An API key is required to set the AI model.');
        return;
      }
      // Re-save with the existing key unchanged (fingerprint it, keep it verbatim).
      const existingFinger = store.defaultLlm!.key_finger || (await fingerprintSecret(existing).catch(() => ''));
      const okReuse = await store.adminSetLlmDefault(defProvider, existing, defModel.trim(), existingFinger, safeBase, defThinking);
      setDefBusy(false);
      if (okReuse) {
        setAdminMsg(
          `AI model saved (${defProvider}) - kept the existing stored key (key …${existingFinger}). ` +
          (privateNekoAi ? 'The default is available to signed-in chat users without a personal connection.' : 'The model is available to admins only.'),
        );
        setDefKey('');
        window.dispatchEvent(new Event('neko-ai-config-changed'));
        void refreshAdmin();
      } else setAdminMsg('Could not update - you may not be an admin, or the 0003 migration has not been applied yet.');
      return;
    }
    const finger = await fingerprintSecret(k);
    const ok = await store.adminSetLlmDefault(defProvider, k, defModel.trim(), finger, safeBase, defThinking);
    setDefBusy(false);
    if (ok) {
      setAdminMsg(
        `AI model saved: ${defProvider}${defModel.trim() ? ' (' + defModel.trim() + ')' : ''} (key …${finger}). ` +
        (privateNekoAi ? 'The default is available to signed-in chat users without a personal connection.' : 'The model is available to admins only.'),
      );
      setDefKey('');
      window.dispatchEvent(new Event('neko-ai-config-changed'));
      void refreshAdmin();
    } else setAdminMsg('Could not update - you may not be an admin, or the 0003 migration has not been applied yet.');
  };

  const prefs = vault.prefs;

  const changePw = async () => {
    if (pwNext !== pwNext2) {
      setPwMsg('New passwords do not match.');
      return;
    }
    setPwBusy(true);
    setPwMsg(null);
    try {
      await store.changePassword(pwCurrent, pwNext);
      setPwCurrent('');
      setPwNext('');
      setPwNext2('');
      setPwMsg(store.managedRecovery?'Password changed. Your recovery key and data are unchanged.':'Password changed. The vault was re-encrypted under the new key.');
    } catch (e) {
      setPwMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setPwBusy(false);
    }
  };

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">Settings</h1>
      </div>

      <div className="stack-col">
        <div className="grid-2" style={{ alignItems: 'start' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20, minWidth: 0 }}>
            <div className="card">
              <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>Preferences</h2>
              <label className="field"><span>Display name</span>
                <input value={prefs.displayName} onChange={(e) => store.setPrefs({ displayName: e.target.value })} />
              </label>
              <label className="field"><span>Base currency (all totals convert to this)</span>
                <ThemedSelect
                  value={prefs.baseCurrency}
                  onChange={(v: string) => store.setPrefs({ baseCurrency: v })}
                  options={CURRENCIES.map((c) => ({ value: c.code, label: `${c.code} — ${c.name}` }))}
                  aria-label="Base currency"
                />
              </label>
              <div className="list" style={{ marginTop: 12 }}>
                <label className="row">
                  <span>Suggest categories for new expenses</span>
                  <span className="switch">
                    <input type="checkbox" checked={prefs.autoCategorize} onChange={(e) => store.setPrefs({ autoCategorize: e.target.checked })} />
                    <span className="track" aria-hidden="true" />
                  </span>
                </label>
                <label className="row">
                  <span>Show spending and portfolio insights</span>
                  <span className="switch">
                    <input type="checkbox" checked={prefs.advisorRules} onChange={(e) => store.setPrefs({ advisorRules: e.target.checked })} />
                    <span className="track" aria-hidden="true" />
                  </span>
                </label>
              </div>
            </div>

            <div className="card">
              <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>Account &amp; Sync</h2>
              {auth.cloudAvailable ? (
                auth.user ? (
                  <>
                    <div className="list">
                      <div className="row">
                        <span>Signed in</span>
                        <span className="muted small">{auth.user.email}</span>
                      </div>
                      <div className="row">
                        <span>Vault sync</span>
                        <span className="badge">
                          {store.syncState === 'synced' ? 'synced' : store.syncState === 'error' ? 'error' : store.syncState}
                        </span>
                      </div>
                    </div>
                    <p className="muted small" style={{ marginTop: 8 }}>
                      Your encrypted vault is stored in the database under this
                      {auth.user.user_metadata?.display_name
                        ? ` ${auth.user.user_metadata.display_name}'s`
                        : ''}{' '}
                      account ({auth.user.email}). Financial records are stored encrypted.
                    </p>
                  </>
                ) : (
                  <p className="muted small" style={{ margin: 0 }}>
                    Not signed in. Sign in or create an account at the top of the
                    app to load your vault from the database.
                  </p>
                )
              ) : (
                <p className="muted small" style={{ margin: 0 }}>
                  You’re in a temporary session. Refreshing or closing this tab clears your entries.
                  Export your transactions above to keep a copy.
                </p>
              )}
            </div>

            <div className="card">
              <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>Data &amp; Export</h2>
              <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
                {auth.cloudAvailable && <button className="btn ghost sm" onClick={() => store.lock()}>Lock vault now</button>}
                <button
                  className="btn ghost sm"
                  onClick={() => downloadCsv('nekopocket-expenses.csv', expensesToCsv(vault.expenses))}
                >
                  Export transactions CSV
                </button>
                <button
                  className="btn ghost sm"
                  onClick={() => downloadCsv('nekopocket-investments.csv', holdingsToCsv(vault.holdings, vault.accounts))}
                >
                  Export investments CSV
                </button>
                {vault.disposals && vault.disposals.length > 0 && store.entitlements.has('csv-export-pnl') && (
                  <button
                    className="btn ghost sm"
                    onClick={() => {
                      const base = vault.prefs.baseCurrency;
                      const disposals = vault.disposals ?? [];
                      const toBase: ToBase = (amt, from) => {
                        if (from === base) return amt;
                        if (!live.fx) return amt;
                        try { return fxService.toBase(amt, from, live.fx); }
                        catch { return amt; }
                      };
                      downloadCsv('nekopocket-pnl.csv', pnlToCsv(disposals, toBase, base));
                    }}
                  >
                    Export P&amp;L CSV
                  </button>
                )}
              </div>
              <p className="muted small" style={{ marginTop: 10, marginBottom: 0 }}>
                {vault.expenses.length} expenses · {vault.holdings.length} holdings · {vault.accounts.length} accounts · updated {new Date(vault.updatedAt).toLocaleString()}
              </p>
            </div>

            {auth.cloudAvailable && auth.user && <ManagedRecoverySettings key={store.scope} enabled={store.managedRecovery} hasFreshPassword={!!auth.accountPassword} onChange={store.setManagedRecovery} onSignIn={()=>void auth.signOut('local')}/>}
            {auth.cloudAvailable && <VaultArchives scope={store.scope} key={store.scope}/>}
            <div className="card">
              <h2 style={{ margin: '0 0 10px', fontSize: 16 }}>Plan</h2>
              <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div className="title">
                    {store.tier === 'pro' ? 'Pro' : 'Free'}
                    {store.tier === 'pro' ? <span className="chip sm ok" style={{ marginLeft: 8 }}>Active</span> : null}
                  </div>
                  <div className="meta muted small">
                    {store.tier === 'pro'
                      ? 'All Pro features unlocked.'
                      : 'Upgrade for LLM coach, P&L export, rebalance alerts, and more.'}
                  </div>
                </div>
                {store.tier !== 'pro' ? (
                  <span className="muted small">Paid upgrades are not available during the beta.</span>
                ) : null}
              </div>
            </div>

          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 20, minWidth: 0 }}>
            {auth.cloudAvailable && auth.user && (
              <div className="card">
                <h2 style={{ margin: '0 0 8px', fontSize: 16 }}>Change Password</h2>
                <p className="muted small">
                  {store.managedRecovery?'Your data has a separate recovery key. Changing your password does not change your encrypted data.':'In private mode, changing your password also rotates your vault encryption key.'} At least 6 characters, must differ from the current one.
                </p>
                <label className="field"><span>Current password</span>
                  <input type="password" value={pwCurrent} onChange={(e) => setPwCurrent(e.target.value)} placeholder="••••••••" autoComplete="current-password" />
                </label>
                <label className="field"><span>New password</span>
                  <input type="password" value={pwNext} onChange={(e) => setPwNext(e.target.value)} placeholder="min 6 characters" autoComplete="new-password" />
                </label>
                <label className="field"><span>Confirm new password</span>
                  <input type="password" value={pwNext2} onChange={(e) => setPwNext2(e.target.value)} placeholder="repeat new password" autoComplete="new-password" />
                </label>
                <button
                  className="btn sm"
                  style={{ marginTop: 10 }}
                  disabled={pwBusy || !pwCurrent || !pwNext || !pwNext2}
                  onClick={() => void changePw()}
                >
                  {pwBusy ? 'Re-encrypting…' : 'Change password'}
                </button>
                {pwMsg && <div className="small muted" style={{ marginTop: 8 }}>{pwMsg}</div>}
              </div>
            )}

          </div>
        </div>

        {privateNekoAi && auth.user && <NekoAiConnection key={auth.user.id} />}
      </div>
      <details className="card settings-advanced">
        <summary>Advanced settings</summary>
        <div className="grid-2">
          <div className="card">
            <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>AI Assistant</h2>
            {store.llmConfig ? (
              <div className="notice" style={{ borderColor: 'var(--ok, #2e7d32)' }}>
                <div className="small" style={{ fontWeight: 600, marginBottom: 6 }}>
                  {store.isAdminUser ? 'AI engine (admin-managed)' : 'AI engine'}
                </div>
                <p className="muted small" style={{ margin: 0, marginBottom: 10 }}>
                  {store.isAdminUser
                    ? 'The admin controls below manage the admin-only model for Coach.'
                    : 'Coach uses on-device rules for your account.'}
                </p>
                <div className="list">
                  {store.isAdminUser ? (
                    <>
                      <div className="row"><span>Provider</span><span className="badge">{store.llmConfig.provider}</span></div>
                      {store.llmConfig.model && (
                        <div className="row"><span>Model</span><span className="muted small">{store.llmConfig.model}</span></div>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="row"><span>Provider</span><span className="badge">On-device rules</span></div>
                    </>
                  )}
                </div>
              </div>
            ) : (
              <p className="muted small" style={{ margin: 0 }}>
                Coach uses on-device rules unless an admin enables their own model.
              </p>
            )}
            {store.error && (
              <div className="card" style={{ marginTop: 10, borderColor: 'var(--bad)' }}>
                <div className="small" style={{ color: 'var(--bad)' }}>{store.error}</div>
                <button className="btn ghost sm" style={{ marginTop: 6 }} onClick={() => store.retrySync()}>
                  Retry cloud save
                </button>
              </div>
            )}
          </div>

          <div className="card">
            <h2 style={{ margin: '0 0 8px', fontSize: 16 }}>Vault encryption</h2>
            <p className="muted small" style={{ margin: 0 }}>
              NekoPocket encrypts vault records in your browser with AES-256-GCM before cloud storage.
              {store.managedRecovery?'Automatic recovery is enabled. Your separate data key is protected by Supabase Vault and recoverable through your verified account.':'Private mode: the vault key is derived from your password.'}
            </p>
          </div>

        </div>

        {store.isAdminUser && auth.cloudAvailable && auth.user && (
          <section style={{ marginTop: 24, paddingTop: 24, borderTop: '1px solid var(--line)' }} aria-label="Admin AI model control">
            <div className="row" style={{ marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
              <div>
                <div className="page-badge" style={{ marginBottom: 6 }}>
                  <span className="dot" /> Admin Console
                </div>
                <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>AI Model Control</h2>
                <p className="small muted" style={{ margin: '4px 0 0' }}>
                  {privateNekoAi ? 'Shared default for signed-in chat users without a personal connection. Vault lookups stay on-device.' : 'This model is available to admins only. Other users use on-device rules.'}
                </p>
              </div>
              <span className={`chip sm${store.defaultLlm && store.defaultLlm.provider !== 'none' ? ' ok' : ''}`}>
                {store.defaultLlm && store.defaultLlm.provider !== 'none'
                  ? `Active: ${displayPlatformConfig(store.defaultLlm).provider === 'openai-compat' ? 'OpenAI-compatible' : displayPlatformConfig(store.defaultLlm).provider}${store.defaultLlm.model ? ` · ${store.defaultLlm.model}` : ''}`
                  : 'On-Device Rules (free)'}
              </span>
            </div>

            <div className="grid-2" style={{ alignItems: 'start' }}>
              {/* Left: Provider, API Key, Gemini/Model Presets, Save & Test */}
              <div className="card">
                <div className="row" style={{ marginBottom: 12 }}>
                  <h2 style={{ margin: 0, fontSize: 16 }}>Platform AI Provider</h2>
                  {defKeyMasked && defProvider !== 'none' && (
                    <span className="chip sm ok">Key Stored · …{(store.defaultLlm?.key_finger ?? '').slice(-8)}</span>
                  )}
                </div>

                <label className="field"><span>Provider</span>
                  <ThemedSelect
                    value={defProvider}
                    onChange={(v: string) => {
                      const next = v as PlatformAiProvider;
                      if(next!==defProvider)setDefKey('');
                      setDefProvider(next);
                      setTestResult(null);
                      if (next === 'gemini' && !defModel.startsWith('gemini-')) setDefModel('gemini-2.5-flash');
                      else if (next === 'openai' && !defModel.startsWith('gpt-')) setDefModel('gpt-4o-mini');
                      else if (next === 'anthropic' && !defModel.startsWith('claude-')) setDefModel('claude-sonnet-4-20250514');
                      else if (next === 'openai-compat') {setDefBaseUrl('');setDefModel('');}
                    }}
                    options={[
                      { value: 'none', label: 'None (on-device rules)' },
                      { value: 'gemini', label: 'Google Gemini API (AI Studio)' },
                      { value: 'openai', label: 'OpenAI' },
                      { value: 'anthropic', label: 'Anthropic' },
                      { value: 'openai-compat', label: 'OpenAI Compatible (custom endpoint)' },
                    ]}
                    aria-label="LLM provider"
                  />
                </label>

                {defProvider !== 'none' && (
                  <>
                    {defProvider === 'openai-compat' && (
                      <label className="field">
                        <span>Base URL (OpenAI-compatible endpoint)</span>
                        <input
                          value={defBaseUrl}
                          onChange={(e) => {if(e.target.value!==defBaseUrl)setDefKey('');setDefBaseUrl(e.target.value);}}
                          placeholder="https://openrouter.ai/api/v1"
                          autoComplete="off"
                        />
                        <span className="muted small" style={{ marginTop: 4 }}>
                          Enter an approved HTTPS API base, such as <code>https://api.adacode.ai/v1</code>,
                          <code> https://api.deepseek.com/v1</code>, or <code>https://openrouter.ai/api/v1</code>.
                          A new endpoint or provider requires its own key.
                        </span>
                      </label>
                    )}
                    <label className="field">
                      <span>
                        {defProvider === 'gemini' ? 'Gemini API Key (AI Studio)' : 'API Key'}
                      </span>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        <input
                          type={defKeyVisible ? 'text' : 'password'}
                          value={defKey}
                          onChange={(e) => setDefKey(e.target.value)}
                          placeholder={
                            defKeyMasked
                              ? 'Already stored — leave blank to keep'
                              : defProvider === 'gemini'
                                ? 'AIza… or AQ…'
                                : defProvider === 'anthropic'
                                  ? 'sk-ant-…'
                                  : 'sk-…'
                          }
                          autoComplete="off"
                          style={{ flex: 1, minWidth: 0 }}
                        />
                        <button
                          type="button"
                          className="btn ghost sm"
                          onClick={() => setDefKeyVisible((v) => !v)}
                          style={{ flex: 'none' }}
                        >
                          {defKeyVisible ? 'Hide' : 'Show'}
                        </button>
                      </div>
                    </label>

                    <label className="field"><span>Thinking mode</span>
                      <ThemedSelect
                        value={defThinking}
                        onChange={(v: string) => setDefThinking(v as 'low' | 'medium' | 'high')}
                        options={[
                          { value: 'low', label: 'Low — fast, concise, answer-first' },
                          { value: 'medium', label: 'Medium — balanced reasoning (recommended)' },
                          { value: 'high', label: 'High — deepest reasoning, slower' },
                        ]}
                        aria-label="Thinking mode"
                      />
                      <span className="muted small" style={{ marginTop: 4 }}>
                        Applies where supported by the provider. OpenAI-compatible live chat uses protocol defaults to avoid unsupported thinking parameters.
                      </span>
                    </label>

                    <label className="field"><span>Model</span>
                      <input
                        value={defModel}
                        onChange={(e) => setDefModel(e.target.value)}
                        placeholder={
                          defProvider === 'gemini'
                            ? 'gemini-2.5-flash'
                            : defProvider === 'openai'
                              ? 'gpt-4o-mini'
                              : defProvider === 'anthropic'
                                ? 'claude-sonnet-4-20250514'
                                : 'provider-specific, e.g. deepseek-v4.1-flash'
                        }
                      />
                    </label>

                    {(() => {
                      const presets: Record<string, { id: string; label: string }[]> = {
                        gemini: [
                          { id: 'gemini-2.5-flash', label: '2.5 Flash (Recommended)' },
                          { id: 'gemini-2.5-pro', label: '2.5 Pro' },
                          { id: 'gemini-2.0-flash', label: '2.0 Flash' },
                        ],
                        openai: [
                          { id: 'gpt-4o-mini', label: 'gpt-4o-mini' },
                          { id: 'gpt-4.1-mini', label: 'gpt-4.1-mini' },
                          { id: 'gpt-4o', label: 'gpt-4o' },
                        ],
                        anthropic: [
                          { id: 'claude-sonnet-4-20250514', label: 'Claude Sonnet 4' },
                          { id: 'claude-3-5-haiku-latest', label: 'Claude 3.5 Haiku' },
                        ],
                      };
                      const list = presets[defProvider] ?? [];
                      if (list.length === 0) return null;
                      return (
                        <div className="preset-chips" style={{ marginTop: 8 }}>
                          {list.map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              className={`preset-btn${defModel.trim() === p.id ? ' on' : ''}`}
                              onClick={() => setDefModel(p.id)}
                            >
                              {p.label}
                            </button>
                          ))}
                        </div>
                      );
                    })()}
                  </>
                )}

                <div className="row" style={{ marginTop: 14, gap: 8, flexWrap: 'wrap' }}>
                  <button
                    className="btn sm"
                    style={{ flex: 1 }}
                    disabled={defBusy || testing || !validSelection || (defProvider !== 'none' && !defKey.trim() && !defKeyMasked)}
                    onClick={() => void saveDefaultLlm()}
                  >
                    {defBusy ? 'Saving…' : defProvider === 'none' ? 'Clear AI Model' : 'Save AI Model'}
                  </button>
                  {defProvider !== 'none' && (
                    <button
                      className="btn ghost sm"
                      disabled={testing || defBusy || !validSelection || (!defKey.trim() && !defKeyMasked)}
                      onClick={() => void runKeyTest()}
                    >
                      {testing ? 'Testing…' : 'Test Connection'}
                    </button>
                  )}
                </div>

                {(testResult || adminMsg) && (
                  <div
                    className="subpanel"
                    style={{
                      marginTop: 12,
                      borderColor: testResult
                        ? (testResult.ok ? 'var(--good)' : 'var(--bad)')
                        : 'var(--line)',
                    }}
                  >
                    {testResult && (
                      <div
                        className="small"
                        style={{
                          color: testResult.ok ? 'var(--good)' : 'var(--bad)',
                          fontWeight: 600,
                        }}
                      >
                        {testResult.ok
                          ? (privateNekoAi ? 'Connection verified — live chat adapter responded.' : 'Local AI connection verified.')
                          : `Connection failed: ${testResult.detail}`}
                      </div>
                    )}
                    {adminMsg && (
                      <div className="small muted" style={{ marginTop: testResult ? 6 : 0 }}>
                        {adminMsg}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Right: Registered Users & Vault Sync */}
              <div className="card">
                <div className="row" style={{ marginBottom: 12 }}>
                  <div>
                    <h2 style={{ margin: 0, fontSize: 16 }}>Users &amp; Vault Sync</h2>
                    <div className="small muted">{members.length} registered {members.length === 1 ? 'account' : 'accounts'}</div>
                  </div>
                  <button type="button" className="btn ghost sm" onClick={() => void refreshAdmin()}>
                    Refresh
                  </button>
                </div>

                {members.length === 0 ? (
                  <div className="empty">No members registered yet.</div>
                ) : (
                  <div className="list" style={{ marginTop: 0 }}>
                    {members.map((m) => {
                      const isThisAdmin = adminIds.includes(m.user_id);
                      const isSelf = m.user_id === myUserId;
                      const syncRow = vaultSync.find((v) => v.user_id === m.user_id);
                      return (
                        <div key={m.user_id} className="item">
                          <div className="grow" style={{ minWidth: 0 }}>
                            <div className="title" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <span>{m.display_name || m.email}</span>
                              {isThisAdmin && <span className="chip sm ok">admin</span>}
                              {isSelf && <span className="chip sm">you</span>}
                            </div>
                            <div className="meta" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {m.email}
                              {syncRow ? ` · synced ${new Date(syncRow.updated_at).toLocaleDateString()}` : ' · no vault yet'}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </section>
        )}
      </details>
    </>
  );
}
