import { describe, expect, it } from 'vitest';
import { applyStashAwayStatements, autoMatchStashAwayStatement } from '../src/insights/stashawayStatementSave';
import { inspectStashAwayStatement } from '../src/insights/stashawayStatement';
import { syntheticMixedStatementText } from './fixtures/stashaway-statement';
import type { InvestmentAccount } from '../src/domain/types';

const records = inspectStashAwayStatement(syntheticMixedStatementText).ready;
const accounts: InvestmentAccount[] = [
  { id:'a', platformName:'Team savings', accountType:'robo', baseCurrencyValue:999, lastUpdated:100 },
  { id:'b', platformName:'Sample MYR Cash', accountType:'cash', baseCurrencyValue:888, lastUpdated:100 },
];
const picks = records.map((statement, i) => ({ accountId:accounts[i].id, statement }));

describe('batch statement import', () => {
  it('saves both statements and keeps original account balances', () => {
    expect(applyStashAwayStatements(accounts,picks)).toMatchObject({ok:true, accounts:[
      {id:'a',baseCurrencyValue:999,stashAwayStatement:{portfolioName:'Team savings'}},
      {id:'b',baseCurrencyValue:888,stashAwayStatement:{portfolioName:'Sample MYR Cash'}},
    ]});
    expect(accounts.every(a => !a.stashAwayStatement)).toBe(true);
  });

  it('rejects a missing destination or the same destination twice without saving earlier entries', () => {
    expect(applyStashAwayStatements(accounts,[picks[0],{...picks[1],accountId:'unknown'}])).toMatchObject({ok:false,reason:'invalid-account'});
    expect(applyStashAwayStatements(accounts,[picks[0],{...picks[1],accountId:'a'}])).toMatchObject({ok:false,reason:'duplicate-account'});
    expect(accounts[0].stashAwayStatement).toBeUndefined();
  });

  it('leaves already imported records unchanged while importing the rest', () => {
    const existing = applyStashAwayStatements(accounts,[picks[0]]);
    expect(existing.ok).toBe(true);
    if (!existing.ok) return;
    const batch = applyStashAwayStatements(existing.accounts,picks);
    expect(batch).toMatchObject({ok:true,saved:1,unchanged:1});
    if (batch.ok) {
      expect(batch.accounts[0]).toBe(existing.accounts[0]);
      expect(batch.accounts[1].stashAwayStatement?.anchor.verifiedMyr).toBe(1);
    }
    expect(applyStashAwayStatements(existing.accounts,[picks[0]])).toMatchObject({ok:true,saved:0,unchanged:1});
  });

  it('uses unique recorded or exact names, with no fuzzy or ambiguous matching', () => {
    expect(autoMatchStashAwayStatement(accounts,records[1])).toBe('b');
    expect(autoMatchStashAwayStatement([...accounts,{...accounts[1],id:'c'}],records[1])).toBe('');
    expect(autoMatchStashAwayStatement([{...accounts[1],platformName:'Similar MYR Cash'}],records[1])).toBe('');
    expect(autoMatchStashAwayStatement([{...accounts[1],platformName:'Renamed',stashAwayReportPortfolioName:'  SAMPLE  MYR CASH '}],records[1])).toBe('b');
  });
});
