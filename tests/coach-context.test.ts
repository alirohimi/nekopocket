// ============================================================================
// OmniFlow — coach complete-context tests (2026-12-15, spec: coach-complete-
// context-design). Proves the brief carries the FULL portfolio + emergency
// detail (effective numbers), all-history spending analytics, and that
// question-matched transactions ground old-transaction answers/actions.
// ============================================================================

import { describe, it, expect, vi } from 'vitest';
import {
  buildBrief,
  buildContextPack,
  coachFallback,
  coachSystemPrompt,
  findRelevantExpenses,
  periodAggregate,
  PACK_CHAR_BUDGET,
  type CoachContext,
} from '../src/ai/coach';
import { buildPortfolio } from '../src/ai/portfolio';
import { parseAction, applyAction, type ActionStore } from '../src/ai/actions';
import {
  parseHoldingsScreenshot,
  diffHoldingsAgainstScreenshot,
  type ExtractedHoldingRow,
} from '../src/ai/brokerSync';
import { coachAsk } from '../src/ai/coach';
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

const FIXTURE_NOW = Date.UTC(2026, 11, 15);

function expRow(id: string, merchant: string, category: string, amount: number, isoDate: string) {
  return {
    id,
    merchant,
    category,
    baseAmount: amount,
    originalAmount: amount,
    originalCurrency: 'MYR',
    baseCurrency: 'MYR',
    fxRate: 1,
    timestamp: Date.parse(`${isoDate}T12:00:00Z`),
    paymentMethod: 'card',
    source: 'manual',
  } as never;
}

/** 24 rows: Mar 2024 + every month of 2026, GrabFood the top merchant,
 *  one 1200 rent (largest single), two 5000 salary rows. */
function multiYearRows() {
  return [
    expRow('x01', 'GrabFood', 'Food', 150, '2024-03-05'),
    expRow('x02', 'Grab', 'Transport', 45, '2024-03-20'),
    expRow('x03', 'GrabFood', 'Food', 150, '2026-01-08'),
    expRow('x04', 'Cafe', 'Food', 60, '2026-01-19'),
    expRow('x05', 'GrabFood', 'Food', 150, '2026-02-08'),
    expRow('x06', 'Cafe', 'Food', 45, '2026-02-14'),
    expRow('x07', 'GrabFood', 'Food', 150, '2026-03-08'),
    expRow('x08', 'GrabFood', 'Food', 150, '2026-04-08'),
    expRow('x09', 'Market', 'Groceries', 210, '2026-04-21'),
    expRow('x10', 'GrabFood', 'Food', 150, '2026-05-08'),
    expRow('x11', 'Grab', 'Transport', 60, '2026-05-19'),
    expRow('x12', 'Employer', 'Income', 5000, '2026-06-01'),
    expRow('x13', 'TNB', 'Utilities', 180, '2026-06-15'),
    expRow('x14', 'GrabFood', 'Food', 150, '2026-07-08'),
    expRow('x15', 'TNB', 'Utilities', 165, '2026-07-25'),
    expRow('x16', 'Market', 'Groceries', 300, '2026-08-15'),
    expRow('x17', 'GrabFood', 'Food', 150, '2026-09-08'),
    expRow('x18', 'Cafe', 'Food', 70, '2026-09-30'),
    expRow('x19', 'Cafe', 'Food', 55, '2026-10-11'),
    expRow('x20', 'GrabFood', 'Food', 150, '2026-11-08'),
    expRow('x21', 'Market', 'Groceries', 95, '2026-11-30'),
    expRow('x22', 'Employer', 'Income', 5000, '2026-12-01'),
    expRow('x23', 'Landlord', 'Housing', 1200, '2026-12-02'),
    expRow('x24', 'Cafe', 'Food', 40, '2026-12-10'),
  ];
}

