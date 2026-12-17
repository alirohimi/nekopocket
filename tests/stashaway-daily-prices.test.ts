import { describe, expect, it, vi } from 'vitest';
import { loadStashAwayMarket, parseDailyCloses, dailyStashAwayEstimate, STASHAWAY_LISTINGS } from '../src/services/stashawayMarket';

const now = Date.parse('2026-12-17T18:00:00Z');
const ts = (iso: string) => Date.parse(iso) / 1000;
const quote = (symbol = 'GLDM', changes: object = {}) => ({ chart: { error: null, result: [{
  meta: { symbol, currency: 'USD', exchangeName: 'PCX', exchangeTimezoneName: 'America/New_York',
    instrumentType: 'ETF', dataGranularity: '1d', regularMarketTime: ts('2026-12-17T21:00:00Z'), currentTradingPeriod: { regular: {
      start: ts('2026-12-17T14:30:00Z'), end: ts('2026-12-17T21:00:00Z'),
    } }, ...changes },
  timestamp: [ts('2026-12-15T14:30:00Z'), ts('2026-12-16T14:30:00Z'), ts('2026-12-17T14:30:00Z')],
  indicators: { quote: [{ close: [60, 70, 90] }] },
}] } });
const listing = STASHAWAY_LISTINGS.find(x => x.symbol === 'GLDM')!;
const anchor = { asOf: '2026-11-30', verifiedMyr: 300,
  holdings: [{ securityId: 'GLDM', units: 1, currency: 'USD' }], cash: [{ amount: 3, currency: 'USD' }] };
const fxRows = [{ base: 'USD', quote: 'MYR', date: '2026-12-16', rate: 4.1 }];

describe('StashAway daily closes', () => {
  it('uses quoted daily bars, excludes an in-progress session, then accepts the published close', () => {
    expect(parseDailyCloses(quote(), listing, now).map(x => x.close)).toEqual([60, 70]);
    expect(parseDailyCloses(quote(), listing, Date.parse('2026-12-17T21:16:00Z')).map(x => x.close)).toEqual([60, 70, 90]);
  });
  it('rejects mismatched currency, venue, symbol and missing close', () => {
    expect(parseDailyCloses(quote('GC=F'), listing, now)).toEqual([]);
    for (const changes of [{currency:'GBP'}, {exchangeName:'LSE'}, {dataGranularity:'5m'}]) {
      expect(parseDailyCloses(quote('GLDM', changes), listing, now)).toEqual([]);
    }
    const emptyCloses = quote();
    emptyCloses.chart.result[0].indicators.quote[0].close = [];
    expect(parseDailyCloses(emptyCloses, listing, now)).toEqual([]);
  });
  it('rejects same-day prices before finalization or if closing-session metadata is missing', () => {
    expect(parseDailyCloses(quote(), listing, Date.parse('2026-12-17T21:08:00Z')).map(x => x.close)).toEqual([60, 70]);
    expect(parseDailyCloses(quote('GLDM',{currentTradingPeriod:null}), listing, now).map(x => x.close)).toEqual([60, 70]);
  });
});
describe('daily account estimate', () => {
  const days = { prices: parseDailyCloses(quote(), listing, now), rates: [
    {currency:'USD', asOf:'2026-12-16', myrPerUnit:4.1}, {currency:'USD', asOf:'2026-12-17', myrPerUnit:4.2},
  ] };
  it('uses latest same-date price and FX, including cash, not statement or stale FX', () => {
    expect(dailyStashAwayEstimate(anchor, days, now)).toEqual({
      estimate:{asOf:'2026-12-16',valueMyr:299.3}, reason:null,
    });
    expect(dailyStashAwayEstimate(anchor,{...days,rates:days.rates.slice(1)},now).estimate).toBeNull();
  });
  it('fails closed on unknown, incomplete, stale, or incoherent portfolios', () => {
    const missing = { ...anchor, holdings: [...anchor.holdings,{securityId:'CSPX',currency:'USD',units:2}] };
    expect(dailyStashAwayEstimate(missing, days, now).estimate).toBeNull();
    expect(dailyStashAwayEstimate({...anchor,holdings:[{...anchor.holdings[0],securityId:'ABC'}]}, days, now).reason).toBe('unsupported');
    expect(dailyStashAwayEstimate(anchor, days, Date.parse('2026-12-27')).estimate).toBeNull();
    expect(dailyStashAwayEstimate({...anchor,asOf:'2026-12-17'},days,now).estimate).toBeNull();
  });
  it('queries only a fixed public basket and currency pair with no account information', async () => {
    const calls: URL[] = [];
    const fetcher = vi.fn(async (address: string) => {
      const url = new URL(address); calls.push(url);
      return Response.json(url.hostname.includes('frankfurter') ? fxRows : quote(url.searchParams.get('symbol') ?? ''));
    });
    const prices = await loadStashAwayMarket(now, fetcher, 'https://quotes.example/yahoo-quote');
    expect(prices.rates).toEqual([{asOf:'2026-12-16',currency:'USD',myrPerUnit:4.1}]);
    expect(calls.filter(u => u.hostname==='quotes.example').map(u=>u.searchParams.get('symbol')).sort())
      .toEqual(STASHAWAY_LISTINGS.map(x=>x.symbol).sort());
    expect(calls.filter(u=>u.hostname==='quotes.example').every(u=>u.searchParams.get('range')==='5d')).toBe(true);
    expect(calls.find(u=>u.hostname.includes('frankfurter'))?.searchParams.get('quotes')).toBe('MYR');
  });
  it('fills a missing latest five-day bar only with a verified exact one-day close', async () => {
    const fetcher = vi.fn(async (address: string) => {
      const u = new URL(address);
      if (u.hostname.includes('frankfurter')) return Response.json(fxRows);
      const symbol = u.searchParams.get('symbol')!;
      const payload = quote(symbol);
      if (symbol==='GLDM' && u.searchParams.get('range')==='5d') {
        payload.chart.result[0].indicators.quote[0].close = [60,70,0];
      }
      return Response.json(payload);
    });
    const market = await loadStashAwayMarket(Date.parse('2026-12-17T21:20:00Z'),fetcher,'https://quotes.example/yahoo-quote');
    expect(market.prices.find(x=>x.securityId==='GLDM'&&x.asOf==='2026-12-17')?.close).toBe(90);
    expect(market.prices.filter(x=>x.securityId==='GLDM'&&x.asOf==='2026-12-16')).toHaveLength(1);
  });

});
