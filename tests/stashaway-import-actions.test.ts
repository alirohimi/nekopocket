import { describe, expect, it } from 'vitest';
import type { InvestmentAccount, StashAwayStatementRecord } from '../src/domain/types';
import { suggestStashAwayStatementAccount } from '../src/insights/stashawayStatementSave';

const statement: StashAwayStatementRecord = {
  portfolioName: 'Income Fund',
  statementUsdMyr: null,
  anchor: { asOf: '2025-11-30', verifiedMyr: 110, holdings: [], cash: [{ amount: 110, currency: 'MYR' }] },
};
const account = (id: string, platformName: string): InvestmentAccount =>
  ({ id, platformName, accountType: 'robo', baseCurrencyValue: 42, lastUpdated: 1 });

describe('actionable StashAway import', () => {
  it('suggests a uniquely recognizable StashAway alias without accepting it on behalf of the user', () => {
    const match = account('income', 'StashAway – Income Fund');
    expect(suggestStashAwayStatementAccount([match, account('other', 'Unrelated')], statement)).toBe('income');
  });
  it('does not guess when multiple accounts have the same alias, or the account is already linked or assigned', () => {
    const first = account('one', 'StashAway – Income Fund');
    const second = account('two', 'Income Fund (StashAway)');
    expect(suggestStashAwayStatementAccount([first, second], statement)).toBe('');
    expect(suggestStashAwayStatementAccount([{ ...first, stashAwayReportPortfolioName: 'Other portfolio' }], statement)).toBe('');
    expect(suggestStashAwayStatementAccount([first], statement, new Set(['one']))).toBe('');
    expect(suggestStashAwayStatementAccount([account('noise', 'Income Fund Growth')], statement)).toBe('');
  });
});
