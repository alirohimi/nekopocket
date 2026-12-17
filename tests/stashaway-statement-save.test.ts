import { describe, expect, it } from 'vitest';
import { applyStashAwayStatement } from '../src/insights/stashawayStatementSave';
import type { InvestmentAccount } from '../src/domain/types';
import { parseStashAwayMonthlyStatement } from '../src/insights/stashawayStatement';
import { syntheticStatementText } from './fixtures/stashaway-statement';

const parsed = parseStashAwayMonthlyStatement(syntheticStatementText, 'Team savings');
if (!parsed.ok) throw new Error('invalid synthetic statement');
const statement = { portfolioName: 'Team savings', anchor: parsed.anchor, statementUsdMyr: parsed.statementUsdMyr };
const account: InvestmentAccount = {
  id: 'qa-invest', platformName: 'Test Investment', accountType: 'robo',
  baseCurrencyValue: 400, lastUpdated: 123, brokerValueBase: 400, initialDepositBase: 300,
};
const sibling = { ...account, id: 'other' };
const cash = { ...account, accountType: 'cash' as const, id: 'cash' };

describe('date-checked, per-account StashAway statement save', () => {
  it('only updates the selected portfolio statement, leaves balances and adjacent accounts alone', () => {
    const result = applyStashAwayStatement([account, sibling], account.id, statement);
    expect(result).toMatchObject({ ok: true, accounts: [{ ...account, stashAwayStatement: statement }, sibling] });
    if (result.ok) {
      expect(result.accounts[1]).toBe(sibling);
      expect(result.accounts[0].stashAwayStatement?.anchor).not.toBe(statement.anchor);
    }
  });
  it('blocks duplicate, older and different portfolio names before replacing', () => {
    const saved = { ...account, stashAwayStatement: statement };
    const next = { ...statement, anchor: { ...statement.anchor, asOf: '2025-12-31' } };
    expect(applyStashAwayStatement([saved], saved.id, statement)).toEqual({ ok: false, reason: 'same-or-older' });
    expect(applyStashAwayStatement([saved], saved.id, {
      ...statement, anchor: { ...statement.anchor, asOf: '2025-10-31' },
    })).toEqual({ ok: false, reason: 'same-or-older' });
    expect(applyStashAwayStatement([saved], saved.id, { ...next, portfolioName: 'Other' }))
      .toEqual({ ok: false, reason: 'different-portfolio' });
    expect(applyStashAwayStatement([saved], saved.id, next)).toMatchObject({ ok: true });
  });
  it('rejects an invalid destination or malformed anchor', () => {
    expect(applyStashAwayStatement([cash], cash.id, statement)).toEqual({ ok: false, reason: 'invalid-account' });
    expect(applyStashAwayStatement([account], 'not-this-vault', statement)).toEqual({ ok: false, reason: 'invalid-account' });
    expect(applyStashAwayStatement([account], account.id, { ...statement, anchor: {
      ...statement.anchor, asOf: '2025-02-30',
    } })).toEqual({ ok: false, reason: 'invalid-statement' });
  });
});
