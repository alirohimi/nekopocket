// ============================================================================
// OmniFlow — CurrencyExchangeService (free, no-key FX).
//
// Primary source: open.er-api.com/v6  (free, no API key, covers MYR, JPY,
// KRW, VND, IDR, THB — everything Frankfurter/ECB misses).
// Fallback:   api.frankfurter.app      (ECB reference rates, full coverage
// for the ~30 majors; no MYR).
//
// Pure math (convert, invert) is separated from network so it is
// unit-testable. The service keeps the last good rate set in memory so a
// session never hard-breaks mid-offline; nothing is written to local storage.
// ============================================================================

const ER_API = 'https://open.er-api.com/v6/latest/';
const FRANKFURTER = 'https://api.frankfurter.app/latest?from=';
/** Per-fetch wall clock — a hung FX endpoint must never block the KPI panel. */
const FX_TIMEOUT_MS = 10_000;

/**
 * Static last-known approximations, anchored per 1 USD (units of code per
 * 1 USD). Used ONLY when both live sources fail AND no in-session cache
 *  exists, so `latest()` can never throw: a fully offline/first-load
 *  session still gets usable approximate numbers (flagged source='offline')
 *  instead of a blank KPI panel. These are approximations for display
 *  fallback, not quotes.
 *
 * Task: the anchor MUST cover every currency Settings offers
 * (domain/enums CURRENCIES). The previous hand-written per-base matrix
 * omitted IDR/THB/PHP/VND/INR/KRW/CHF entirely: with base=IDR and both
 * endpoints down, rates collapsed to {IDR: 1}, every conversion went NaN,
 * and the portfolio P&L read exactly 0 (the 2026-12-14 base-switch bug).
 * Deriving any base table from this one anchor via retargetToBase keeps
 * coverage automatic — add new Settings currencies HERE and nowhere else.
 */
const OFFLINE_PER_USD: Record<string, number> = {
  USD: 1, EUR: 0.92, GBP: 0.79, JPY: 155, MYR: 4.25, SGD: 1.35, AUD: 1.5,
  CAD: 1.36, HKD: 7.8, CNY: 7.2, IDR: 16200, THB: 34, PHP: 58, VND: 25500,
  INR: 88, KRW: 1380, CHF: 0.88,
};

export interface RatesForBase {
  base: string;
  /** units of `code` per 1 unit of base. rates[code] = 1 base = rates[code] code. */
  rates: Record<string, number>;
  asOf: number;
  source: 'er-api' | 'frankfurter' | 'daily' | 'cache' | 'offline';
}

/** Pure: convert `amount` in `from` to `to` using units-of-`to`-per-1-`from`. */
export function convert(
  amount: number,
  from: string,
  to: string,
  ratesPer1From: Record<string, number>,
): number {
  if (from === to) return amount;
  const r = ratesPer1From[to];
  if (r === undefined || !isFinite(r)) return NaN;
  return amount * r;
}

/** Pure: invert a base-rate table so it expresses 1 unit of `newBase`. */
export function retargetToBase(
  baseRates: Record<string, number>,
  newBase: string,
): Record<string, number> {
  // baseRates[x] = units of x per 1 oldBase.
  // We want units of x per 1 newBase = baseRates[x] / baseRates[newBase].
  const newBaseInOld = baseRates[newBase] ?? 1;
  const out: Record<string, number> = { [newBase]: 1 };
  for (const [code, unitsPer1Old] of Object.entries(baseRates)) {
    out[code] = unitsPer1Old / newBaseInOld;
  }
  return out;
}

async function fetchWithTimeout(url: string, ms: number): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchER(base: string): Promise<RatesForBase> {
  const res = await fetchWithTimeout(ER_API + base.toUpperCase(), FX_TIMEOUT_MS);
  if (!res.ok) throw new Error(`er-api ${res.status}`);
  const j = await res.json();
  if (!j || j.result !== 'success' || !j.rates) throw new Error('er-api bad shape');
  return {
    // er-api's payload field is `base_code` (there is no `base`) — reading
    // j.base yielded undefined, so RatesForBase.base never matched the
    // requested base and the in-session cache check could never hit.
    base: j.base_code ?? j.base ?? base.toUpperCase(),
    rates: j.rates, // units of each currency per 1 base
    asOf: Date.now(),
    source: 'er-api',
  };
}

async function fetchFrankfurter(base: string): Promise<RatesForBase> {
  const res = await fetchWithTimeout(`${FRANKFURTER}${base.toUpperCase()}`, FX_TIMEOUT_MS);
  if (!res.ok) throw new Error(`frankfurter ${res.status}`);
  const j = await res.json();
  if (!j || !j.rates) throw new Error('frankfurter bad shape');
  return { base: j.base, rates: j.rates, asOf: Date.now(), source: 'frankfurter' };
}

