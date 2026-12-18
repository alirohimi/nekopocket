import { describe, expect, it } from 'vitest';
import { inspectStashAwayStatement, parseStashAwayMonthlyStatement } from '../src/insights/stashawayStatement';
import { applyStashAwayStatement } from '../src/insights/stashawayStatementSave';
import { syntheticMixedStatementText as mixed, syntheticStatementText as usd } from './fixtures/stashaway-statement';
import { dailyStashAwayEstimate } from '../src/services/stashawayMarket';
import type { InvestmentAccount } from '../src/domain/types';

const cashOnly = mixed.replace(
  'Closing balance is based',
  'Sample Cash Yield RM 4.10 - - - RM 4.10\nClosing balance is based',
);
const myr = usd.replace('Reporting Currency: USD', 'Reporting Currency: MYR')
  .replace(' (1 USD = 4.1000 MYR)', '')
  .replace('RM 369.00', 'RM 90.00')
  .replace(/\$/g, 'RM ').replace('Cash USD', 'Cash MYR');

describe('portfolio-currency-independent statement preview', () => {
  it('discovers MYR cash and USD cash yield in the same statement as a USD investment', () => {
    const { ready, skipped } = inspectStashAwayStatement(cashOnly);
    expect(ready.map(x => [x.portfolioName, x.anchor.verifiedMyr, x.anchor.cash[0]?.currency])).toEqual([
      ['Team savings', 369, 'USD'], ['Sample MYR Cash', 1, 'MYR'], ['Sample Cash Yield', 4.1, 'USD'],
    ]);
    expect(skipped).toEqual([{ portfolioName:'Sample Mismatched', reason:'unreconciled' }]);
  });

  it('reconciles a MYR investment without substituting USD or inventing a rate', () => {
    expect(parseStashAwayMonthlyStatement(myr, 'Team savings')).toMatchObject({
      ok: true, statementUsdMyr: null, anchor: { verifiedMyr: 90, asOf: '2025-11-30',
        holdings: [{ securityId:'ABCD', currency:'MYR', units:6.25 }], cash: [{ currency:'MYR', amount:10 }] },
    });
  });

  it('rejects a conflicting cash balance and keeps transactions out of the details search', () => {
    expect(parseStashAwayMonthlyStatement(cashOnly.replace('Cash RM 1.00 - - RM 1.00','Cash RM 1.00 - - RM 2.00'), 'Sample MYR Cash')).toMatchObject({ ok:false, reason:'unreconciled' });
    expect(parseStashAwayMonthlyStatement(cashOnly.replace('Sample MYR Cash\nReporting Currency:', 'TRANSACTIONS / NOV 2025\nSample MYR Cash\nReporting Currency:'), 'Sample MYR Cash')).toMatchObject({ok:true, anchor:{statementOnly:true, cash:[]}});
  });

  it('imports a valid dated MYR summary for a different reporting currency, without feeding daily valuation', () => {
    const statement = usd.replace('Reporting Currency: USD', 'Reporting Currency: SGD');
    const row = parseStashAwayMonthlyStatement(statement, 'Team savings');
    expect(row).toMatchObject({ ok: true, anchor: { verifiedMyr: 369, holdings: [], cash: [], statementOnly: true } });
    if (!row.ok) return;
    expect(dailyStashAwayEstimate(row.anchor, { prices: [], rates: [] }, Date.UTC(2025, 11, 1)))
      .toMatchObject({ estimate: null, reason: 'unsupported' });
    const account: InvestmentAccount = { id:'safe', accountType:'robo', platformName:'Sample', baseCurrencyValue:200, lastUpdated:300 };
    const out = applyStashAwayStatement([account], 'safe', { ...row, portfolioName:'Team savings' });
    expect(out).toMatchObject({ ok:true, accounts:[{ baseCurrencyValue:200, stashAwayMonthlyReports:[{ closingMyrCents:36900 }] }] });
  });

  it('keeps a monthly report for a product with a different details table, without inventing holdings', () => {
    const text = myr.replace('Opening Balance Bought Sold Dividends Closing Balance Profit/Loss % Total',
      'Opening Balance Units Held NAV Closing Balance');
    expect(parseStashAwayMonthlyStatement(text, 'Team savings')).toMatchObject({
      ok:true, anchor:{ statementOnly:true, holdings:[], cash:[] }, monthSummary:{closingMyrCents:9000},
    });
  });

  it('rejects a duplicate detail heading even when it changes currency', () => {
    const duplicate = usd.replace('TRANSACTIONS / NOV 2025', 'Team savings\nReporting Currency: SGD\nTRANSACTIONS / NOV 2025');
    expect(parseStashAwayMonthlyStatement(duplicate, 'Team savings')).toMatchObject({ok:false, reason:'ambiguous-portfolio'});
  });

  it('adds a cash statement without mutating balances or allowing a repeat import', () => {
    const account: InvestmentAccount = { id:'safe', accountType:'cash', platformName:'Sample', baseCurrencyValue:200,
      lastUpdated:300, brokerValueBase:210, initialDepositBase:180 };
    const row = parseStashAwayMonthlyStatement(cashOnly,'Sample MYR Cash');
    expect(row.ok).toBe(true);
    if (!row.ok) return;
    const input = { ...row, portfolioName:'Sample MYR Cash' };
    const out = applyStashAwayStatement([account], 'safe', input);
    expect(out).toMatchObject({ok:true, accounts:[{ ...account, stashAwayStatement:{anchor:{verifiedMyr:1}} }]});
    expect(account.stashAwayStatement).toBeUndefined();
    if (out.ok) expect(applyStashAwayStatement(out.accounts,'safe',input)).toMatchObject({ok:false,reason:'same-or-older'});
  });
});
