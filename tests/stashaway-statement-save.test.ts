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

describe('monthly reports do not replace tracked balances', () => {
  const report = { month: '2025-11', openingMyrCents: 35000, closingMyrCents: 36900,
    netCashFlowMyrCents: 2000, returnMyrCents: -50, feesMyrCents: -50 };
  const input = { ...statement, monthSummary: report };
  it('stores monthly fields only in the selected account and allows a one-time legacy backfill', () => {
    const existing = { ...account, stashAwayStatement: statement };
    const saved = applyStashAwayStatement([existing, sibling], account.id, {
      ...input, monthSummary: { ...report, rawText: 'must never be retained' } as typeof report,
    });
    expect(saved).toMatchObject({ok: true, accounts: [{ ...existing, stashAwayMonthlyReports: [report] }, sibling] });
    if (!saved.ok) return;
    expect(saved.accounts[0].stashAwayStatement).toBe(statement);
    expect(saved.accounts[0].stashAwayMonthlyReports).toEqual([report]);
    expect(applyStashAwayStatement(saved.accounts, account.id, input)).toEqual({ok: false, reason: 'same-or-older'});
  });
  it('keeps later statements active while adding an earlier report, sorting newest first', () => {
    const next = { ...input, anchor: { ...statement.anchor, asOf: '2025-12-31' },
      monthSummary: { ...report, month: '2025-12' } };
    const newer = applyStashAwayStatement([account], account.id, next);
    expect(newer.ok).toBe(true);
    if (!newer.ok) return;
    const result = applyStashAwayStatement(newer.accounts, account.id, input);
    expect(result).toMatchObject({ok: true, accounts: [{
      stashAwayStatement: {anchor: {asOf: '2025-12-31'}}, stashAwayMonthlyReports: [next.monthSummary, report],
    }]});
  });
  it('rejects incorrect report month, mismatched closing balance, invalid fee, and conflicting legacy balance', () => {
    for (const bad of [{ month: '2025-10' }, { closingMyrCents: 36999 }, { feesMyrCents: 100 }]) {
      expect(applyStashAwayStatement([account], account.id, { ...input, monthSummary: { ...report, ...bad } }))
        .toEqual({ok: false, reason: 'invalid-statement'});
    }
    expect(applyStashAwayStatement([{ ...account, stashAwayStatement: {
      ...statement, anchor: { ...statement.anchor, verifiedMyr: 400 },
    }}], account.id, input)).toEqual({ok:false, reason:'invalid-statement'});
  });
});

it('keeps only the latest 24 summaries and does not report success for a discarded month', () => {
  const report = (month: string) => ({ month, openingMyrCents: 35000, closingMyrCents: 36900,
    netCashFlowMyrCents: 1900, returnMyrCents: 0, feesMyrCents: 0 });
  const months = Array.from({ length: 24 }, (_, i) => `${2024 + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2,'0')}`);
  const existing = { ...account, stashAwayStatement: { ...statement, anchor: { ...statement.anchor, asOf: '2025-12-31' } },
    stashAwayMonthlyReports: months.reverse().map(report) };
  expect(applyStashAwayStatement([existing], account.id, { ...statement, anchor: { ...statement.anchor, asOf: '2023-12-31' },
    monthSummary: report('2023-12') })).toEqual({ ok: false, reason: 'same-or-older' });
  const next = applyStashAwayStatement([existing], account.id, { ...statement, anchor: { ...statement.anchor, asOf: '2026-01-31' },
    monthSummary: report('2026-01') });
  expect(next.ok && next.accounts[0].stashAwayMonthlyReports?.length).toBe(24);
  expect(next.ok && next.accounts[0].stashAwayMonthlyReports?.map(r => r.month))
    .toEqual(['2026-01', ...months.slice(0, 23)]);
});

it('explicitly flags a corrected breakdown that has the same closing balance, preserving the prior report', () => {
  const report = { month:'2025-11',openingMyrCents:35000,closingMyrCents:36900,
    netCashFlowMyrCents:2000,returnMyrCents:-50,feesMyrCents:-50 };
  const saved={...account,stashAwayStatement:statement,stashAwayMonthlyReports:[report]};
  const revised={...report,netCashFlowMyrCents:1950,returnMyrCents:0};
  expect(applyStashAwayStatement([saved],saved.id,{...statement,monthSummary:revised}))
    .toEqual({ok:false,reason:'conflicting-report'});
  expect(saved.stashAwayMonthlyReports).toEqual([report]);
});
