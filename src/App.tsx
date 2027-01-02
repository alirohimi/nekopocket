// ============================================================================
// App shell — crisp top navigation + responsive shell, light/dark theme, tabs.
// ============================================================================

import { useCallback, useEffect, useRef, useState } from 'react';
import { VaultProvider, useVaultStore } from './store/store';
import { AuthProvider, useAuthStore } from './auth/AuthProvider';
import { ToastProvider } from './components/Toast';
import { LiveDataProvider } from './hooks/useLiveData';
import { VaultGate } from './views/VaultGate';
import { AccountGate } from './views/AccountGate';
import { EmergencyPanel } from './views/EmergencyPanel';
import { SavingsGoalsPanel } from './views/SavingsGoalsPanel';
import { RecoveryGate } from './views/RecoveryGate';
import { DashboardView } from './views/DashboardView';
import { ExpensesView, type ActivityEntry, type ExpenseShortcut } from './views/ExpensesView';
import { appTabUrl, isRememberablePortfolioSection, type PageSection } from './navigation/portfolioTabs';
import { InvestmentsView } from './views/InvestmentsView';
import { SettingsView } from './views/SettingsView';
import { CoachView } from './views/CoachView';
import { InstallApp, InstallAppProvider } from './components/InstallApp';
import { FloatingAgent } from './components/FloatingAgent';
import { currencyInfo } from './domain/enums';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SignOutButton } from './components/SignOutButton';
import { IHome, IWallet, ITrend, IGear, ILock, ISun, IMoon, IDots, IShield, IChevron } from './icons';

const MORE_ITEMS = [
  { id: 'emergency', label: 'Emergency fund', ico: IShield, blurb: 'Your essentials buffer and coverage' },
  { id: 'goals', label: 'Savings goals', ico: IWallet, blurb: "Track what you're saving toward" },
  { id: 'settings', label: 'Settings', ico: IGear, blurb: 'Preferences, sync, export and security' },
] as const;

type MoreTab = (typeof MORE_ITEMS)[number]['id'];
type PrimaryTab = 'dashboard' | 'expenses' | 'investments' | 'more';
type Tab = PrimaryTab | MoreTab | 'coach';

const TABS = [
  { id: 'dashboard', label: 'Home', ico: IHome },
  { id: 'expenses', label: 'Activity', ico: IWallet },
  { id: 'investments', label: 'Portfolio', ico: ITrend },
  { id: 'more', label: 'More', ico: IDots },
] as const;

function MoreRow({ item, featured, onOpen }: {
  item: (typeof MORE_ITEMS)[number];
  featured?: boolean;
  onOpen: (tab: Tab) => void;
}) {
  return (
    <button type="button" className={`more-row${featured ? ' more-featured' : ''}`} onClick={() => onOpen(item.id)}>
      <span className="more-ico"><item.ico size={20} /></span>
      <span className="more-txt">
        <span className="more-name">{item.label}</span>
        <span className="more-blurb">{item.blurb}</span>
      </span>
      <IChevron size={16} />
    </button>
  );
}

