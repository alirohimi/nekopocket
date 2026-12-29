import { describe,it,expect } from 'vitest';
import { answerInvestorCouncil } from '../src/ai/investorCouncil';
import { splitCoachReading, coachReading } from '../src/ai/coachKnowledge';
describe('Investor Council',()=>{
  it('compares value and crypto theses rather than impersonating or promising gains',()=>{
    const answer=answerInvestorCouncil('Compare Buffett, Munger, Saylor and CZ on Bitcoin')!;
    const result=splitCoachReading(answer);
    expect(result.text).toMatch(/Buffett/);expect(result.text).toMatch(/Saylor/);expect(result.text).toMatch(/CZ/);
    expect(result.text).toMatch(/risk|volatile/i);expect(result.text).toMatch(/perspective|thesis/i);
    expect(result.sources.map(s=>s.id)).toEqual(expect.arrayContaining(['buffett','saylor','cz','sec-crypto']));
    expect(result.sources.every(s=>s.url.startsWith('https://'))).toBe(true);
  });
  it('uses macro and capital preservation lenses for this comparison',()=>{
    const out=splitCoachReading(answerInvestorCouncil('Compare Dalio and Howard Marks on inflation and recession')!);
    expect(out.text).toMatch(/inflation|growth/);expect(out.text).toMatch(/risk/i);
    expect(out.sources.map(s=>s.id)).toEqual(expect.arrayContaining(['dalio','marks']));
  });
  it('does not force a council on unrelated factual or personal trading questions',()=>{
    expect(answerInvestorCouncil('What is my Maybank balance?')).toBeNull();
    expect(answerInvestorCouncil('Should I buy BTC with my emergency savings?')).toBeNull();
    expect(coachReading('What does Brian Armstrong think about blockchain?').map(s=>s.id)).toContain('armstrong');
  });
  it('supports bilingual specific investor questions',()=>{
    const r=splitCoachReading(answerInvestorCouncil('Apa prinsip CZ dan Saylor menurut investor council?')!);
    expect(r.text).toMatch(/risiko|cadangan/i);
    expect(r.sources.map(s=>s.id)).toEqual(expect.arrayContaining(['cz','saylor','sec-crypto']));
  });
});

it('grounds named-investor comparisons in actual eligible holdings when a user asks about their own portfolio',()=>{
 const accounts=[{id:'a',platformName:'Synthetic account',accountType:'broker'}];
 const holdings=[{id:'h1',accountId:'a',symbol:'STOCK',assetClass:'etf'},{id:'h2',accountId:'a',symbol:'BTC',assetClass:'crypto'}];
 const ctx={prefs:{baseCurrency:'MYR',coachStrategy:'custom',targetAllocation:{equity:80,crypto:20}},accounts,holdings,expenses:[],quotes:{},categories:[],portfolio:{baseCurrency:'MYR',staleQuoteCount:0,byAccount:[{account:accounts[0],valueBase:10000,lines:[{holding:holdings[0],ok:true,valueBase:7500},{holding:holdings[1],ok:true,valueBase:2500}]}]}} as unknown as import('../src/ai/coach').CoachContext;
 const answer=answerInvestorCouncil('Compare Buffett and Saylor for my portfolio',ctx)!;
 expect(answer).toContain('10,000.00');expect(answer).toContain('25.0%');expect(answer).toContain('20.0%');
 expect(answer).toMatch(/above your target|overweight/i);
});
