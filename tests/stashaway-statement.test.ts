import { describe, expect, it } from 'vitest';
import { discoverStashAwayStatementPreviews, inspectStashAwayStatement, parseStashAwayMonthlyStatement } from '../src/insights/stashawayStatement';

import { syntheticMixedStatementText, syntheticStatementText as sample } from './fixtures/stashaway-statement';

describe('StashAway Malaysia monthly statement', () => {
  it('extracts a reconciled anchor for the selected portfolio without relying on its name', () => {
    expect(parseStashAwayMonthlyStatement(sample, 'Team savings')).toMatchObject({
      ok: true,
      anchor: {
        asOf: '2025-11-30', verifiedMyr: 369,
        holdings: [{ securityId: 'ABCD', currency: 'USD', units: 6.25 }],
        cash: [{ currency: 'USD', amount: 10 }],
      },
      statementUsdMyr: 4.1,
    });
  });
  it('rejects if detail totals differ from the MYR summary', () => {
    expect(parseStashAwayMonthlyStatement(sample.replace('RM 369.00', 'RM 380.00'), 'Team savings')).toMatchObject({
      ok: false, reason: 'unreconciled',
    });
  });
  it('rejects missing units instead of guessing from closing balances', () => {
    expect(parseStashAwayMonthlyStatement(sample.replace(' 6.250000', ''), 'Team savings')).toMatchObject({ ok: false });
  });
  it('won’t silently substitute a different portfolio', () => {
    expect(parseStashAwayMonthlyStatement(sample, 'Another portfolio')).toMatchObject({ ok: false });
  });
  it('rejects a duplicate instrument, even when its amounts would sum to the displayed total', () => {
    const duplicate = sample.replace('Cash USD $10.00 - - - $10.00', 'More Equity $10.00 - - - $10.00 0.00% 1.0000 (ABCD)');
    expect(parseStashAwayMonthlyStatement(duplicate, 'Team savings')).toMatchObject({ ok: false });
  });
  it('supports percentage columns adjacent to the closing amount', () => {
    expect(parseStashAwayMonthlyStatement(sample.replace('$80.00 -0.10%', '$80.00-0.10%'), 'Team savings')).toMatchObject({ ok: true });
  });
  it('handles ticker on the same line as the name', () => {
    const inlineTicker = sample.replace('Example Equity ETF ', 'Example Equity ETF (ABCD) ').replace('\n(ABCD)', '');
    expect(parseStashAwayMonthlyStatement(inlineTicker, 'Team savings')).toMatchObject({ ok: true });
  });
});

describe('automatic portfolio discovery', () => {
  it('finds the exact portfolio label without asking the user to type it', () => {
    expect(discoverStashAwayStatementPreviews(sample).map(x=>x.portfolioName)).toEqual(['Team savings']);
  });

  it('offers both reconciled portfolios and excludes similarly named unsupported rows', () => {
    const multi = sample
      .replace('Closing balance is based', 'Holiday investment RM 350.00 RM 20.00 -RM 0.50 -RM 0.50 RM 369.00\nClosing balance is based')
      .replace('TRANSACTIONS / NOV 2025', 'Holiday investment\n' +
        sample.slice(sample.indexOf('Reporting Currency: USD'), sample.indexOf('\n4\nTRANSACTIONS')) +
        '\nTRANSACTIONS / NOV 2025');
    expect(discoverStashAwayStatementPreviews(multi).map(x=>x.portfolioName)).toEqual(['Team savings','Holiday investment']);
    expect(discoverStashAwayStatementPreviews(multi.replace(/Reporting Currency: USD/g,'Reporting Currency: MYR'))).toEqual([]);
  });
});

describe('statement preview diagnostics preserve import eligibility', () => {
  it('returns exact skip reasons and never interprets transaction rows as portfolios', () => {
    const text = syntheticMixedStatementText + `\nTransaction heading\nReporting Currency: USD
Opening Balance Cash In Cash Out Closing Balance`;
    const inspected = inspectStashAwayStatement(text);
    expect(inspected.ready.map(item => item.portfolioName)).toEqual(['Team savings']);
    expect(inspected.skipped).toEqual([
      { portfolioName: 'Sample MYR Cash', reason: 'unsupported-currency' },
      { portfolioName: 'Sample Mismatched', reason: 'unreconciled' },
      { portfolioName: 'Sample Cash Yield', reason: 'missing-summary' },
    ]);
  });
  it('does not mark a portfolio with duplicate summary names ready', () => {
    const row = sample.split('\n').find(line => line.startsWith('Team savings RM'))!;
    const text = sample.replace(row, row + '\n' + row.toLowerCase().replace(/rm/g, 'RM'));
    expect(inspectStashAwayStatement(text)).toEqual({ready:[], skipped:[
      {portfolioName:'Team savings',reason:'ambiguous-portfolio'},
    ]});
  });
});