function readSavedTheme(): 'dark' | 'light' {
  try {
    return localStorage.getItem('of:theme') === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

function Shell() {
  const store = useVaultStore();
  const auth = useAuthStore();
  const readTab = (): Tab => {
    const value = new URLSearchParams(window.location.search).get('page');
    return value === 'coach' || [...TABS, ...MORE_ITEMS].some((item) => item.id === value) ? value as Tab : 'dashboard';
  };
  const [tab, setTab] = useState<Tab>(readTab);
  const lastPortfolio = useRef<{ scope: string; section: PageSection }>();
  const rememberPortfolioSection = useCallback((section: PageSection) => {
    if (isRememberablePortfolioSection(section)) lastPortfolio.current = { scope: store.scope, section };
  }, [store.scope]);
  useEffect(() => {
    const restore = () => setTab(readTab());
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, []);
  const [initialCapture, setInitialCapture] = useState<ActivityEntry>('manual');
  const [coachPrompt, setCoachPrompt] = useState('');
  const [expenseShortcut, setExpenseShortcut] = useState<ExpenseShortcut>();
  const activeTab = tab === 'coach' || MORE_ITEMS.some(({ id }) => id === tab) ? 'more' : tab;
  const openTab = (next: Tab) => {
    setInitialCapture('manual');
    setExpenseShortcut(undefined);
    setCoachPrompt('');
    const previous = lastPortfolio.current;
    const url = appTabUrl(new URL(window.location.href), next, previous?.scope === store.scope ? previous.section : undefined);
    if (url.href !== window.location.href) window.history.pushState({}, '', url);
    setTab(next);
  };
  const openFromHome = (next: Tab) => {
    openTab(next);
    if (next === 'expenses') setInitialCapture('history');
    if (next === 'coach') setCoachPrompt('Explain my spending this month.');
  };
  const openAgentCapture = (mode: ExpenseShortcut['mode']) => {
    openTab('expenses');
    setInitialCapture(mode);
    setExpenseShortcut({ mode });
  };
  const openImport = () => {
    openTab('expenses');
    setInitialCapture('pdf');
  };
  const [theme, setTheme] = useState<'dark' | 'light'>(readSavedTheme);
  const base = store.vault?.prefs.baseCurrency ?? 'MYR';
  const symbol = currencyInfo(base).symbol;
  const cloudOn = auth.cloudAvailable && store.cloudSynced;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('of:theme', theme);
    } catch {
      /* ignore */
    }
  }, [theme]);

  // Auto-lock: disabled on the user's request. The vault stays unlocked on an
  // open session across idle periods. Manual lock (the lock button / "Lock now")
  // and sign-out remain the only ways to re-arm the gate. To re-enable:
  //   window.setTimeout(() => store.lock(), 5 * 60 * 1000) on pointerdown-idle.
  useEffect(() => {
    // no-op — auto-lock intentionally removed
  }, []);

  // Cloud is configured: the account gate (or a brief "restoring session"
  // loader) is the entry point — data lives only in the DB, so the old
  // local-only VaultGate must never flash through while we're waiting on
  // Supabase. Once a user is signed in, the single-credential flow takes
  // over: their password auto-creates (first run) or auto-unlocks (returning)
  // the vault; a refresh or manual lock falls through to the one-field gate.
  if (auth.cloudAvailable) {
    if (auth.restoring) {
      return (
        <div className="gate">
          <div className="panel" style={{ textAlign: 'center', padding: '40px 24px' }}>
            <div style={{ marginBottom: 16, display: 'flex', justifyContent: 'center' }}>
              <span className="spinner" />
            </div>
            <h1>Checking your account…</h1>
            <p className="muted">Restoring your session.</p>
          </div>
        </div>
      );
    }
    if (auth.user === null) {
      return <AccountGate />;
    }
    // The "Forgot password?" recovery link has just landed (PASSWORD_RECOVERY
    // fired on load): collect the new password and reconcile the vault
    // before entering the shell. Disarms via clearRecovery() on onDone.
    if (auth.pendingRecovery) {
      return <RecoveryGate onDone={() => auth.clearRecovery()} />;
    }
    // signed in: the vault auto-unlocks with the account password; a refresh
    // or manual lock lands on the one-field password gate (VaultGate) below.
  }

  if (store.recoverySwitching) return <div className="gate"><div className="panel" role="status"><span className="spinner"/><h1>Securing your account…</h1><p>Keep this page open while the encryption key is updated.</p></div></div>;
  if (store.status !== 'unlocked') return <VaultGate onReady={() => {}} />;

  const moreItem = (id: MoreTab) => MORE_ITEMS.find((i) => i.id === id)!;
  const syncLabel = !cloudOn
    ? 'Temporary session'
    : store.syncState === 'syncing'
      ? 'Syncing…'
      : store.syncState === 'error'
        ? 'Sync error'
        : 'Encrypted & Synced';

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="topbar-brand">
            <div className="topbar-brand-mark">
              <img src={`${import.meta.env.BASE_URL}nekopocket-mark.svg`} width="44" height="44" alt="" />
            </div>
            <div className="topbar-brand-copy">
              <h1>NekoPocket</h1>
              <span className={`status-pill${store.syncState === 'error' ? ' err' : ''}`} role="status">
                <span className="status-dot" aria-hidden="true" />
                <span className="status-currency">{base} ({symbol})</span>
                <span className="status-copy">{syncLabel}</span>
              </span>
            </div>
          </div>

          <nav className="topnav" aria-label="Primary navigation">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`topnav-btn${activeTab === t.id ? ' on' : ''}`}
                aria-current={activeTab === t.id ? 'page' : undefined}
                onClick={() => openTab(t.id)}
              >
                <t.ico size={16} />
                <span>{t.label}</span>
              </button>
            ))}
          </nav>

          <div className="topbar-actions">
            <button
              type="button"
              className="theme-btn"
              onClick={() => setTheme((m) => (m === 'dark' ? 'light' : 'dark'))}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
            >
              {theme === 'dark' ? <ISun size={15} /> : <IMoon size={15} />}
              <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>
            {auth.cloudAvailable && (
              <button
                className="lockbtn"
                title="Lock now"
                aria-label="Lock the app now (wipes in-memory passphrase; re-asked on return)"
                onClick={() => store.lock()}
              >
                <ILock size={16} />
              </button>
            )}
            {auth.cloudAvailable && auth.user && (
              <SignOutButton onSignOut={() => void auth.signOut()} />
            )}
          </div>
        </div>
      </header>

      <main className="content">
        {store.error && store.cloudSynced && (
          <div
            role="alert"
            className="alert-banner"
          >
            <span style={{ flex: 1, minWidth: 180 }}>{store.error}</span>
            <button
              className="btn ghost sm"
              style={{ padding: '4px 12px' }}
              onClick={() => store.retrySync()}
            >
              Retry
            </button>
          </div>
        )}
        {tab === 'dashboard' && (
          <>
            <InstallApp />
            <ErrorBoundary context="Home"><DashboardView onOpenTab={openFromHome} onImport={openImport} /></ErrorBoundary>
          </>
        )}
        {tab === 'expenses' && (
          <ErrorBoundary context="Activity"><ExpensesView initialCapture={initialCapture} shortcut={expenseShortcut} /></ErrorBoundary>
        )}
        {tab === 'investments' && (
          <ErrorBoundary context="Portfolio"><InvestmentsView key={store.scope} onSectionChange={rememberPortfolioSection} /></ErrorBoundary>
        )}
        {tab === 'more' && (
          <>
            <div className="page-head"><h1 className="page-title">More</h1></div>
            <div className="more">
              <div className="more-group-label">Planning</div>
              <div className="card more-card">
                <MoreRow item={moreItem('emergency')} onOpen={openTab} />
                <MoreRow item={moreItem('goals')} onOpen={openTab} />
              </div>
              <div className="card more-card">
                <MoreRow item={moreItem('settings')} onOpen={openTab} />
                <InstallApp />
              </div>
            </div>
          </>
        )}
        {tab === 'emergency' && (
          <ErrorBoundary context="Emergency fund">
            <div className="page-head"><h1 className="page-title">Emergency fund</h1></div>
            <EmergencyPanel />
          </ErrorBoundary>
        )}
        {tab === 'goals' && (
          <ErrorBoundary context="Savings goals">
            <div className="page-head"><h1 className="page-title">Savings goals</h1></div>
            <SavingsGoalsPanel />
          </ErrorBoundary>
        )}
        {tab === 'coach' && (
          <ErrorBoundary context="Coach"><CoachView initialDraft={coachPrompt} /></ErrorBoundary>
        )}
        {tab === 'settings' && (
          <ErrorBoundary context="Settings"><SettingsView /></ErrorBoundary>
        )}
      </main>

      <nav className="tabbar" aria-label="Primary navigation">
        {TABS.map((t) => (
          <button
            key={t.id}
            aria-current={activeTab === t.id ? 'page' : undefined}
            onClick={() => openTab(t.id)}
          >
            <span className="tab-ico"><t.ico size={20} /></span>
            {t.label}
          </button>
        ))}
      </nav>
      {tab !== 'coach' && <FloatingAgent key={store.scope} onCapture={openAgentCapture} />}
    </div>
  );
}

export default function App() {
  // AuthProvider must wrap VaultProvider: the vault store reads the current
  // user id (from auth) to scope both its offline cache and cloud sync.
  return (
    <AuthProvider>
      <VaultProvider>
        <ToastProvider>
          <LiveDataProvider><InstallAppProvider><Shell /></InstallAppProvider></LiveDataProvider>
        </ToastProvider>
      </VaultProvider>
    </AuthProvider>
  );
}