describe('spending history (Task 2)', () => {
  it('aggregates ALL history: months, merchants, income, largest, coverage', () => {
    const rows = multiYearRows();
    const brief = buildBrief(ctx({ expenses: rows, now: FIXTURE_NOW }));
    const sh = brief.spendingHistory!;
    expect(sh.coverage.count).toBe(24);
    expect(sh.coverage.firstWhen).toBe('2024-03-05');
    expect(sh.coverage.lastWhen).toBe('2026-12-10');
    expect(sh.months).toHaveLength(12);
    expect(sh.months[11].month).toBe('2026-12');
    expect(sh.months[0].month).toBe('2026-01');
    expect(sh.incomeAllTimeBase).toBe(10000);
    expect(sh.incomeLast90Base).toBe(5000);
    expect(sh.topMerchants[0].merchant).toBe('GrabFood');
    expect(sh.topMerchants[0].totalBase).toBe(1350);
    const fixtureAmounts = rows
      .map((r) => r as unknown as { category: string; baseAmount: number })
      .filter((r) => r.category !== 'Income')
      .map((r) => r.baseAmount);
    expect(sh.largest[0].amountBase).toBe(Math.max(...fixtureAmounts));
    // income never counts as spend:
    expect(sh.months.reduce((s, m) => s + m.spendBase, 0)).toBeLessThan(sh.incomeAllTimeBase * 10);
    // Dec 2026 spend excludes the Dec salary row:
    expect(sh.months[11].spendBase).toBe(1200 + 40);
    expect(sh.months[11].incomeBase).toBe(5000);
  });

  it('is absent-safe on an empty ledger', () => {
    const sh = buildBrief(ctx()).spendingHistory!;
    expect(sh.coverage.count).toBe(0);
    expect(sh.coverage.firstWhen).toBe('');
    expect(sh.months).toEqual([]);
    expect(sh.topMerchants).toEqual([]);
    expect(sh.largest).toEqual([]);
  });
});

function fixtureExpenses() {
  return [
    expRow('exp-grabfood-mar', 'GrabFood', 'Food', 50, '2024-03-10'),
    expRow('exp-cafe-mar', 'Cafe', 'Food', 40, '2024-03-15'),
    expRow('exp-grab-mar', 'Grab', 'Transport', 30, '2024-03-20'),
    expRow('exp-grabfood-jan26', 'GrabFood', 'Food', 70, '2026-01-08'),
    expRow('exp-salary-dec', 'Employer', 'Income', 5000, '2026-12-01'),
    expRow('exp-cafe-nov', 'Cafe', 'Food', 25, '2026-11-11'),
  ];
}

function bigFixture() {
  const rows: ReturnType<typeof expRow>[] = [];
  for (let i = 0; i < 500; i++) {
    rows.push(
      expRow(`big-${i}`, 'CoffeeHouse', 'Food', 10 + (i % 40), new Date(Date.UTC(2025, i % 12, (i % 27) + 1)).toISOString().slice(0, 10)),
    );
  }
  return rows;
}

describe('question-matched transactions (Task 3)', () => {
  it('finder: merchant hint retrieves the old GrabFood row with its id', () => {
    const rows = findRelevantExpenses(fixtureExpenses(), 'how much did I spend at GrabFood in March?');
    expect(rows[0].id).toBe('exp-grabfood-mar');
  });

  it('finder: follow-up "delete that GrabFood charge" matches the merchant rows', () => {
    const rows = findRelevantExpenses(fixtureExpenses(), 'delete that GrabFood charge');
    expect(rows.map((r) => r.id)).toContain('exp-grabfood-mar');
  });

  it('finder: no hints -> empty; cap 25 respected on a 500-row hit set', () => {
    expect(findRelevantExpenses(fixtureExpenses(), 'thanks')).toEqual([]);
    expect(findRelevantExpenses(bigFixture(), 'coffee')).toHaveLength(25);
  });

  it('periodAggregate sums the exact hinted month beyond the 12-month series', () => {
    const agg = periodAggregate(fixtureExpenses(), 'what did I spend in March 2024?', FIXTURE_NOW);
    expect(agg).toMatchObject({ label: 'March 2024', count: 3 });
    expect(agg!.totalBase).toBe(120);
  });

  it('periodAggregate: no date hint -> null', () => {
    expect(periodAggregate(fixtureExpenses(), 'how much on food?', FIXTURE_NOW)).toBeNull();
  });
});

