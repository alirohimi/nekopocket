import type { StatementAnchor } from '../domain/types';
import { estimateStatementValue, type ValuationSnapshot } from '../insights/statementValuation';

type Listing = { id: string; symbol: string; exchange: string; zone: string; aliases: readonly string[] };
// Fixed, public StashAway Malaysia product listings. Never infer a listing from
// a bare unknown ticker or ask a provider which securities a user holds.
export const STASHAWAY_LISTINGS: readonly Listing[] = [
  { id:'CSPX', symbol:'CSPX.L', exchange:'LSE', zone:'Europe/London', aliases:['CSPX','CSPX.L'] },
  { id:'GLDM', symbol:'GLDM', exchange:'PCX', zone:'America/New_York', aliases:['GLDM'] },
  { id:'GLD', symbol:'GLD', exchange:'PCX', zone:'America/New_York', aliases:['GLD'] },
  { id:'BB3M', symbol:'BB3M.L', exchange:'LSE', zone:'Europe/London', aliases:['BB3M','BB3M.L'] },
];
const DAY = 86_400_000;
const FINAL_DELAY_MS = 15 * 60_000;
const MAX_AGE = 5;
type Close = ValuationSnapshot['prices'][number];
type Rate = ValuationSnapshot['rates'][number];
export type PublicStashAwayMarket = { prices: readonly Close[]; rates: readonly Rate[] };
type DailyMarketResult = { estimate: {asOf:string;valueMyr:number}; reason:null } |
  { estimate:null; reason:'unsupported' | 'unavailable' };

