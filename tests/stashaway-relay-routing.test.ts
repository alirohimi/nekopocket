import { afterEach, expect, it, vi } from 'vitest';
import { loadStashAwayMarket, STASHAWAY_LISTINGS } from '../src/services/stashawayMarket';

afterEach(() => vi.unstubAllEnvs());

it('routes statement quotes through the app’s configured cloud relay, never straight to Yahoo in a browser', async () => {
  vi.stubEnv('VITE_YAHOO_RELAY_URL', '');
  vi.stubEnv('VITE_SUPABASE_URL', 'https://exampletest.supabase.co');
  const fetcher=vi.fn(async(_url:string)=>Response.json(null));
  await loadStashAwayMarket(Date.parse('2026-12-17T04:40:00Z'),fetcher);
  const urls=fetcher.mock.calls.map(([url])=>new URL(url));
  expect(urls.filter(u=>u.hostname==='exampletest.functions.supabase.co').map(u=>u.searchParams.get('symbol')))
    .toEqual(STASHAWAY_LISTINGS.map(x=>x.symbol));
  expect(urls.some(u=>u.hostname.includes('yahoo.com'))).toBe(false);
});

it('honors an explicit relay and does not send requests to Yahoo if no cloud relay is available', async () => {
  vi.stubEnv('VITE_YAHOO_RELAY_URL', 'https://quotes.example/yahoo-quote');
  vi.stubEnv('VITE_SUPABASE_URL', 'http://127.0.0.1:54321');
  const fetcher=vi.fn(async(_url:string)=>Response.json(null));
  await loadStashAwayMarket(Date.now(),fetcher);
  expect(fetcher.mock.calls.filter(([url])=>url.startsWith('https://quotes.example/'))).toHaveLength(STASHAWAY_LISTINGS.length);
  vi.stubEnv('VITE_YAHOO_RELAY_URL', '');
  fetcher.mockClear();
  expect((await loadStashAwayMarket(Date.now(),fetcher)).prices).toEqual([]);
  expect(fetcher).not.toHaveBeenCalled();
});
