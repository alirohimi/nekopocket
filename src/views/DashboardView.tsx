import { hasUnverifiedSharePrices } from '../services/quoteIdentity';
// Home — transaction capture and summaries backed by the user’s data.

import { useMemo, useState, useEffect, useRef } from 'react';
import { useVaultStore } from '../store/store';
import { useLiveData } from '../hooks/useLiveData';
import { currencyInfo, formatMoney, EMERGENCY_DEFAULT } from '../domain/enums';
import type { SalaryPeriod } from '../domain/types';
import { runRules, spendOverLastDays, summarizeDashboard, type DashboardSummary } from '../ai';
import {
  computeEmergency,
  forecastCashFlow,
  periodToMonthly,
  budgetReport,
  upcomingBills,
  bestStrategy,
} from '../insights';
import { IPlus, IRefresh, IChevron, ITrend, IWallet } from '../icons';
import Markdown from '../components/Markdown';
import { AreaChart } from '../components/AreaChart';
import { Modal } from '../components/Sheet';
import { TransactionForm } from '../components/TransactionForm';
import { ValuationDetails } from '../components/ValuationDetails';
import { currentMonthSpending } from '../insights/expenses';

type Tab = 'expenses' | 'coach' | 'emergency' | 'goals';

export function DashboardView({ onOpenTab, onImport }: { onOpenTab: (t: Tab) => void; onImport: () => void }) {
  const store = useVaultStore();
  const live = useLiveData();
  const { vault } = store;
  const [addingExpense, setAddingExpense] = useState(false);
  const recentHeading = useRef<HTMLHeadingElement>(null);
  if (!vault) return null;
  const base = vault.prefs.baseCurrency;
  const sym = currencyInfo(base).symbol;
  const now = Date.now();

  const budgets = vault.budgets ?? [];
  const recurring = vault.recurring ?? [];
  const liabilities = useMemo(() => vault.liabilities ?? [], [vault.liabilities]);
  const salary = vault.salary ?? null;
  const hasTransactions = vault.expenses.length > 0;
  const hasExpenses = vault.expenses.some((entry) => entry.category !== 'Income');
  const hasIncome = salary != null || vault.expenses.some((entry) => entry.category === 'Income');
  const recent = useMemo(
    () => [...vault.expenses].sort((a, b) => b.timestamp - a.timestamp).slice(0, 3),
    [vault.expenses],
  );

  const pnl = live.baselinePnl;
  // The invested part of net worth uses exactly the same display valuation
  // as Portfolio, excluding duplicate sleeves. Other assets and debts
  // remain separate components of net worth.
  const nw = useMemo(
    () => {
      const investments = live.valuation?.totalValueBase ?? 0;
      const assetsSum = (vault.assets ?? []).reduce(
        (s, a) => s + (Number.isFinite(a.value) ? a.value : 0),
        0,
      );
      const liabilitiesSum = liabilities.reduce(
        (s, l) => s + (Number.isFinite(l.balance) ? l.balance : 0),
        0,
      );
      return {
        investments,
        assets: assetsSum,
        liabilities: liabilitiesSum,
        net: investments + assetsSum - liabilitiesSum,
        hasData: investments > 0 || vault.holdings.length > 0 || (vault.assets?.length ?? 0) > 0 || liabilities.length > 0,
      };
    },
    [vault, live.valuation, liabilities],
  );

  // The projection starts from net worth and needs income and spending inputs.
  // A declared salary (vault.salary) is the authoritative income rate and
  // overrides the sparse logged-income rate, so the forecast reflects the
  // user's real earnings rather than "income RM21/mo".
  const forecast = useMemo(() => {
    if (!nw.hasData || !hasExpenses || !hasIncome) return null;
    return forecastCashFlow(
      nw.net,
      6,
      vault.expenses,
      recurring,
      base,
      now,
      salary,
    );
  }, [nw, vault.expenses, recurring, base, now, salary, hasExpenses, hasIncome]);

  // K2 — budget report (spend vs cap, per category, this month).
  const budgetLines = useMemo(
    () => (budgets.length ? budgetReport(budgets, vault.expenses, now) : []),
    [budgets, vault.expenses, now],
  );

  // K3 — next-5 upcoming bills.
  const nextBills = useMemo(
    () => upcomingBills(recurring, now, 30).slice(0, 5),
    [recurring, now],
  );

  // K4 — debt payoff (best strategy, total interest, months-to-debt-free).
  const debtPlan = useMemo(() => {
    if (!liabilities.length) return null;
    return bestStrategy(liabilities);
  }, [liabilities]);

  const { total: spentThisMonth, dailyPace, projected, daysInMonth } = currentMonthSpending(vault.expenses, now);
  // Keep the forecast comparison independent of the pace derived from this month's own spend.
  const expectedFromHistory = (spendOverLastDays(vault.expenses, 30, base) / 30) * daysInMonth;

  const advice = useMemo(
    () =>
      runRules({
        expenses: vault.expenses,
        accounts: vault.accounts,
        holdings: vault.holdings,
        quotes: live.quotes,
        prefs: vault.prefs,
      }),
    [vault, live.quotes],
  );

  const topExpenses = useMemo(() => {
    const cutoff = Date.now() - 7 * 86_400_000;
    return vault.expenses
      .filter((e) => e.timestamp >= cutoff && e.category !== 'Income')
      .sort((a, b) => b.baseAmount - a.baseAmount)
      .slice(0, 5);
  }, [vault.expenses]);

  const unverifiedPrices=hasUnverifiedSharePrices(vault.holdings,live.quotes);
  const valued=live.valuation?.accounts.filter(a=>!a.account.isSubView);
  const unresolved=valued?.some(a=>(a.contributionReconciliation?.reviewBase??0)>0)??false;
  const capital=valued?.reduce((s,a)=>s+a.capitalBase,0)??0;
  const profit=valued?.filter(a=>a.capitalBase>0).reduce((s,a)=>s+a.valueBase-a.capitalBase,0)??0;
  const ret=unresolved||unverifiedPrices?null:capital>0?profit/capital*100:pnl?.totalReturnPct??live.portfolio?.totalReturnPct??null;
  const pacePct = expectedFromHistory > 0 ? Math.max(0, Math.min(100, (spentThisMonth / expectedFromHistory) * 100)) : 0;

  // Portfolio meta line: only surface live/cached/uncounted counts when there
  // is something to report (a fresh empty vault would otherwise read
  // "0 live · 0 cached" noise under the hero number).
  const liveCt = live.portfolio?.liveQuoteCount ?? 0;
  const staleCt = live.portfolio?.staleQuoteCount ?? 0;
  const unctd = live.portfolio?.uncounted ?? 0;
  const quoteMeta = live.loading
    ? 'Fetching live quotes…'
    : (liveCt || staleCt || unctd)
      ? `${liveCt} live · ${staleCt} cached${unctd ? ` · ${unctd} uncounted` : ''}`
      : '';
  const fxMeta = live.fxSource === 'offline' ? ' · prices may be slightly delayed' : '';
  const metaLine = [quoteMeta, fxMeta].filter(Boolean).join(' · ');

  const emRes = useMemo(
    () =>
      computeEmergency({
        emergency: vault.emergency ?? EMERGENCY_DEFAULT,
        expenses: vault.expenses,
        accounts: vault.accounts,
        portfolio: live.portfolio,
        fx: live.fx,
        base,
        now: Date.now(),
      }),
    [vault, live.portfolio, live.fx, base],
  );

  const hasOverview = hasTransactions || nw.hasData || emRes.lines.length > 0 || (vault.savingsGoals?.length ?? 0) > 0 ||
    budgets.length > 0 || recurring.length > 0 || salary != null;
  const [aiSummary, setAiSummary] = useState<DashboardSummary | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  // Net-worth time series: auto-capture a snapshot on each dashboard visit
  // (deduped to one point per day by captureNetWorth; capped at 365 points).
  const histRef = useRef('');
  useEffect(() => {
    if (!nw.hasData || live.loading || unverifiedPrices) return;
    // Keep existing history on its original basis; statement overlays are display-only.
    if (!pnl && vault.holdings.length > 0) return;
    const investments = pnl?.accounts.reduce((sum, row) => sum + (row.account.isSubView ? 0 : row.valueBase), 0) ?? 0;
    const signature=JSON.stringify([Math.round(investments*100),nw.assets,nw.liabilities]);
    if(histRef.current===signature)return;
    histRef.current=signature;
    store.captureNetWorth({
      net: investments + nw.assets - nw.liabilities,
      investments,
      assets: nw.assets,
      liabilities: nw.liabilities,
    });
  }, [nw, pnl, store.captureNetWorth, vault.holdings.length, live.loading, unverifiedPrices]);
  const netWorthHistory = useMemo(() => vault.netWorthHistory ?? [], [vault.netWorthHistory]);

  useEffect(() => {
    if (!nw.hasData) return;
    let cancelled = false;
    setAiLoading(true);
    summarizeDashboard(
      {
        expenses: vault.expenses,
        accounts: vault.accounts,
        holdings: vault.holdings,
        quotes: live.quotes,
        prefs: vault.prefs,
      },
      live.portfolio,
      null, // Keep the financial summary on device.
      undefined,
      nw,
      live.valuation,
    )
      .then((s) => { if (!cancelled) setAiSummary(s); })
      .catch(() => { if (!cancelled) setAiSummary(null); })
      .finally(() => { if (!cancelled) setAiLoading(false); });
    return () => { cancelled = true; };
  }, [vault, live.portfolio, live.quotes, live.valuation, nw]);

  const addExpense = (
    <button className="btn" onClick={() => setAddingExpense(true)}>
      <IPlus size={16} /> Add expense
    </button>
  );
  const importStatement = (
    <button className="btn ghost" onClick={onImport}>Import statement</button>
  );
  const transactionSheet = addingExpense && (
    <Modal title="Add transaction" onClose={() => setAddingExpense(false)}>
      <TransactionForm onSaved={() => {
        setAddingExpense(false);
        requestAnimationFrame(() => recentHeading.current?.focus());
      }} />
    </Modal>
  );

  if (!hasOverview) {
    return (
      <>
        <div className="page-head"><h1 className="page-title">Home</h1></div>
        <section className="card home-start" aria-labelledby="home-start-heading">
          <h2 id="home-start-heading">Start tracking your spending</h2>
          <p>Add your first expense or bring in spending from a PDF statement.</p>
          <div className="home-start-actions">{addExpense}{importStatement}</div>
        </section>
        {transactionSheet}
      </>
    );
  }

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">Home</h1>
        <div className="page-controls">{addExpense}{importStatement}</div>
      </div>

      {(hasTransactions || nw.hasData) && (
        <div className="home-summary">
          {hasTransactions && (
            <section className="kpi-card home-spending">
              <h2 className="kpi-card-lbl">Spent this month</h2>
              <div className="kpi-card-val">{formatMoney(spentThisMonth, base)}</div>
              <div className="kpi-card-sub">
                {projected > 0
                  ? `~${formatMoney(dailyPace, base)}/day pace · ${formatMoney(projected, base)} proj.`
                  : 'No spending recorded this month'}
              </div>
            </section>
          )}
          {nw.hasData && (
            <section className="kpi-card">
              <div className="kpi-card-top">
                <h2 className="kpi-card-lbl">Net worth</h2>
                {ret != null && (
                  <span className={`kpi-pct-pill ${ret >= 0 ? 'up' : 'down'}`} title={valued?.some(a=>(a.contributionReconciliation?.pendingBase??0)>0)?"Estimated return · includes unreconciled contribution cash":"Portfolio return vs cost"}>
                    {ret >= 0 ? '+' : ''}{ret.toFixed(1)}%
                  </span>
                )}
              </div>
              <div className="kpi-card-val">{formatMoney(nw.net, base)}</div>
              <div className="kpi-card-sub">
                Invested {formatMoney(nw.investments, base)} · Assets {formatMoney(nw.assets, base)}
                {liabilities.length > 0 && ` · Debts −${formatMoney(nw.liabilities, base)}`}
              </div>
              {unverifiedPrices&&<div className="small muted">Share price verification pending; entry-price estimate only.</div>}
              {unresolved&&<div className="small muted">Return awaiting contribution reconciliation.</div>}
              <ValuationDetails valuation={live.valuation} currency={base} />
            </section>
          )}
        </div>
      )}

      <div className="grid-12">
        {/* Recent activity and charts */}
        <div className="stack-col">
          {recent.length > 0 && (
            <section className="card">
              <div className="card-head">
                <h2 ref={recentHeading} tabIndex={-1}>Recent transactions</h2>
                <button className="btn ghost sm" onClick={() => onOpenTab('expenses')}>
                  View history <IChevron size={14} />
                </button>
              </div>
              <div className="list">
                {recent.map((entry) => (
                  <div className="item" key={entry.id}>
                    <div className="grow">
                      <div className="title">{entry.merchant}</div>
                      <div className="meta">{entry.category}</div>
                    </div>
                    <div className="amt">
                      {entry.category === 'Income' && '+'}{formatMoney(entry.originalAmount, entry.originalCurrency)}
                    </div>
                  </div>
                ))}
              </div>
              {hasExpenses && (
                <button className="btn ghost sm home-coach-btn" type="button" onClick={() => onOpenTab('coach')}>
                  Ask Coach about spending <IChevron size={14} />
                </button>
              )}
            </section>
          )}

          {nw.hasData && (
            <div className="card">
              <div className="card-head">
                <div>
                  <h2>Net Worth Trend</h2>
                  <div className="small muted">Daily snapshot history in {base}</div>
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <button className="btn ghost sm" onClick={live.refresh} disabled={live.loading} title={metaLine || undefined}>
                    <IRefresh size={15} /> {live.loading ? 'Refreshing…' : 'Refresh'}
                  </button>

                </div>
              </div>

              {unverifiedPrices ? <div className="small muted">Trend awaiting verified share prices.</div> : netWorthHistory.length >= 2 ? (
                <AreaChart
                  points={netWorthHistory.map((p) => ({ at: p.at, value: p.net }))}
                  fmt={(v) => formatMoney(v, base)}
                  fmtDate={(at) =>
                    new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
                  }
                  height={180}
                  showRangeChange
                />
              ) : (
                <div className="subpanel">
                  <div className="small muted">
                    Trend chart activates after 2 days of visits — snapshots are captured automatically each time you open Overview.
                  </div>
                </div>
              )}
            </div>
          )}

          {forecast && (
            <div className="card">
              <div className="card-head">
                <div>
                  <h2>6-month net worth projection</h2>
                  <div className="small muted">
                    {forecast.incomeSource === 'salary'
                      ? <>salary {sym}{forecast.monthlyIncome.toFixed(0)}/mo</>
                      : <>income {sym}{forecast.monthlyIncome.toFixed(0)}/mo{!forecast.salarySet && forecast.incomeRowCount === 0 ? ' (none logged)' : ''}</>}
                    {' · '}spend {sym}{forecast.monthlyExpenses.toFixed(0)}/mo
                  </div>
                </div>
                <span className="kpi-tag">
                  {nw.net < 0
                    ? 'Starts below zero'
                    : forecast.firstNegativeMonth != null
                      ? `Turns negative in ~${forecast.firstNegativeMonth} mo`
                      : `Nonnegative through month ${forecast.points.length}`}
                </span>
              </div>
              <div className="fc-bars">
                {forecast.points.map((p) => {
                  const maxAbs = Math.max(1, ...forecast.points.map((x) => Math.abs(x.balance)));
                  const h = Math.max(6, (Math.abs(p.balance) / maxAbs) * 100);
                  const neg = p.balance < 0;
                  return (
                    <div key={p.label} className="fc-col" title={`${p.label}: ${formatMoney(p.balance, base)}`}>
                      <div className={`fc-bar${neg ? ' neg' : ''}`} style={{ height: `${h}%` }} />
                      <div className="fc-lbl">{p.label.slice(5)}</div>
                    </div>
                  );
                })}
              </div>
              <div style={{ marginTop: 14 }}>
                <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                  <span className="small muted">Monthly spend vs expected pace</span>
                  <span className="small muted mono">{Math.round(pacePct)}%</span>
                </div>
                <div className="bar"><i style={{ width: `${pacePct}%` }} /></div>
              </div>
            </div>
          )}

          {topExpenses.length > 3 && (
            <div className="card">
              <div className="card-head">
                <h2>Biggest Spending (7d)</h2>
                <button className="btn ghost sm" onClick={() => onOpenTab('expenses')}>
                  View ledger <IChevron size={14} />
                </button>
              </div>
              <div className="list">
                {topExpenses.map((e) => (
                  <div className="item" key={e.id}>
                    <div className="grow">
                      <div className="title">{e.merchant}</div>
                      <div className="meta">{e.category} · {e.paymentMethod}</div>
                    </div>
                    <div className="amt">{sym}{e.baseAmount.toFixed(2)}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Planning details and insights */}
        <div className="stack-col">
          {nw.hasData && (aiLoading ? (
            <div className="card ai-summary-card">
              <span className="spinner sm" />
              <span className="muted" style={{ marginLeft: 8, fontSize: 13 }}>Getting your summary…</span>
            </div>
          ) : aiSummary ? (
            <div className="card ai-summary-card">
              <div className="ai-summary-header">
                <span className={`chip sm ${aiSummary.source === 'llm' ? 'ok' : ''}`}>
                  {aiSummary.source === 'llm' ? 'AI summary' : 'Quick summary'}
                </span>
              </div>
              <div className="ai-summary-text">
                <Markdown text={aiSummary.text} className="md" />
              </div>
            </div>
          ) : null)}

          <SalaryInputCard baseCurrency={base} store={store} />

          {emRes.lines.length > 0 && (
            <div className="card">
              <div className="card-head">
                <h2>Emergency fund</h2>
                <button className="btn ghost sm" onClick={() => onOpenTab('emergency')}>
                  Manage fund <IChevron size={14} />
                </button>
              </div>
              <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
                <strong style={{ fontSize: 20, fontFamily: 'var(--font-display)' }}>{formatMoney(emRes.reserve, base)}</strong>
                <span className="small muted">
                  {emRes.coverageMonths != null ? `${emRes.coverageMonths.toFixed(1)} mo essentials` : 'No data yet'}
                </span>
              </div>
              {emRes.lines.length > 0 && emRes.target > 0 ? (
                <div style={{ marginTop: 10 }}>
                  <div className="bar"><i style={{ width: `${Math.min(100, Math.round(emRes.pctOfTarget))}%` }} /></div>
                  <div className="small muted" style={{ marginTop: 6 }}>
                    {Math.min(100, Math.round(emRes.pctOfTarget))}% of {formatMoney(emRes.target, base)} goal
                    {emRes.gap > 0 ? ` · need ${formatMoney(emRes.gap, base)}` : ' · goal reached!'}
                  </div>
                </div>
              ) : null}
            </div>
          )}

          {(vault.savingsGoals?.length ?? 0) > 0 && (
            <section className="card">
              <div className="card-head">
                <h2>Savings goals</h2>
                <button className="btn ghost sm" onClick={() => onOpenTab('goals')}>
                  View goals <IChevron size={14} />
                </button>
              </div>
              {(vault.savingsGoals ?? []).map((g) => {
                const pct = g.target > 0 ? Math.min(100, Math.round((g.funded / g.target) * 100)) : 0;
                return (
                  <div className="home-goal" key={g.id}>
                    <div className="row" style={{ marginBottom: 4 }}>
                      <span className="grow small" style={{ fontWeight: 600 }}>{g.name}</span>
                      <span className="small muted">{formatMoney(g.funded, base)} of {formatMoney(g.target, base)}</span>
                    </div>
                    <div className="bar" style={{ height: 5 }}><i style={{ width: `${pct}%` }} /></div>
                  </div>
                );
              })}
            </section>
          )}

          {budgetLines.length > 0 && (
            <div className="card">
              <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>Budgets</h2>
              {budgetLines.map((b) => (
                <div key={b.id} style={{ marginBottom: 10 }}>
                  <div className="row" style={{ marginBottom: 4 }}>
                    <span className="grow small" style={{ fontWeight: 600 }}>{b.category}</span>
                    <span className="small muted">
                      {sym}{b.spent.toFixed(0)} of {sym}{b.cap.toFixed(0)}
                      {b.status === 'over' && <span className="neg" style={{ marginLeft: 6 }}>over</span>}
                      {b.status === 'watch' && <span style={{ marginLeft: 6, color: 'var(--warn)' }}>watch</span>}
                    </span>
                  </div>
                  <div className="bar" style={{ height: 5 }}>
                    <i style={{
                      width: `${Math.min(100, b.pct * 100)}%`,
                      background: b.status === 'over' ? 'var(--bad)' : b.status === 'watch' ? 'var(--warn)' : 'var(--good)',
                    }} />
                  </div>
                </div>
              ))}
            </div>
          )}

          {nextBills.length > 0 && (
            <div className="card">
              <h2 style={{ margin: '0 0 10px', fontSize: 16 }}>Upcoming Bills</h2>
              <div className="list">
                {nextBills.map((b) => (
                  <div key={b.id} className="item">
                    <div className="grow">
                      <div className="title">{b.name}</div>
                      <div className="meta">
                        {b.daysUntilDue < 0
                          ? `${-b.daysUntilDue} days overdue`
                          : b.daysUntilDue === 0
                            ? 'due today'
                            : `due in ${b.daysUntilDue} days`}
                      </div>
                    </div>
                    <div className="amt">{sym}{b.baseAmount.toFixed(0)}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {debtPlan && debtPlan.months > 0 && (
            <div className="card">
              <h2 style={{ margin: '0 0 6px', fontSize: 16 }}>Debt Payoff</h2>
              <div style={{ fontSize: 20, fontWeight: 800, fontFamily: 'var(--font-display)' }}>
                {Math.floor(debtPlan.months / 12) > 0
                  ? `${Math.floor(debtPlan.months / 12)} yr ${debtPlan.months % 12} mo`
                  : `${debtPlan.months} months`}
              </div>
              <div className="small muted" style={{ marginTop: 4 }}>
                {liabilities.length} debt{liabilities.length === 1 ? '' : 's'} · {sym}{debtPlan.totalInterest.toFixed(0)} interest total
              </div>
            </div>
          )}

          {advice.length > 0 && (
            <div className="card">
              <h2 style={{ margin: '0 0 10px', fontSize: 16 }}>Insights &amp; Alerts</h2>
              <div className="list">
                {advice.map((a) => (
                  <div className="item" key={a.id}>
                    <span className={`prio ${a.priority}`} aria-label={`${a.priority} priority`} />
                    <div className="grow">
                      <div className="title">{a.title}</div>
                      <div className="meta">{a.detail}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
      {transactionSheet}
    </>
  );
}

// ============================================================================
// SalaryInputCard — declare a salary so the cashflow forecast uses real
// income instead of the (sparse) logged Income rows. Mobile-first, themed
// components only (.field / .seg / .btn primitives), touch targets >=44px.
//
// Task 011: UX rework of the period handling.
//  - The saved figure is stored as a per-month EQUIVALENT (SalaryProfile
//    contract), but the user may declare it in mo/wk/yr/daily. The input
//    always shows the number in the SELECTED unit, so "yr 10000" and
//    "wk 250" are two views of one value — no ≈-conversion shown, which
//    previously read as a wrong amount when the unit was switched.
//  - The figure is read-only while a salary is saved (editable-only draft
//    confusion is gone): Save applies the edit, Remove clears it, and the
//    action row sits directly under the field.
// ============================================================================

function SalaryInputCard({ baseCurrency, store }: {
  baseCurrency: string;
  store: ReturnType<typeof useVaultStore>;
}) {
  const sym = currencyInfo(baseCurrency).symbol;
  const salary = store.vault?.salary ?? null;

  // Draft state: the amount as the user types it, in the currently selected
  // unit. When a saved figure exists and the unit changes, the draft is
  // re-expressed in the new unit (rounded to sensible precision) so the box
  // never silently keeps showing the per-month number under a "yr" label.
  const [period, setPeriod] = useState<SalaryPeriod>(salary?.period ?? 'monthly');
  const [amount, setAmount] = useState(() =>
    salary ? humanize(unitAmount(salary.amountPerMonth, salary.period ?? 'monthly', salary.period ?? 'monthly')) : ''
  );
  // Whether the draft differs from the saved figure (drives the Save button).
  const [dirty, setDirty] = useState(false);

  /** Re-express the saved figure in unit `p` (used on save-sync + unit switch). */
  const syncAmountToUnit = (p: SalaryPeriod) =>
    salary ? String(humanize(unitAmount(salary.amountPerMonth, salary.period ?? 'monthly', p))) : '';

  // Re-sync the draft only when the SAVED figure changes (e.g. this card
  // just saved, or another surface changed it) — not on period switches.
  useEffect(() => {
    setAmount(syncAmountToUnit(period));
    setDirty(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [salary]);

  const switchPeriod = (p: SalaryPeriod) => {
    setPeriod(p);
    if (salary) {
      // Re-express the saved value in the new unit so the input matches
      // what will be saved. A unit switch is not an edit, so it does not
      // mark the draft dirty.
      setAmount(syncAmountToUnit(p));
    }
  };

  const num = Number(amount);
  const canSave = Number.isFinite(num) && num > 0 && amount.trim() !== '';

  const save = () => {
    if (!canSave) return;
    store.setSalary({
      amountPerMonth: periodToMonthly(num, period),
      period,
      label: 'Salary',
      updatedAt: Date.now(),
    });
    setDirty(false);
  };
  const clear = () => {
    store.setSalary(null);
    setAmount('');
    setDirty(false);
  };

  const monthlyEquiv = canSave ? periodToMonthly(num, period) : 0;
  const monthlyEquivLabel = (m: number) =>
    m >= 100 ? Math.round(m).toLocaleString() : m.toFixed(2).replace(/\.00$/, '');

  // Display the saved figure in its OWN unit (never ≈), plus the /mo
  // equivalent as secondary context so the unit switch can't mislead.
  const savedDisplay = salary
    ? `${sym}${humanize(unitAmount(salary.amountPerMonth, salary.period ?? 'monthly', salary.period ?? 'monthly'))} ${salary.period === 'monthly' ? '/mo' : salary.period === 'weekly' ? '/wk' : salary.period === 'daily' ? '/day' : '/yr'}`
    : '';

  return (
    <div className="card">
      <div className="card-head"><h2>Monthly income</h2></div>
        <label className="field">
          <span className="field-label">
            <IWallet size={15} /> Salary
          </span>
          <div className="row" style={{ gap: 8, alignItems: 'center' }}>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              data-salary-input
              placeholder="e.g. 5000"
              value={amount}
              disabled={salary != null && !dirty}
              onChange={(e) => { setAmount(e.target.value); setDirty(true); }}
              aria-label={`Salary amount per ${period === 'monthly' ? 'month' : period === 'weekly' ? 'week' : period === 'daily' ? 'day' : 'year'}`}
            />
            <div className="seg" role="tablist" aria-label="Salary period">
              {([['monthly', 'mo'], ['weekly', 'wk'], ['yearly', 'yr']] as const).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={period === id}
                  onClick={() => switchPeriod(id)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </label>

        {salary ? (
          <div className="row" style={{ gap: 10, marginTop: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <span className="small muted" style={{ flex: '1 1 180px' }}>
              <span style={{ color: 'var(--text)', fontWeight: 600 }}>{savedDisplay}</span>
              {' '}· ≈ {sym}{monthlyEquivLabel(salary.amountPerMonth)}/mo
            </span>
            <div className="row" style={{ gap: 8 }}>
              {dirty && (
                <button type="button" className="btn sm" onClick={save} aria-label="Save salary">
                  Save
                </button>
              )}
              <button type="button" className="btn ghost sm" onClick={clear} aria-label="Remove saved salary">
                Remove
              </button>
            </div>
          </div>
        ) : canSave ? (
          <div className="row" style={{ gap: 10, marginTop: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <span className="muted small" style={{ flex: '1 1 180px' }}>
              ≈ {sym}{monthlyEquivLabel(monthlyEquiv)}/mo — saved to the forecast
            </span>
            <button type="button" className="btn sm" onClick={save} aria-label="Save salary">
              Save
            </button>
          </div>
        ) : null}
    </div>
  );
}

/** Express a stored per-month equivalent as a figure in the given unit.
 *  The monthly equivalent is the single source of truth, so the raw figure
 *  in unit `to` is perMonth / factor(to) (factor = periodToMonthly(1, to)).
 *  The `from` unit only matters for what the user originally typed, which
 *  already folded into `perMonth` at save time. */
function unitAmount(perMonth: number, _from: SalaryPeriod, to: SalaryPeriod): number {
  return perMonth / (periodToMonthly(1, to) || 1);
}

/** Round a unit amount to human-friendly precision (no float noise). */
function humanize(n: number): string {
  if (!Number.isFinite(n)) return '0';
  return n >= 1000 ? Math.round(n).toLocaleString() : String(Math.round(n * 100) / 100);
}
