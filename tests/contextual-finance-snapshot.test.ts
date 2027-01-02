import {describe,it,expect} from 'vitest';
import {buildPrivateFinanceSnapshot,renderCombinedAssets,renderInvestmentProfit} from '../src/insights/privateFinanceSnapshot';
import {buildMarketInsights} from '../src/insights/marketInsights';
import type {CoachContext} from '../src/ai/coach';
import {privateFixture,NOW} from './contextual-finance-fixture';
describe('canonical finance snapshot',()=>{
 it('combines exactly 60k invested including 2k pending with the selected 30k reserve valuation; not raw holding value',()=>{
  const s=buildPrivateFinanceSnapshot(privateFixture(),NOW);
  expect(s.investments).toBe(60000);expect(s.reserve?.reserve).toBe(30000);expect(s.combined).toBe(90000);expect(s.pending).toBe(2000);expect(s.pnl).toBeNull();
  const a=renderCombinedAssets(s,'en');expect(a).toContain('90,000.00');expect(a).toContain('66.7%');expect(a).toContain('33.3%');expect(a).toContain('2,000.00');expect(a).toMatch(/already included/i);expect(a).not.toMatch(/net worth:|USD|\$90,000/i);
 });
 it('uses the same target bucket calculation as Market Insights for equity-us and gold ETF',()=>{
  const c=privateFixture(),s=buildPrivateFinanceSnapshot(c,NOW);expect(s.targets).toEqual(buildMarketInsights(c,NOW,{}).targets);expect(s.targets.find(x=>x.key==='equity-us')?.actualPct).toBe(70);expect(s.targets.find(x=>x.key==='gold')?.actualPct).toBe(10);
 });
 it.each(['duplicate','missing-account','unverified-fx'] as const)('withholds combined total on unverifiable reserve: %s',issue=>{
  const c=privateFixture();if(issue==='duplicate')c.emergency!.items.push({...c.emergency!.items[0],id:'dup'});else if(issue==='missing-account')c.emergency!.items[0].accountId='missing';else c.emergency!.items[1].currency='ZZZ';
  const s=buildPrivateFinanceSnapshot(c,NOW);expect(s.combined).toBeNull();expect(renderCombinedAssets(s,'en')).not.toContain('90,000.00');expect(s.investments).toBe(60000);
 });
 it('does not invent zero reserve when it is not recorded',()=>{
  const c=privateFixture();c.emergency=undefined;const s=buildPrivateFinanceSnapshot(c,NOW);expect(s.combined).toBeNull();expect(s.reserve).toBeNull();expect(renderCombinedAssets(s,'en')).toMatch(/not recorded|unavailable/i);
 });
 it('P&L excludes emergency and pending values, is only calculated when all relevant account P&L is verified',()=>{
  const c=privateFixture();expect(renderInvestmentProfit(buildPrivateFinanceSnapshot(c,NOW),'en')).toMatch(/unverified|not verified/i);
  c.valuation!.accounts[0].contributionReconciliation!.pendingBase=0;
  const s=buildPrivateFinanceSnapshot(c,NOW);expect(s.pnl).toBe(400);expect(renderInvestmentProfit(s,'en')).toContain('400.00');
 });
});