describe('enriched pack (Task 3)', () => {
  it('sections present, holdings capped top-25 by value with remainder note', () => {
    const holdings = Array.from({ length: 300 }, (_, i) =>
      ({
        id: `h-${i}`,
        accountId: 'acc-hata',
        symbol: `H${i}`,
        assetClass: 'crypto',
        holdingCurrency: 'MYR',
        units: 1,
        averageEntryPrice: 100,
        currentPriceBase: 100 + i,
        currentPriceLocal: 100 + i,
      }) as never,
    );
    const brief = buildBrief(ctx({ accounts: [hataAccount()], holdings }));
    const pack = buildContextPack(brief);
    expect(pack).toContain('## ACCOUNTS');
    expect(pack).toContain('## HOLDINGS');
    expect(pack).toContain('more holdings not shown');
    // top holding by value is H299 (price 399) and must be listed first
    const holdingsSection = pack.slice(pack.indexOf('## HOLDINGS'));
    expect(holdingsSection.indexOf('H299')).toBeLessThan(holdingsSection.indexOf('H298'));
  });

  it('5,000-expense fixture stays within PACK_CHAR_BUDGET and keeps portfolio totals', () => {
    const start = Date.UTC(2024, 0, 1);
    const range = FIXTURE_NOW - start;
    const expenses = Array.from({ length: 5000 }, (_, i) => {
      const ts = start + ((i * 7919) % range);
      return {
        id: `e${i}`,
        merchant: `Merchant${i % 50}`,
        category: ['Food', 'Transport', 'Other'][i % 3],
        baseAmount: 10 + (i % 200),
        originalAmount: 10 + (i % 200),
        originalCurrency: 'MYR',
        baseCurrency: 'MYR',
        fxRate: 1,
        timestamp: ts,
        paymentMethod: 'card',
        source: 'manual',
      } as never;
    });
    const base = buildBrief(ctx({ expenses, accounts: [hataAccount()], now: FIXTURE_NOW }));
    const brief = {
      ...base,
      matchedExpenses: Array.from({ length: 25 }, (_, i) => ({
        id: `m${i}`,
        merchant: `VeryLongMerchantName${'x'.repeat(150)}${i}`,
        category: 'Food',
        amountBase: 100,
        when: '2026-01-01',
      })),
    };
    const history = Array.from({ length: 4 }, (_, i) => ({
      id: `h${i}`,
      role: i % 2 ? ('coach' as const) : ('user' as const),
      text: 'long turn '.repeat(200),
      at: FIXTURE_NOW,
    }));
    const pack = buildContextPack(brief, history);
    expect(pack.length).toBeLessThanOrEqual(PACK_CHAR_BUDGET);
    expect(pack).toContain('## PORTFOLIO');
    expect(pack).toContain('Net worth');
  });

  it('empty brief still emits the original section order', () => {
    const pack = buildContextPack(buildBrief(ctx()));
    const idx = (s: string) => pack.indexOf(s);
    for (const s of ['## PORTFOLIO', '## SPENDING', '## SAFETY CUSHION', '## RECENT', '## CATEGORIES']) {
      expect(idx(s), s).toBeGreaterThan(-1);
    }
    expect(idx('## SPENDING')).toBeGreaterThan(idx('## PORTFOLIO'));
    expect(idx('## SAFETY CUSHION')).toBeGreaterThan(idx('## SPENDING'));
    expect(idx('## RECENT')).toBeGreaterThan(idx('## SAFETY CUSHION'));
    expect(idx('## CATEGORIES')).toBeGreaterThan(idx('## RECENT'));
  });
});