const numeric = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const positive = (x: unknown): x is number => numeric(x) && x > 0;
const obj = (x: unknown): Record<string, unknown> => x && typeof x === 'object' ? x as Record<string, unknown> : {};
const list = (x: unknown): unknown[] => Array.isArray(x) ? x : [];
const isoDay = (n: number) => new Date(n).toISOString().slice(0,10);
const validDay = (x: unknown): x is string => {
  if (typeof x !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false;
  const ms = Date.parse(x);
  return Number.isFinite(ms) && isoDay(ms) === x;
};
const intoDay = (ms: number, zone: string): string => {
  const parts = new Intl.DateTimeFormat('en-GB', {timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(ms);
  const get = (kind: string) => parts.find(p => p.type===kind)?.value;
  return [get('year'),get('month'),get('day')].join('-');
};

export function parseDailyCloses(payload: unknown, listing: Listing, now: number): Close[] {
  const chart = obj(obj(payload).chart);
  const entries = list(chart.result);
  if (entries.length !== 1 || chart.error) return [];
  const result = obj(entries[0]);
  const meta = obj(result.meta);
  if (meta.symbol !== listing.symbol || meta.currency !== 'USD' ||
      meta.exchangeName !== listing.exchange || meta.exchangeTimezoneName !== listing.zone ||
      meta.instrumentType !== 'ETF' || meta.dataGranularity !== '1d') return [];
  const close = list(obj(list(obj(result.indicators).quote)[0]).close);
  const timestamps = list(result.timestamp);
  if (!timestamps.length || timestamps.length > 10 || close.length !== timestamps.length) return [];

  const marketDay = intoDay(now, listing.zone);
  const regular = obj(obj(meta.currentTradingPeriod).regular);
  const start = positive(regular.start) && regular.start * 1_000;
  const end = positive(regular.end) && regular.end * 1_000;
  const regularValid = start !== false && end !== false && end>start &&
    end-start<=12*60*60_000 && start>now-10*DAY && start<now+10*DAY;
  const lastTrade = positive(meta.regularMarketTime) && meta.regularMarketTime * 1000;
  const bucket = new Map<string,Close[]>();
  timestamps.forEach((seconds, i) => {
    const price = close[i];
    if (!positive(seconds) || !positive(price)) return;
    const ms = seconds * 1_000;
    if (ms>now || ms<now-10*DAY) return;
    const day = intoDay(ms, listing.zone);
    // Yahoo populates the day's bar while trading is still open. For today's
    // bar, require provider-declared session close and a publication buffer.
    if (day===marketDay && (!regularValid || intoDay(start,listing.zone)!==day || now<end+FINAL_DELAY_MS || lastTrade===false || lastTrade<end-60_000 || lastTrade>now)) return;
    const row = { securityId:listing.id,currency:'USD',asOf:day,kind:'closing-price' as const,close:price };
    bucket.set(day, [...(bucket.get(day)??[]), row]);
  });
  return [...bucket.values()].flatMap(rows=>rows.length===1 ? rows : []);
}

function parseRates(payload: unknown, from: string, to: string): Rate[] {
  const byDate = new Map<string, Rate[]>();
  for (const entry of list(payload).slice(0,20)) {
    const { date, base, quote, rate } = obj(entry);
    if (base!=='USD' || quote!=='MYR' || !validDay(date) || date<from || date>to || !positive(rate)) continue;
    byDate.set(date,[...(byDate.get(date)??[]),{asOf:date,currency:'USD',myrPerUnit:rate}]);
  }
  return [...byDate.values()].flatMap(rows=>rows.length===1 ? rows : []);
}

function statementQuoteRelay(): string | undefined {
  // Keep these as static property reads. An optional/dynamic import.meta.env
  // lookup can survive a production Vite build instead of resolving config.
  const explicit = import.meta.env.VITE_YAHOO_RELAY_URL?.trim();
  if (explicit) {
    try {
      const url = new URL(explicit);
      if (url.protocol === 'https:' && !url.username && !url.password) return url.toString();
    } catch { /* try the hosted provider instead */ }
  }
  const base = import.meta.env.VITE_SUPABASE_URL?.trim();
  if (!base) return undefined;
  try {
    const hosted = new URL(base.replace(/^htps:/i, 'https:'));
    const match = /^([a-z0-9]+)\.supabase\.co$/.exec(hosted.hostname);
    if (hosted.protocol === 'https:' && match) {
      return `https://${match[1]}.functions.supabase.co/yahoo-quote`;
    }
  } catch { /* no compatible relay */ }
  return undefined;
}

export async function loadStashAwayMarket(
  now: number,
  fetcher: (url: string, init: RequestInit) => Promise<Response> = fetch,
  testRelay?: string,
): Promise<PublicStashAwayMarket> {
  const relay = testRelay ?? statementQuoteRelay();
  if (!relay) return { prices: [], rates: [] };
  const to = intoDay(now, 'Asia/Kuala_Lumpur');
  const from = isoDay(Date.parse(to)-MAX_AGE*DAY);
  const fxUrl = new URL('https://api.frankfurter.dev/v2/rates');
  fxUrl.search = new URLSearchParams({base:'USD',quotes:'MYR',from,to}).toString();
  const get = async (url: URL) => {
    try {
      const res = await fetcher(url.toString(),{signal:AbortSignal.timeout(8_500),credentials:'omit',referrerPolicy:'no-referrer'});
      return res.ok ? await res.json() as unknown : null;
    } catch { return null; }
  };
  const [rates, series] = await Promise.all([
    get(fxUrl).then(x=>parseRates(x,from,to)),
    Promise.all(STASHAWAY_LISTINGS.map(async listing=>{
      const url = new URL(relay);
      url.searchParams.set('symbol',listing.symbol);
      url.searchParams.set('range','5d');
      const weekly = await get(url);
      const history = parseDailyCloses(weekly,listing,now);
      const raw = obj(list(obj(obj(weekly).chart).result)[0]);
      const rawCloses = list(obj(list(obj(raw.indicators).quote)[0]).close);
      // The chart can publish a null trailing value in the five-day feed even
      // once the exact one-day session is available. Revalidate that feed from
      // scratch; never substitute its regularMarketPrice or a proxy quote.
      if (rawCloses.length && !positive(rawCloses[rawCloses.length-1])) {
        url.searchParams.delete('range');
        const recent = parseDailyCloses(await get(url),listing,now);
        return [...history,...recent.filter(close=>!history.some(h=>h.asOf===close.asOf))];
      }
      return history;
    })),
  ]);
  return { rates,prices:series.flat() };
}

export function dailyStashAwayEstimate(anchor: StatementAnchor, market: PublicStashAwayMarket, now: number): DailyMarketResult {
  if (anchor.statementOnly || anchor.noDailyEstimate) return { estimate:null, reason:'unsupported' };
  const holdings = anchor.holdings.flatMap(holding => {
    const listing = STASHAWAY_LISTINGS.find(x=>x.aliases.includes(holding.securityId));
    return listing && holding.currency==='USD' ? [{...holding,securityId:listing.id}] : [];
  });
  if (holdings.length !== anchor.holdings.length || (!holdings.length && !anchor.cash.length) ||
      anchor.cash.some(c=>c.currency!=='USD')) return {estimate:null,reason:'unsupported'};
  const today = intoDay(now,'Asia/Kuala_Lumpur');
  const earliest = isoDay(Date.parse(today)-MAX_AGE*DAY);
  for (const date of [...new Set(market.rates.map(rate=>rate.asOf))].sort().reverse()) {
    if (!validDay(date) || date<earliest || date>today || date<anchor.asOf) continue;
    // Cash-only snapshots use weekday reference rates, not a synthetic close
    // for weekends; market portfolios additionally require a bar for each ETF.
    const dayOfWeek = new Date(date).getUTCDay();
    if (dayOfWeek===0 || dayOfWeek===6) continue;
    const result = estimateStatementValue({ ...anchor,holdings },{asOf:date,prices:market.prices,rates:market.rates});
    if (result.estimate) return {estimate:result.estimate,reason:null};
  }
  return {estimate:null,reason:'unavailable'};
}

let cached: { expiresAt: number; request: Promise<PublicStashAwayMarket> } | null = null;
/** Shared in-memory cache contains only public quote data, no account fields. */
export function getStashAwayMarket(now = Date.now()): Promise<PublicStashAwayMarket> {
  if (cached && cached.expiresAt>now) return cached.request;
  const request = loadStashAwayMarket(now);
  cached = { expiresAt:now+15*60_000,request };
  return request;
}
