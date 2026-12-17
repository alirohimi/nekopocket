import { describe, expect, it } from 'vitest';
import { estimateStatementValue, type StatementAnchor, type ValuationSnapshot } from '../src/insights/statementValuation';

const anchor: StatementAnchor = {
  asOf: '2026-11-30', verifiedMyr: 302,
  holdings: [{ securityId: 'FUND-1', currency: 'USD', units: 5 }],
  cash: [{ currency: 'USD', amount: 15 }, { currency: 'MYR', amount: 2 }],
};
const snapshot: ValuationSnapshot = {
  asOf: '2026-12-16',
  prices: [{ securityId: 'FUND-1', currency: 'USD', close: 12, asOf: '2026-12-16', kind: 'closing-price' }],
  rates: [{ currency: 'USD', myrPerUnit: 4.2, asOf: '2026-12-16' }],
};

describe('statement-based valuation', () => {
  it('keeps the verified amount separate and values exact units plus both cash currencies', () => {
    expect(estimateStatementValue(anchor, snapshot)).toEqual({
      verified: { valueMyr: 302, asOf: '2026-11-30' },
      estimate: { valueMyr: 317, asOf: '2026-12-16' },
    });
  });

  it('does not manufacture partial values when a security price is unavailable', () => {
    expect(estimateStatementValue(anchor, { ...snapshot, prices: [] })).toMatchObject({
      verified: { valueMyr: 302 }, estimate: null, reason: 'unusable-price',
    });
  });

  it('rejects old closing prices, basis-currency mismatches, and price proxies', () => {
    for (const patch of [{ asOf: '2026-12-15' }, { currency: 'GBP' }, { kind: 'proxy' as const }]) {
      expect(estimateStatementValue(anchor, {
        ...snapshot, prices: [{ ...snapshot.prices[0], ...patch }],
      })).toMatchObject({ estimate: null, reason: 'unusable-price' });
    }
  });

  it('requires dated FX for foreign cash as well as foreign assets', () => {
    expect(estimateStatementValue({ ...anchor, holdings: [] }, {
      ...snapshot, rates: [{ ...snapshot.rates[0], asOf: '2026-12-15' }],
    })).toMatchObject({ estimate: null, reason: 'unusable-fx' });
  });

  it('does not calculate from an earlier or invalid valuation date', () => {
    for (const asOf of ['2026-11-29', '2026-11-31']) {
      expect(estimateStatementValue(anchor, { ...snapshot, asOf })).toMatchObject({
        estimate: null, reason: 'invalid-valuation-date',
      });
    }
  });

  it('rejects duplicate holdings and invalid units rather than overcounting', () => {
    for (const holdings of [[...anchor.holdings, ...anchor.holdings], [{ ...anchor.holdings[0], units: NaN }]]) {
      expect(estimateStatementValue({ ...anchor, holdings }, snapshot)).toMatchObject({
        estimate: null, reason: 'invalid-statement',
      });
    }
  });

  it('supports a fully reconciled cash-only account without synthetic market prices', () => {
    expect(estimateStatementValue({
      ...anchor, holdings: [], cash: [{ currency: 'MYR', amount: 2.25 }],
    }, { ...snapshot, prices: [], rates: [] })).toMatchObject({ estimate: { valueMyr: 2.25 } });
  });

  it('does not mislabel an empty source as a zero portfolio', () => {
    expect(estimateStatementValue({ ...anchor, holdings: [], cash: [] }, snapshot)).toMatchObject({
      estimate: null, reason: 'invalid-statement',
    });
  });
});
