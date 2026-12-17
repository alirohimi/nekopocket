import type { StatementAnchor } from '../domain/types';
export type { StatementAnchor } from '../domain/types';

/** Local calculation from reviewed, normalized statement data. No network or vault dependencies. */
export interface ValuationSnapshot {
  asOf: string;
  prices: ReadonlyArray<{
    securityId: string; currency: string; close: number; asOf: string;
    kind: 'closing-price' | 'nav' | 'proxy';
  }>;
  rates: ReadonlyArray<{ currency: string; myrPerUnit: number; asOf: string }>;
}

type ValueAt = { valueMyr: number; asOf: string };
type UnavailableReason = 'invalid-statement' | 'invalid-valuation-date' | 'unusable-price' | 'unusable-fx';
export type StatementValuation =
  | { verified: ValueAt; estimate: ValueAt }
  | { verified: ValueAt | null; estimate: null; reason: UnavailableReason };

const positive = (n: number) => Number.isFinite(n) && n > 0;
const nonNegative = (n: number) => Number.isFinite(n) && n >= 0;
const currencyCode = (code: string) => /^[A-Z]{3}$/.test(code);

function calendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/**
 * The caller must supply the latest complete valuation date, not the wall
 * clock date, and only use reviewed snapshots with no unaccounted movements.
 * Incomplete same-date data is never substituted with proxies or cached FX.
 */
export function estimateStatementValue(anchor: StatementAnchor, snapshot: ValuationSnapshot): StatementValuation {
  const verified = calendarDate(anchor.asOf) && nonNegative(anchor.verifiedMyr)
    ? { valueMyr: anchor.verifiedMyr, asOf: anchor.asOf } : null;
  const unavailable = (reason: UnavailableReason): StatementValuation => ({ verified, estimate: null, reason });
  if (
    !verified || (!anchor.holdings.length && !anchor.cash.length) ||
    new Set(anchor.holdings.map(h => h.securityId)).size !== anchor.holdings.length ||
    new Set(anchor.cash.map(c => c.currency)).size !== anchor.cash.length ||
    anchor.holdings.some(h => !h.securityId.trim() || !currencyCode(h.currency) || !positive(h.units)) ||
    anchor.cash.some(c => !currencyCode(c.currency) || !nonNegative(c.amount))
  ) return unavailable('invalid-statement');

  if (!calendarDate(snapshot.asOf) || snapshot.asOf < anchor.asOf) return unavailable('invalid-valuation-date');

  function fx(currency: string): number | null {
    if (currency === 'MYR') return 1;
    const matches = snapshot.rates.filter(rate => rate.currency === currency && rate.asOf === snapshot.asOf);
    return matches.length === 1 && positive(matches[0].myrPerUnit) ? matches[0].myrPerUnit : null;
  }

  let total = 0;
  for (const holding of anchor.holdings) {
    const matches = snapshot.prices.filter(price => price.securityId === holding.securityId &&
      price.currency === holding.currency && price.asOf === snapshot.asOf &&
      (price.kind === 'closing-price' || price.kind === 'nav'));
    if (matches.length !== 1 || !positive(matches[0].close)) return unavailable('unusable-price');
    const rate = fx(holding.currency);
    if (rate === null) return unavailable('unusable-fx');
    total += holding.units * matches[0].close * rate;
  }
  for (const cash of anchor.cash) {
    if (cash.amount === 0) continue;
    const rate = fx(cash.currency);
    if (rate === null) return unavailable('unusable-fx');
    total += cash.amount * rate;
  }
  const minorUnits = Math.round(total * 100);
  if (!Number.isSafeInteger(minorUnits)) return unavailable('invalid-statement');
  return { verified, estimate: { valueMyr: minorUnits / 100, asOf: snapshot.asOf } };
}
