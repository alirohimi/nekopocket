import { describe,it,expect } from 'vitest';
import { answerFinanceInsight } from '../src/ai/financeInsights';
import type { CoachContext } from '../src/ai/coach';
const now=Date.UTC(2026,11,29);
const ctx=():CoachContext=>{
 const accounts=[{id:'a',platformName:'Synthetic portfolio',accountType:'broker'}];
 const holdings=[{id:'h1',accountId:'a',symbol:'STOCK',assetClass:'etf'},{id:'h2',accountId:'a',symbol:'BTC',assetClass:'crypto'}];
 return {prefs:{baseCurrency:'MYR'},accounts,holdings,expenses:[
 {category:'Income',baseAmount:6000,baseCurrency:'MYR',timestamp:now-1000},
 {category:'Food',baseAmount:1500,baseCurrency:'MYR',timestamp:now-1000},
 {category:'Rent',baseAmount:1000,baseCurrency:'MYR',timestamp:now-1000},
 {category:'Transfer',baseAmount:4000,baseCurrency:'MYR',timestamp:now-1000},
 ],categories:[],quotes:{},portfolio:{baseCurrency:'MYR',totalValueBase:10000,staleQuoteCount:0,byAccount:[{account:accounts[0],valueBase:10000,lines:[{holding:holdings[0],ok:true,valueBase:8000},{holding:holdings[1],ok:true,valueBase:2000}]}]}} as unknown as CoachContext;
};
describe('verified local financial analysis',()=>{
 it('computes a user-specified BTC loss, not a price prediction',()=>{
  const answer=answerFinanceInsight('What if BTC drops 50%?',ctx(),now)!;
  expect(answer).toContain('1,000.00');expect(answer).toContain('9,000.00');expect(answer).toContain('10.0%');expect(answer).toMatch(/scenario|simulation/i);
 });
 it('clarifies ambiguous downside and incomplete current valuation',()=>{
  expect(answerFinanceInsight('What if BTC crashes?',ctx(),now)).toMatch(/percentage|%/i);
  const c=ctx();c.portfolio!.byAccount[0].lines[1].ok=false;
  expect(answerFinanceInsight('What if BTC drops 50%?',c,now)).toMatch(/valuation/i);
 });
 it('statements use logged income and actual spend without counting transfer',()=>{
  const a=answerFinanceInsight('Analyze my cashflow and saving rate',ctx(),now)!;
  expect(a).toContain('3,500.00');expect(a).toContain('2,500.00');expect(a).toMatch(/58\.3%/);expect(a).toMatch(/recorded|logged/);
 });
 it('FIRE planning uses recorded spending with explicit withdrawal-rate scenario',()=>{
  const a=answerFinanceInsight('What is my FIRE number?',ctx(),now)!;
  expect(a).toContain('750,000.00');expect(a).toContain('4%');expect(a).toMatch(/not (?:a )?guarantee|assumption/i);
 });
 it('does not claim missing data, answer off-topic or general knowledge as personal',()=>{
  const c=ctx();c.expenses=[];
  expect(answerFinanceInsight('Analyze my cashflow',c,now)).toMatch(/recorded|log/i);
  expect(answerFinanceInsight('What is Bitcoin?',ctx(),now)).toBeNull();
  expect(answerFinanceInsight('What is the 4% rule?',ctx(),now)).toBeNull();
 });
});