describe('add_holdings action (Task 4)', () => {
  function makeFakeStore() {
    const holdings: Array<Record<string, unknown>> = [
      { id: 'h-btc', accountId: 'acc-1', symbol: 'BTC', assetClass: 'crypto', holdingCurrency: 'MYR', units: 0.5, averageEntryPrice: 300000 },
    ];
    const updateAccountCalls: Array<[string, Record<string, unknown>]> = [];
    const store: ActionStore = {
      addAccount: () => 'acc-new',
      addHolding: (i) => {
        const h = { id: `h-${holdings.length + 1}`, ...i } as Record<string, unknown>;
        holdings.push(h);
        return h.id as string;
      },
      getAccounts: () => [{ id: 'acc-1', platformName: 'Hata', accountType: 'crypto' } as never],
      getHoldings: () => holdings as never,
      updateHolding: (id, patch) => {
        const h = holdings.find((x) => x.id === id);
        if (h) Object.assign(h, patch);
      },
      updateAccount: (id, patch) => {
        updateAccountCalls.push([id, patch as Record<string, unknown>]);
      },
      addExpense: () => 'e1',
      editExpense: () => {},
      deleteExpense: () => {},
      getExpenses: () => [],
      getCategories: () => [],
    };
    return { store, holdings, updateAccountCalls };
  }

  it('parseAction: add_holdings accepted with a known accountId', () => {
    const raw =
      '[ACTION:{"action":"add_holdings","accountId":"acc-1","holdings":[{"symbol":"BTC","assetClass":"crypto","currency":"MYR","units":0.5,"entryPrice":300000}]}]';
    const r = parseAction(raw, { categories: [], accountIds: ['acc-1'] });
    expect(r.ok).toBe(true);
    expect(r.action).toMatchObject({ action: 'add_holdings', accountId: 'acc-1' });
  });

  it('parseAction: add_holdings with unknown accountId is rejected with a reason', () => {
    const raw =
      '[ACTION:{"action":"add_holdings","accountId":"nope","holdings":[{"symbol":"BTC","assetClass":"crypto","currency":"MYR","units":1,"entryPrice":1}]}]';
    const r = parseAction(raw, { categories: [], accountIds: ['acc-1'] });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/account/i);
  });

  it('applyAction add_holdings merges a duplicate symbol lot (weighted-average entry)', () => {
    const { store, holdings } = makeFakeStore();
    const summary = applyAction(store, {
      action: 'add_holdings',
      accountId: 'acc-1',
      holdings: [{ symbol: 'BTC', assetClass: 'crypto', currency: 'MYR', units: 0.5, entryPrice: 200000 }],
    });
    expect(summary).toMatch(/merged/i);
    expect(holdings).toHaveLength(1);
    expect(holdings[0]).toMatchObject({ units: 1, averageEntryPrice: 250000 });
  });

  it('applyAction add_holdings clears stale broker calibration on the target account', () => {
    const { store, updateAccountCalls } = makeFakeStore();
    applyAction(store, {
      action: 'add_holdings',
      accountId: 'acc-1',
      holdings: [{ symbol: 'ETH', assetClass: 'crypto', currency: 'MYR', units: 2, entryPrice: 10000 }],
    });
    expect(updateAccountCalls).toHaveLength(1);
    const [id, patch] = updateAccountCalls[0];
    expect(id).toBe('acc-1');
    expect('brokerValueBase' in patch && patch.brokerValueBase === undefined).toBe(true);
    expect('navFactor' in patch && patch.navFactor === undefined).toBe(true);
  });

  it('legacy positional parseAction(raw, categories) still validates add_expense (back-compat)', () => {
    const raw =
      '[ACTION:{"action":"add_expense","amount":25,"currency":"MYR","category":"Food","merchant":"Cafe","paymentMethod":"card","date":"now"}]';
    const r = parseAction(raw, [{ id: 'c-food', name: 'Food', icon: 'F' } as never]);
    expect(r.ok).toBe(true);
    expect(r.action).toMatchObject({ action: 'add_expense', category: 'Food' });
  });
});

