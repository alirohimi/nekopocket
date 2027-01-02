// ============================================================================
// OmniFlow — live market data + FX hook.
// Fetches fresh rates (er-api -> frankfurter, cached for offline) and batch
// quotes for all holdings, then exposes a computed portfolio summary.
// ============================================================================

import { createContext, createElement, useContext, useEffect, useMemo, useState, useCallback, type ReactNode } from 'react';
import type { QuoteSnapshot } from '../domain/types';
import { fxService, marketDataService, type RatesForBase } from '../services';
import { isMarketQuote, seedAllocationQuote, buildPortfolio, planQuoteWritebacks, type PortfolioSummary } from '../ai/portfolio';
import { useVaultStore } from '../store/store';
import { portfolioPnl, type PortfolioPnl } from '../insights/autoinvest';
import { selectInvestmentValuation, type InvestmentValuation } from '../insights/portfolioStatementValue';
import { quoteForHolding } from '../services/quoteIdentity';
import { useStashAwayMarket } from './useStashAwayMarket';

export interface LiveData {
  fx: RatesForBase | null;
  fxSource: RatesForBase['source'] | null;
  quotes: Record<string, QuoteSnapshot>;
  portfolio: PortfolioSummary | null;
  baselinePnl: PortfolioPnl | null;
  valuation: InvestmentValuation | null;
  loading: boolean;
  error: string | null;
  refresh: () => void;
}

function useLiveDataState(): LiveData {
  const store = useVaultStore();
  const base = store.vault?.prefs.baseCurrency;
  const holdings = store.vault?.holdings ?? [];
  const accounts = store.vault?.accounts ?? [];
  const contributions = store.vault?.contributions;
  const statementNeeded = (base === 'MYR' || base === 'USD') &&
    accounts.some(account => account.accountType === 'robo' && !!account.stashAwayStatement && !account.isSubView);
  const statementMarket = useStashAwayMarket(statementNeeded);

  const [fx, setFx] = useState<RatesForBase | null>(null);
  const [quotes, setQuotes] = useState<Record<string, QuoteSnapshot>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0); // manual refresh trigger

  // Realtime: auto-poll every 60s so the portfolio tracks live market moves
  // (this is what makes it 1:1 with the broker's own refresh). Manual
  // refresh + content-hash changes still re-fetch immediately.
  const refresh = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    const id = setInterval(refresh, 60_000);
    return () => clearInterval(id);
  }, [refresh]);

  // Content hash: editing a holding (units/price) keeps the array length
  // the same, so keying the effect on `holdings.length` (the old dep) left
  // stale quotes in place until a manual refresh. Hash the relevant fields
  // so any edit triggers a re-fetch.
  const holdingsHash = useMemo(() => {
    if (holdings.length === 0) return '0';
    return holdings
      .map((h) => `${h.symbol}:${h.isAllocation===true}:${h.assetClass}:${h.holdingCurrency}:${h.units}:${h.averageEntryPrice}`)
      .join('|');
  }, [holdings]);

  useEffect(() => {
    let alive = true;
    (async () => {
      if (!store.vault || !base) return;
      setLoading(true);
      setError(null);
      try {
        const rates = await fxService.latest(base);
        if (!alive) return;
        setFx(rates);
        const batch = await marketDataService.batch(holdings);
        if (!alive) return;
        setQuotes(batch);
      } catch (e) {
        if (!alive) return;
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, holdingsHash, tick]);

  const portfolio = useMemo<PortfolioSummary | null>(() => {
    if (!store.vault || !fx || !base || fx.base !== base) return null;
    const rateToBase = (code: string): number =>
      code === base ? 1 : fxService.toBase(1, code, fx);
    return buildPortfolio(accounts, holdings, quotes, base, rateToBase, Date.now(), contributions??[]);
  }, [store.vault, fx, quotes, base, accounts, holdings, contributions]);

  // Start an offline match at the first genuine quote without losing its P&L.
  useEffect(() => {
    if (!base || !fx) return;
    for (const h of holdings) {
      const q = quoteForHolding(h,quotes);
      if (!isMarketQuote(q)) continue;
      const rate = q.currency === base ? 1 : fxService.toBase(1, q.currency, fx);
      const patch = seedAllocationQuote(h, q, rate);
      if (patch) store.updateHolding(h.id, patch);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quotes, fx, holdings, base]);

  // Persist live prices as the new fallback: without this write-back the
  // stored price stays at the entry price forever, so any failed/lagging
  // quote (429, timeout) makes P&L read 0. planQuoteWritebacks guards
  // source/currency/allocation and skips <0.1% moves to avoid churn; it
  // does not retrigger the fetch effect (its hash excludes prices).
  useEffect(() => {
    if (!fx || !base || Object.keys(quotes).length === 0) return;
    const rateToBase = (code: string): number =>
      code === base ? 1 : fxService.toBase(1, code, fx);
    for (const p of planQuoteWritebacks(holdings, quotes, rateToBase)) {
      store.updateHoldingPrice(p.id, p.local, p.base,p.instrumentSymbol);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quotes, fx, base]);

  const baselinePnl = useMemo(() =>
    portfolio && fx && base ? portfolioPnl(portfolio, accounts, contributions ?? [], {
      rateToBase: code => fxService.toBase(1, code, fx),
    }) : null, [portfolio, fx, base, accounts, contributions]);
  const valuation = useMemo(() =>
    baselinePnl && base ? selectInvestmentValuation(baselinePnl.accounts, portfolio, base,
      contributions ?? [], statementNeeded ? statementMarket.market : null, Date.now()) : null,
    [baselinePnl, portfolio, base, contributions, statementNeeded, statementMarket.market, statementMarket.checkedAt]);

  return {
    fx,
    fxSource: fx?.source ?? null,
    quotes,
    portfolio,
    baselinePnl,
    valuation,
    loading,
    error,
    refresh,
  };
}


// Keep prices, FX and selected balances together when navigating between screens.
const LiveDataContext = createContext<LiveData | null>(null);

export function LiveDataProvider({ children }: { children: ReactNode }) {
  return createElement(LiveDataContext.Provider, { value: useLiveDataState() }, children);
}

export function useLiveData(): LiveData {
  const live = useContext(LiveDataContext);
  if (!live) throw new Error('useLiveData must be used within LiveDataProvider');
  return live;
}
