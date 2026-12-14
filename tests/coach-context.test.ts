// ============================================================================
// OmniFlow — coach complete-context tests (2026-12-15, spec: coach-complete-
// context-design). Proves the brief carries the FULL portfolio + emergency
// detail (effective numbers), all-history spending analytics, and that
// question-matched transactions ground old-transaction answers/actions.
// ============================================================================

import { describe, it, expect } from 'vitest';
import { buildBrief, type CoachContext } from '../src/ai/coach';
import { buildPortfolio } from '../src/ai/portfolio';
import { fxService } from '../src/services/fx';
import type { Category, InvestmentAccount, QuoteSnapshot } from '../src/domain/types';

const MYR = 'MYR';

function ctx(over: Partial<CoachContext> = {}): CoachContext {
  return {
    expenses: [],
    accounts: [],
    holdings: [],
    quotes: {},
    prefs: { baseCurrency: MYR, displayName: '', llmProvider: 'none', llmKeyFinger: '', autoCategorize: true, advisorRules: false, billReminders: false },
    portfolio: null,
    categories: [
      { id: 'c-food', name: 'Food', icon: 'F' },
      { id: 'c-inc', name: 'Income', icon: 'I' },
    ] as Category[],
    ...over,
  };
}

const hataAccount = (over: Record<string, unknown> = {}): InvestmentAccount =>
  ({
    id: 'acc-hata',
    platformName: 'Hata',
    accountType: 'crypto',
    createdAt: 0,
    ...over,
  }) as never;

const btcHolding = (over: Record<string, unknown> = {}) =>
  ({
    id: 'h-btc',
    accountId: 'acc-hata',
    symbol: 'BTC',
    assetClass: 'crypto',
    holdingCurrency: 'MYR',
    units: 0.04,
    averageEntryPrice: 300000,
    currentPriceLocal: 300000,
    currentPriceBase: 300000,
    ...over,
  }) as never;

const btcQuote = (price = 200000): QuoteSnapshot =>
  ({ symbol: 'BTC', assetClass: 'crypto', price, currency: 'MYR', asOf: 0, source: 'coingecko' }) as QuoteSnapshot;

function ctxWithBrokerCalibratedAccount(): CoachContext {
  const accounts = [hataAccount({ brokerValueBase: 10000, initialDepositBase: 9000 })];
  const holdings = [btcHolding()];
  const quotes = { BTC: btcQuote(200000) }; // raw quote total = 0.04 * 200000 = 8000
  const portfolio = buildPortfolio(accounts, holdings, quotes, MYR, () => 1);
  return ctx({ accounts, holdings, quotes, portfolio });
}

function ctxWithBtcHolding(): CoachContext {
  const accounts = [hataAccount()];
  const holdings = [btcHolding({ units: 0.5 })];
  const quotes = { BTC: btcQuote(200000) };
  const portfolio = buildPortfolio(accounts, holdings, quotes, MYR, () => 1);
  return ctx({ accounts, holdings, quotes, portfolio });
}

function ctxWithEmergency(): CoachContext {
  const base = ctxWithBtcHolding();
  const accounts = [hataAccount()];
  const holdings = [btcHolding({ units: 0.5 })];
  const quotes = { BTC: btcQuote(200000) };
  const portfolio = buildPortfolio(accounts, holdings, quotes, MYR, () => 1);
  return ctx({
    ...base,
    accounts,
    holdings,
    quotes,
    portfolio,
    emergency: {
      items: [
        { id: 'em-1', kind: 'account', accountId: 'acc-hata', name: 'Hata', currency: 'MYR', createdAt: 0 },
        { id: 'em-2', kind: 'manual', name: 'Cash jar', amount: 500, currency: 'MYR', createdAt: 0 },
      ],
      targetMonths: 6,
    } as never,
    expenses: [
      { id: 'e1', category: 'Food', merchant: 'Cafe', baseAmount: 600, originalAmount: 600, originalCurrency: 'MYR', baseCurrency: 'MYR', fxRate: 1, timestamp: Date.now(), paymentMethod: 'card', source: 'manual' } as never,
    ],
  });
}

function ctxWithMoneyModules(): CoachContext {
  return ctx({
    budgets: [
      { id: 'b1', category: 'Food', cap: 1500, period: 'monthly', rollover: false, createdAt: 0 },
    ] as never,
    recurring: [
      { id: 'r1', name: 'Rent', merchant: 'Landlord', amount: 1200, currency: 'MYR', baseAmount: 1200, fxRate: 1, period: 'monthly', nextDue: Date.now() + 86400000, category: 'Housing', active: true },
    ] as never,
    liabilities: [
      { id: 'l1', name: 'Credit card', balance: 4200, apr: 18, minPayment: 200 },
    ] as never,
    goals: [
      { id: 'g1', name: 'Emergency trip', target: 5000, funded: 1000, createdAt: 0 },
    ] as never,
    expenses: [
      { id: 'e1', category: 'Food', merchant: 'Cafe', baseAmount: 500, originalAmount: 500, originalCurrency: 'MYR', baseCurrency: 'MYR', fxRate: 1, timestamp: Date.now(), paymentMethod: 'card', source: 'manual' } as never,
    ],
  });
}

describe('brief detail (Task 1)', () => {
  it('accountsDetail uses effective (broker-predicted) values, not raw quote totals', () => {
    const brief = buildBrief(ctxWithBrokerCalibratedAccount());
    const acc = brief.accountsDetail![0];
    // brokerValueBase 10000, live quote total 8000 -> effective value wins
    expect(acc.valueBase).toBe(10000);
    expect(acc.platformName).toBe('Hata');
  });

  it('holdingsDetail carries entry/current/value/cost/pnl per holding', () => {
    const brief = buildBrief(ctxWithBtcHolding());
    const h = brief.holdingsDetail![0];
    expect(h).toMatchObject({ symbol: 'BTC', accountName: 'Hata', units: 0.5, entryPrice: 300000 });
    expect(h.valueBase).toBeGreaterThan(0);
    expect(h.costBase).toBe(150000);
    expect(h.pnlBase).toBeCloseTo(h.valueBase - h.costBase, 6);
  });

  it('emergencyLines lists each reserve line with its base value', () => {
    const brief = buildBrief(ctxWithEmergency());
    expect(brief.emergencyLines?.length).toBeGreaterThan(0);
    expect(brief.emergencyLines![0]).toMatchObject({ kind: 'account' });
    expect(brief.emergencyLines!.every((l) => Number.isFinite(l.valueBase) && l.valueBase > 0)).toBe(true);
  });

  it('empty vault -> detail arrays empty, existing aggregates stay finite (no NaN)', () => {
    const brief = buildBrief(ctx());
    expect(brief.netWorthBase).toBe(0);
    expect(brief.accountsDetail).toEqual([]);
    expect(brief.holdingsDetail).toEqual([]);
  });

  it('budgets/recurring/liabilities/goals briefs populate from ctx collections when present', () => {
    const brief = buildBrief(ctxWithMoneyModules());
    expect(brief.budgetsBrief![0]).toMatchObject({ category: 'Food', capBase: 1500 });
    expect(brief.budgetsBrief![0].spentBase).toBeGreaterThan(0);
    expect(brief.recurringBrief![0].name).toBe('Rent');
    expect(brief.liabilitiesBrief![0].balanceBase).toBe(4200);
    expect(brief.goalsBrief![0].name).toBe('Emergency trip');
  });
});