export class CurrencyExchangeService {
  private cache: RatesForBase | null = null;
  /** Daily-anchored FX snapshot: one rate set per UTC trading day, shared
   *  across the session (in-memory) and surviving a page reload via
   *  sessionStorage (keyed by UTC date). This mirrors how a broker like
   *  StashAway prices an account: a single FX rate per day, not a live spot
   *  that re-fetches every 60s and drifts intraday. Within a day the FX is
   *  stable, so the portfolio value doesn't wander minute-to-minute; it only
   *  resets at the UTC day boundary. */
  private dailyCache: { day: string; base: string; rates: RatesForBase } | null = null;

  private remember(r: RatesForBase) {
    this.cache = r; // session-only: never written to local storage
  }

  /** UTC calendar day key (YYYY-MM-DD). One FX snapshot per day, matching a
   *  broker's daily pricing cadence. */
  private static dayKey(now = new Date()): string {
    return now.toISOString().slice(0, 10);
  }

  private loadDaily(base: string): RatesForBase | null {
    const day = CurrencyExchangeService.dayKey();
    if (this.dailyCache && this.dailyCache.day === day && this.dailyCache.base === base) {
      return this.dailyCache.rates;
    }
    try {
      const raw = sessionStorage.getItem(`omniflow.fx.daily.${day}.${base.toUpperCase()}`);
      if (raw) {
        const parsed: RatesForBase = JSON.parse(raw);
        if (parsed && typeof parsed.rates === 'object' && Object.keys(parsed.rates).length > 0) {
          this.dailyCache = { day, base, rates: parsed };
          return parsed;
        }
      }
    } catch {
      /* sessionStorage unavailable (SSR/tests/private mode) — in-memory only */
    }
    return null;
  }

  private storeDaily(rates: RatesForBase, base: string) {
    const day = CurrencyExchangeService.dayKey();
    this.dailyCache = { day, base, rates };
    try {
      sessionStorage.setItem(`omniflow.fx.daily.${day}.${base.toUpperCase()}`, JSON.stringify(rates));
    } catch {
      /* best-effort: in-memory daily cache still applies for this session */
    }
  }

  /** Fetch rates for `base`, preferring today's daily-anchored snapshot.
   *  Within a UTC trading day the same FX set is reused (so the portfolio
   *  value is stable and tracks a broker's one-rate-per-day model); a new
   *  fetch only happens on the first call of the day or when both live
   *  endpoints fail. Falls back to the in-session rate set, then to the
   *  static OFFLINE_FALLBACK approximations. NEVER throws. */
  async latest(base: string): Promise<RatesForBase> {
    const daily = this.loadDaily(base);
    if (daily) {
      return { ...daily, source: 'daily' };
    }
    const errors: string[] = [];
    for (const fn of [() => fetchER(base), () => fetchFrankfurter(base)]) {
      try {
        const r = await fn();
        this.remember(r);
        this.storeDaily(r, base);
        return r;
      } catch (e) {
        errors.push(e instanceof Error ? e.message : String(e));
      }
    }
    if (this.cache && this.cache.base === base) {
      return { ...this.cache, source: 'cache' };
    }
    // Last resort: static approximations so the app never hard-breaks with
    // zero network. Every Settings currency is covered by the USD anchor,
    // so conversions stay finite (approximate) instead of collapsing to
    // NaN -> 0. Truly unknown bases (not in Settings) keep the minimal
    // self-only table: same-currency holdings still value, foreign ones
    // show '—' rather than silently WRONG numbers.
    const b = base.toUpperCase();
    const rates: Record<string, number> =
      OFFLINE_PER_USD[b] !== undefined ? retargetToBase(OFFLINE_PER_USD, b) : { [b]: 1 };
    return { base: b, rates, asOf: Date.now(), source: 'offline' };
  }

  /** Convert `amount` in `fromCurrency` to `toCurrency`. `rates` is a
   *  per-1-base table (rates[code] = units of `code` per 1 base), so units
   *  of `to` per 1 `from` = rates[to] / rates[from]. */
  convert(amount: number, from: string, to: string, rates: RatesForBase): number {
    if (from === to) return amount;
    const f = rates.rates[from];
    const t = rates.rates[to];
    if (f === undefined || t === undefined || !isFinite(f) || !isFinite(t) || f === 0) return NaN;
    return amount * (t / f);
  }

  /** Convenience: convert `amount` in `fromCurrency` to the base currency.
   *  units of base per 1 `from` = 1 / rates[from]. */
  toBase(amount: number, from: string, rates: RatesForBase): number {
    if (from === rates.base) return amount;
    const f = rates.rates[from];
    if (f === undefined || !isFinite(f) || f === 0) return NaN;
    return amount / f;
  }

  /** Rate of `from` in `to`, i.e. units of `to` per 1 `from` = rates[to] / rates[from]. */
  rate(from: string, to: string, rates: RatesForBase): number {
    if (from === to) return 1;
    const f = rates.rates[from];
    const t = rates.rates[to];
    if (f === undefined || t === undefined || f === 0) return NaN;
    return t / f;
  }
}

export const fxService = new CurrencyExchangeService();

export const __test = { convert, retargetToBase, fetchER, fetchFrankfurter };