describe('screenshot holdings sync (Task 5)', () => {
  const sleeveHolding = () =>
    ({
      id: 'h-cspx',
      accountId: 'acc-hata',
      symbol: 'CSPX',
      assetClass: 'etf',
      holdingCurrency: 'MYR',
      units: 0,
      averageEntryPrice: 1,
      isAllocation: true,
      allocationPct: 40,
    }) as never;
  const ethHolding = () =>
    ({
      id: 'h-eth',
      accountId: 'acc-hata',
      symbol: 'ETH',
      assetClass: 'crypto',
      holdingCurrency: 'MYR',
      units: 2,
      averageEntryPrice: 9000,
      currentPriceLocal: 9000,
    }) as never;
  const row = (over: Partial<ExtractedHoldingRow>): ExtractedHoldingRow =>
    ({ accountName: 'Hata', symbol: 'BTC', currency: 'MYR', ...over }) as ExtractedHoldingRow;
  const cfg = { provider: 'test' } as never;

  function ctxWithHata(): CoachContext {
    return ctx({
      accounts: [hataAccount()],
      holdings: [btcHolding({ units: 0.5, averageEntryPrice: 300000 })],
      quotes: { BTC: btcQuote(200000) },
    });
  }

  it('diff: matched row -> patch, new row -> add, sleeve -> untouched, absent holding -> untouched', () => {
    const diff = diffHoldingsAgainstScreenshot(
      [btcHolding({ units: 0.5, averageEntryPrice: 300000 }), sleeveHolding(), ethHolding()],
      [row({ symbol: 'BTCMYR', units: 0.6, entryPrice: 310000 }), row({ symbol: 'SOL', units: 10, entryPrice: 700 })],
      [hataAccount()],
    );
    expect(diff.accountId).toBe('acc-hata');
    expect(diff.patches).toEqual([{ targetId: 'h-btc', patches: { units: 0.6, entryPrice: 310000 } }]);
    expect(diff.adds.map((a) => a.symbol)).toEqual(['SOL']);
    expect(diff.sleevesUntouched).toContain('CSPX');
    // ETH absent from screenshot -> neither deleted nor mentioned as touched
    expect(JSON.stringify(diff)).not.toContain('h-eth');
  });

  it('diff: entryPrice derived from totalCost/units; currentPrice preserved on adds', () => {
    const diff = diffHoldingsAgainstScreenshot(
      [],
      [row({ symbol: 'ETH', units: 2, totalCost: 20000, currentPrice: 12000 })],
      [hataAccount()],
    );
    expect(diff.adds[0]).toMatchObject({ symbol: 'ETH', entryPrice: 10000, currentPrice: 12000 });
  });

  it('parseHoldingsScreenshot: garbage JSON -> [], transport receives the image', async () => {
    const transport = vi.fn(async () => 'not json');
    const rows = await parseHoldingsScreenshot(cfg, 'data:image/png;base64,x', [], 'MYR', transport as never);
    expect(rows).toEqual([]);
    expect(transport).toHaveBeenCalledOnce();
  });

  it('coachAsk: sync intent + image uses ONE vision call (extractor) and proposes sync_holdings', async () => {
    const transport = vi.fn(async () =>
      JSON.stringify({
        holdings: [{ accountName: 'Hata', symbol: 'BTC', units: 0.6, entryPrice: 310000, currency: 'MYR' }],
      }),
    );
    const ans = await coachAsk(
      'sync my Hata portfolio from this screenshot',
      ctxWithHata(),
      cfg,
      [],
      ['data:image/png;base64,x'],
      false,
      transport as never,
    );
    expect(ans.proposedAction).toMatchObject({ action: 'sync_holdings', accountId: 'acc-hata' });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it('applyAction sync_holdings: adds+patch land, calibration cleared, nothing deleted', () => {
    const holdings: Array<Record<string, unknown>> = [
      { id: 'h-btc', accountId: 'acc-1', symbol: 'BTC', assetClass: 'crypto', holdingCurrency: 'MYR', units: 0.5, averageEntryPrice: 300000 },
    ];
    const updateAccountCalls: Array<[string, Record<string, unknown>]> = [];
    const store: ActionStore = {
      addAccount: () => 'acc-new',
      addHolding: (i) => {
        const h = { id: `h-${holdings.length + 1}`, ...i } as Record<string, unknown>;
        holdings.push(h);
        return h.id as string;
      },
      getAccounts: () => [{ id: 'acc-1', platformName: 'Hata', accountType: 'crypto' } as never],
      getHoldings: () => holdings as never,
      updateHolding: (id, patch) => {
        const h = holdings.find((x) => x.id === id);
        if (h) Object.assign(h, patch);
      },
      updateAccount: (id, patch) => {
        updateAccountCalls.push([id, patch as Record<string, unknown>]);
      },
      addExpense: () => 'e1',
      editExpense: () => {},
      deleteExpense: () => {},
      getExpenses: () => [],
      getCategories: () => [],
    };
    const summary = applyAction(store, {
      action: 'sync_holdings',
      accountId: 'acc-1',
      adds: [{ symbol: 'SOL', assetClass: 'crypto', currency: 'MYR', units: 10, entryPrice: 700 }],
      patches: [{ targetId: 'h-btc', patches: { units: 0.6, entryPrice: 310000 } }],
    });
    expect(holdings.map((h) => h.symbol).sort()).toEqual(['BTC', 'SOL']);
    expect(summary).toMatch(/synced/i);
    expect(holdings.find((h) => h.id === 'h-btc')).toMatchObject({ units: 0.6, averageEntryPrice: 310000 });
    expect(updateAccountCalls).toHaveLength(1);
  });
});

describe('rules-tier history answers (Task 6)', () => {
  const briefWithHistory = () => buildBrief(ctx({ expenses: multiYearRows(), now: FIXTURE_NOW }));

  it('merchant history question answers from spendingHistory aggregates', () => {
    const fb = coachFallback('how much have I spent at GrabFood altogether?', briefWithHistory());
    expect(fb.text).toContain('GrabFood');
    expect(fb.text).toContain('1,350');
    expect(fb.source).toBe('rules');
  });

  it('period question beyond 12 months uses the injected periodAggregate', () => {
    const base = briefWithHistory();
    const brief = {
      ...base,
      periodAggregate: periodAggregate(multiYearRows(), 'what did I spend in March 2024?', FIXTURE_NOW),
    };
    const fb = coachFallback('what did I spend in March 2024?', brief);
    expect(fb.text).toContain('March 2024');
    expect(fb.text).toContain('195');
  });

  it('largest-expense question names the largest row', () => {
    const fb = coachFallback('what was my largest expense?', briefWithHistory());
    expect(fb.text).toContain('largest');
    expect(fb.text).toContain('Landlord');
  });

  it('income question answers from income totals', () => {
    const fb = coachFallback('how much income have I tracked?', briefWithHistory());
    expect(fb.text.toLowerCase()).toContain('income');
    expect(fb.text).toContain('10,000');
  });

  it('system prompt no longer claims aggregates-only; matched-section grounding stated', () => {
    const sys = coachSystemPrompt(briefWithHistory());
    expect(sys).not.toContain('derived aggregates only');
    expect(sys).toContain('MATCHED TRANSACTIONS');
  });
});

describe('final-review fixes (2026-12-15 review)', () => {
  it('pack ACCOUNTS lines carry the account id (add_holdings grounding)', () => {
    const pack = buildContextPack(buildBrief(ctxWithBtcHolding()));
    const accSection = pack.slice(pack.indexOf('## ACCOUNTS'), pack.indexOf('## HOLDINGS'));
    expect(accSection).toContain('acc-hata');
  });

  it('netWorthBase is the effective invested total even without recorded capital', () => {
    // No initialDepositBase, no contributions: portfolioPnl's capital-filtered
    // total is 0, but the screens (Dashboard sum of non-subView lines) show
    // the quote value. The coach must agree with the screens.
    const brief = buildBrief(ctxWithBtcHolding());
    expect(brief.netWorthBase).toBe(100000);
    expect(brief.accountsDetail![0].valueBase).toBe(100000);
  });

  it('budgetsBrief uses the budgets engine monthly-equivalent cap', () => {
    const brief = buildBrief(
      ctx({
        budgets: [{ id: 'b1', category: 'Food', cap: 700, period: 'weekly', rollover: false, createdAt: 0 }] as never,
        expenses: [
          { id: 'e1', category: 'Food', merchant: 'Cafe', baseAmount: 1000, originalAmount: 1000, originalCurrency: 'MYR', baseCurrency: 'MYR', fxRate: 1, timestamp: Date.now(), paymentMethod: 'card', source: 'manual' } as never,
        ],
        now: FIXTURE_NOW,
      }),
    );
    expect(brief.budgetsBrief![0].capBase).toBeCloseTo(700 * 4.345, 1);
    expect(brief.budgetsBrief![0].spentBase).toBe(1000);
  });

  it('rules: merchant miss answers honestly instead of falling through to net-worth', () => {
    const fb = coachFallback('how much have I spent at RareBoutique?', buildBrief(ctx({ expenses: multiYearRows(), now: FIXTURE_NOW })));
    expect(fb.text).toContain('No tracked spend');
    expect(fb.text).not.toContain('net worth is');
  });

  it('rules: "biggest holding" is not answered with the largest expense', () => {
    const fb = coachFallback('what is my biggest holding?', buildBrief(ctx({ expenses: multiYearRows(), now: FIXTURE_NOW })));
    expect(fb.text).not.toContain('largest tracked expense');
  });

  it('rules: income question with a year answers income, not period spend', () => {
    const fb = coachFallback('how much income in 2026?', buildBrief(ctx({ expenses: multiYearRows(), now: FIXTURE_NOW })));
    expect(fb.text).toContain('Tracked income');
  });

  it('diff: duplicate-symbol adds combine into one weighted lot', () => {
    const diff = diffHoldingsAgainstScreenshot(
      [],
      [
        { accountName: 'Hata', symbol: 'BTCMYR', currency: 'MYR', units: 1, entryPrice: 100 },
        { accountName: 'Hata', symbol: 'BTC', currency: 'MYR', units: 2, entryPrice: 200 },
      ],
      [hataAccount()],
    );
    expect(diff.adds).toHaveLength(1);
    expect(diff.adds[0].symbol).toBe('BTC');
    expect(diff.adds[0].units).toBe(3);
    expect(diff.adds[0].entryPrice).toBeCloseTo(500 / 3, 6);
  });

  it('mergeLots: second lot chains onto the first even when store reads are stale', () => {
    // Simulates the real store: getHoldings() does NOT reflect addHolding/
    // updateHolding writes synchronously (functional setVault composes).
    const seed = [
      { id: 'h-btc', accountId: 'acc-1', symbol: 'BTC', assetClass: 'crypto', holdingCurrency: 'MYR', units: 0.5, averageEntryPrice: 300000 },
    ];
    const added: Array<Record<string, unknown>> = [];
    const updates: Array<[string, Record<string, unknown>]> = [];
    const store: ActionStore = {
      addAccount: () => 'acc-new',
      addHolding: (i) => {
        const h = { id: `new-${added.length + 1}`, ...i } as Record<string, unknown>;
        added.push(h);
        return h.id as string;
      },
      getAccounts: () => [{ id: 'acc-1', platformName: 'Hata', accountType: 'crypto' } as never],
      getHoldings: () => seed as never, // stale: never includes `added`
      updateHolding: (id, patch) => {
        updates.push([id, patch as Record<string, unknown>]);
      },
      updateAccount: () => {},
      addExpense: () => 'e1',
      editExpense: () => {},
      deleteExpense: () => {},
      getExpenses: () => [],
      getCategories: () => [],
    };
    applyAction(store, {
      action: 'add_holdings',
      accountId: 'acc-1',
      holdings: [
        { symbol: 'SOL', assetClass: 'crypto', currency: 'MYR', units: 10, entryPrice: 700 },
        { symbol: 'SOL', assetClass: 'crypto', currency: 'MYR', units: 5, entryPrice: 800 },
      ],
    });
    expect(added).toHaveLength(1);
    expect(updates).toHaveLength(1);
    expect(updates[0][1]).toMatchObject({ units: 15 });
    expect(updates[0][1].averageEntryPrice as number).toBeCloseTo(11000 / 15, 6);
  });

  it('confirm-card detail names the expense/holding being changed (not just UUIDs)', async () => {
    const { actionDetail } = await import('../src/views/CoachView');
    const expenses = [
      { id: 'e1', merchant: 'GrabFood', category: 'Food', originalAmount: 42.5, originalCurrency: 'MYR', timestamp: Date.parse('2024-03-10T12:00:00Z') },
    ] as never;
    const holdings = [{ id: 'h1', symbol: 'BTC', units: 0.5, averageEntryPrice: 300000 }] as never;
    const del = actionDetail({ action: 'delete_expense', targetId: 'e1' }, expenses, holdings);
    expect(del).toContain('GrabFood');
    expect(del).toContain('42.5');
    expect(del).toContain('2024-03-10');
    const edit = actionDetail(
      { action: 'edit_expense', targetId: 'e1', patches: { amount: 45 } },
      expenses,
      holdings,
    );
    expect(edit).toContain('GrabFood');
    expect(edit).toContain('42.5');
    expect(edit).toContain('45');
    const patch = actionDetail(
      { action: 'holding_patch', targetId: 'h1', patches: { units: 0.6 } },
      expenses,
      holdings,
    );
    expect(patch).toContain('BTC');
    expect(patch).toContain('0.6');
  });
});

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


// An approved display snapshot must carry through to the software's Coach facts;
// holdings remain illustrative and are not silently repriced by an account estimate.
it('uses the shared investment total and account rows in Coach', () => {
  const source = ctxWithBrokerCalibratedAccount();
  const account = source.accounts[0];
  const brief = buildBrief({ ...source, valuation: {
    totalValueBase: 8740,
    accounts: [{ account, valueBase: 8740, capitalBase: 9000, costBase: 12000,
      pnlBase: -260, returnPct: -2.8889, costPnlBase: -3260, costReturnPct: -27.1667,
      provenance: { source: 'market-estimate', asOf: '2026-12-16', stale: false } }],
  } });
  expect(brief.netWorthBase).toBe(8740);
  expect(brief.accountsDetail?.[0]).toMatchObject({ valueBase: 8740, pnlBase: -260 });
  expect(brief.holdingsDetail?.[0].valueBase).toBe(8000);
});
