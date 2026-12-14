// ============================================================================
// OmniFlow — base-currency switch regression tests.
//
// Bug report (2026-12-14): switching base currency Settings MYR -> IDR made
// the HATA (BTC) P&L read 0. Two degraded paths reproduce it:
//   (1) both live FX endpoints fail -> the offline fallback had NO IDR table
//       (nor THB/PHP/VND/INR/KRW/CHF, though Settings offers all 17), so
//       rates collapsed to {IDR: 1}, every conversion went NaN, and
//       valueInBase zeroed value AND cost -> P&L exactly 0;
//   (2) the crypto quote fetch fails/lags (CoinGecko 429s are routine) ->
//       the fallback price is holding.currentPriceLocal, which defaults to
//       the ENTRY price and was never written back from live quotes
//       (updateHoldingPrice had no callers) -> P&L reads 0% / ~0.
//
// @vitest-environment happy-dom
// ============================================================================

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { CurrencyExchangeService, fxService } from '../src/services/fx';
import { buildPortfolio, planQuoteWritebacks } from '../src/ai/portfolio';
import { CURRENCIES } from '../src/domain/enums';
import type { InvestmentHolding, QuoteSnapshot } from '../src/domain/types';

function mockFetchDown() {
  const f = vi.fn(async () => {
    throw new Error('network down');
  });
  vi.stubGlobal('fetch', f);
  return f;
}

const btcHolding = (over: Partial<InvestmentHolding> = {}): InvestmentHolding =>
  ({
    id: 'h-btc',
    accountId: 'acc-hata',
    symbol: 'BTC',
    assetClass: 'crypto',
    holdingCurrency: 'MYR',
    units: 0.5,
    averageEntryPrice: 300000,
    currentPriceLocal: 300000, // entry price — the pre-fix fallback default
    ...over,
  }) as InvestmentHolding;

const btcQuote = (over: Partial<QuoteSnapshot> = {}): QuoteSnapshot => ({
  symbol: 'BTC',
  assetClass: 'crypto',
  price: 200000,
  currency: 'MYR',
  asOf: 0,
  source: 'coingecko',
  ...over,
});

describe('offline FX fallback covers every offered base currency', () => {
  beforeEach(() => sessionStorage.clear());
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('IDR base with both endpoints down still converts MYR (no NaN)', async () => {
    mockFetchDown();
    const svc = new CurrencyExchangeService();
    const r = await svc.latest('IDR');
    expect(r.source).toBe('offline');
    expect(Number.isFinite(r.rates.MYR)).toBe(true);
    expect(r.rates.MYR).toBeGreaterThan(0);
    const myrToIdr = fxService.toBase(1, 'MYR', r);
    expect(Number.isFinite(myrToIdr)).toBe(true);
    expect(myrToIdr).toBeGreaterThan(1000); // 1 MYR ≈ thousands of IDR, not 0/NaN
  });

  it('every currency in Settings has a usable offline table', async () => {
    mockFetchDown();
    for (const c of CURRENCIES) {
      sessionStorage.clear();
      const svc = new CurrencyExchangeService();
      const r = await svc.latest(c.code);
      expect(r.rates.USD, `${c.code} -> USD`).toBeGreaterThan(0);
      expect(r.rates.MYR, `${c.code} -> MYR`).toBeGreaterThan(0);
      expect(Number.isFinite(r.rates[c.code]), `${c.code} self`).toBe(true);
    }
  });

  it('er-api base_code is honoured (real API sends base_code, not base)', async () => {
    const f = vi.fn(async () =>
      ({
        ok: true,
        status: 200,
        json: async () => ({
          result: 'success',
          base_code: 'IDR',
          rates: { IDR: 1, MYR: 0.000227, USD: 0.000054 },
        }),
      }) as unknown as Response,
    );
    vi.stubGlobal('fetch', f);
    const svc = new CurrencyExchangeService();
    const r = await svc.latest('IDR');
    expect(r.base).toBe('IDR');
    expect(r.rates.MYR).toBeCloseTo(0.000227);
  });

  it('portfolio P&L in IDR is real (not 0) when FX is degraded to offline', async () => {
    mockFetchDown();
    const svc = new CurrencyExchangeService();
    const fx = await svc.latest('IDR');
    const rateToBase = (code: string): number => {
      const v = fxService.toBase(1, code, fx);
      return Number.isFinite(v) ? v : 0;
    };
    const s = buildPortfolio([], [btcHolding()], { BTC: btcQuote() }, 'IDR', rateToBase);
    expect(s.totalValueBase).toBeGreaterThan(0);
    expect(s.totalCostBase).toBeGreaterThan(0);
    expect(s.totalReturnPct).toBeCloseTo(-33.33, 1);
    expect(s.uncounted).toBe(0);
  });
});

describe('planQuoteWritebacks — live prices must replace the entry-price fallback', () => {
  const rateToBase = (code: string): number => (code === 'MYR' ? 1 : code === 'IDR' ? 4400 : 0);

  it('plans a writeback when a live quote differs from the stored price', () => {
    const patches = planQuoteWritebacks([btcHolding()], { BTC: btcQuote() }, rateToBase);
    expect(patches).toEqual([{ id: 'h-btc', local: 200000, base: 200000 }]);
  });

  it('plans nothing when the live price matches the stored price (no persist churn)', () => {
    const patches = planQuoteWritebacks(
      [btcHolding({ currentPriceLocal: 200000 })],
      { BTC: btcQuote() },
      rateToBase,
    );
    expect(patches).toEqual([]);
  });

  it('plans nothing for fallback/cache/failed quotes — only live sources write back', () => {
    for (const source of ['cache', 'failed', 'manual'] as const) {
      const patches = planQuoteWritebacks(
        [btcHolding()],
        { BTC: btcQuote({ source }) },
        rateToBase,
      );
      expect(patches, source).toEqual([]);
    }
  });

  it('plans nothing when quote currency differs from the holding currency', () => {
    const patches = planQuoteWritebacks(
      [btcHolding()],
      { BTC: btcQuote({ currency: 'USD' }) },
      rateToBase,
    );
    expect(patches).toEqual([]);
  });

  it('plans nothing for allocation sleeves or unusable prices', () => {
    expect(
      planQuoteWritebacks([btcHolding({ isAllocation: true })], { BTC: btcQuote() }, rateToBase),
    ).toEqual([]);
    expect(
      planQuoteWritebacks([btcHolding()], { BTC: btcQuote({ price: 0 }) }, rateToBase),
    ).toEqual([]);
    expect(
      planQuoteWritebacks([btcHolding()], { BTC: btcQuote({ price: NaN }) }, rateToBase),
    ).toEqual([]);
  });

  it('base price converts through the rate function when base != holding currency', () => {
    // Holding priced in MYR, portfolio base IDR: stored base price must be IDR.
    const idrRate = (code: string): number => (code === 'MYR' ? 4400 : code === 'IDR' ? 1 : 0);
    const patches = planQuoteWritebacks([btcHolding()], { BTC: btcQuote() }, idrRate);
    expect(patches).toEqual([{ id: 'h-btc', local: 200000, base: 200000 * 4400 }]);
  });
});
