import {describe,it,expect} from 'vitest';
import {resolveMarketProfile} from '../src/insights/marketProfiles';
import {computeMarketIndicators, type EvidenceSeries} from '../src/insights/marketIndicators';
const DAY=86400000, now=Date.UTC(2027,0,1,12);
const btc=resolveMarketProfile('BTCMYR','crypto');
function series(n:number):EvidenceSeries {
 return {key:'bitcoin',currency:'USD',source:'test',url:'https://example.test/',cadence:'daily-utc',fetchedAt:now,points:Array.from({length:n},(_,i)=>({at:Date.UTC(2027,0,1)-(n-i)*DAY,close:100+i}))};
}
describe('market profile registry',()=>{
 it('maps equivalent funds and pairs to reviewed underlying exposures',()=>{
  expect(resolveMarketProfile('CSPX LN','etf').key).toBe('sp500');
  expect(resolveMarketProfile('VOO','etf').key).toBe('sp500');
  expect(resolveMarketProfile('GLDM','etf').key).toBe('gold');
  expect(btc.key).toBe('bitcoin');
 });
 it('does not turn an unfamiliar ETF, gold miner, stablecoin or mismarked bond into equity/BTC/gold',()=>{
  expect(resolveMarketProfile('UNKNOWN','etf').kind).toBe('unknown');
  expect(resolveMarketProfile('GDX','etf').kind).toBe('unknown');
  expect(resolveMarketProfile('USDT','crypto').kind).toBe('unknown');
  expect(resolveMarketProfile('BND','equity-us').kind).toBe('unknown');
 });
});
describe('market indicator coverage',()=>{
 it('computes crypto exact observation windows, source, and annualized volatility',()=>{
  const x=computeMarketIndicators(series(365),btc,now);
  expect(x.state).toBe('fresh');expect(x.drawdownPct).toBe(0);
  expect(x.trend200Pct).toBeCloseTo((464/(464-99.5)-1)*100,8);
  expect(x.vol30Pct).toBeGreaterThan(0);expect(x.asOf).toBe(Date.UTC(2026,11,31));
 });
 it('never extrapolates an incomplete history',()=>{
  const x=computeMarketIndicators(series(30),btc,now);
  expect(x.drawdownPct).toBeNull();expect(x.trend200Pct).toBeNull();expect(x.vol30Pct).toBeNull();
 });
 it('rejects duplicates, gaps, future timestamps, stale and wrong identity',()=>{
  for(const mutate of [
    (s:EvidenceSeries)=>s.points[200].at=s.points[199].at,
    (s:EvidenceSeries)=>s.points.splice(250,1),
    (s:EvidenceSeries)=>s.points[364].at=now+DAY,
    (s:EvidenceSeries)=>s.points.forEach(p=>p.at-=4*DAY),
    (s:EvidenceSeries)=>s.key='gold',
    (s:EvidenceSeries)=>s.points[300].close=NaN
  ]){
   const s=series(365);mutate(s);const x=computeMarketIndicators(s,btc,now);
   expect(x.state).not.toBe('fresh');expect(x.trend200Pct).toBeNull();
  }
 });
});

import {buildMarketInsights,renderMarketInsights,isMarketInsightsQuestion} from '../src/insights/marketInsights';
import type {CoachContext} from '../src/ai/coach';
function fixture():CoachContext{
 const specs=[['a','CSPX','etf',8000],['b','GLDM','etf',500],['c','BTCMYR','crypto',1500],['r','CASH','cash',25000]] as const;
 const accounts=specs.map(([id])=>({id,platformName:id,accountType:id==='r'?'cash':'broker'}));
 const holdings=specs.map(([id,symbol,assetClass,units])=>({id,accountId:id,symbol,assetClass,units,holdingCurrency:'MYR'}));
 return {accounts,holdings,expenses:[],categories:[],quotes:{},prefs:{baseCurrency:'MYR',coachStrategy:'custom',targetAllocation:{equity:80,crypto:15,gold:5}},portfolio:{baseCurrency:'MYR',staleQuoteCount:0,byAccount:accounts.map((a,i)=>({account:a,lines:[{holding:holdings[i],ok:true,valueBase:specs[i][3]}],valueBase:specs[i][3]}))}} as unknown as CoachContext;
}
describe('private market insights snapshot',()=>{
 it('weights actual underlying exposure; reserves excluded; user target not applied to market valuation',()=>{
  const c=fixture(), m=buildMarketInsights(c,now,{});
  expect(m.totalBase).toBe(10000);expect(m.scenarioPct).toBeCloseTo(-33.5);expect(m.cards.find(x=>x.profile.key==='bitcoin')?.weightPct).toBe(15);
  expect(m.targets.find(x=>x.key==='equity')).toMatchObject({actualPct:80,targetPct:80});
  expect(m.cards.some(x=>x.profile.kind==='cash')).toBe(false);
 });
 it('tracks distinct user mix, no assumed target or cap, no fake full scenario for unidentified holdings',()=>{
  const c=fixture();c.prefs.coachStrategy=undefined;c.prefs.targetAllocation=undefined;c.holdings[0].symbol='GDX';
  const m=buildMarketInsights(c,now,{});
  expect(m.targets).toEqual([]);expect(m.scenarioPct).toBeNull();expect(m.cards[0].profile.kind).toBe('unknown');
 });
 it('counts logged contributions once and honors a configured risk cap even with missing evidence',()=>{
  const c=fixture();c.prefs.marketRiskCaps={bitcoin:10};
  c.contributions=[{id:'x',accountId:'a',amount:2000,amountBase:2000,currency:'MYR',fxRate:1,date:now-60000},{id:'y',accountId:'c',amount:2000,amountBase:2000,currency:'MYR',fxRate:1,date:now-60000}];
  c.contributions.push(c.contributions[1]);
  const m=buildMarketInsights(c,now,{});
  expect(m.monthLoggedBase).toBe(4000);expect(m.warnings.some(x=>x.kind==='cap')).toBe(true);
  expect(renderMarketInsights(m,'en')).toContain('4,000.00');
 });
 it('blocks exact portfolio weight and stress result when contribution review is outstanding',()=>{
  const c=fixture();c.valuation={totalValueBase:35000,accounts:[{account:c.accounts[0],valueBase:8000,contributionReconciliation:{pendingBase:0,reviewBase:2000,statuses:{x:'needs-review'}},provenance:{source:'manual',stale:false}}]} as unknown as CoachContext['valuation'];
  const m=buildMarketInsights(c,now,{});
  expect(m.totalBase).toBeNull();expect(m.scenarioPct).toBeNull();expect(m.reviewBase).toBe(2000);
  expect(m.cards.every(x=>x.weightPct===null)).toBe(true);
 });
 it('routing is specific; short follow-ups inherit only active market-insights topic',()=>{
  expect(isMarketInsightsQuestion('Check market insights for my portfolio',[])).toBe(true);
  expect(isMarketInsightsQuestion('So what should I do?',[{role:'user',text:'Check market insights for my portfolio'},{role:'coach',text:'portfolio summary'}])).toBe(true);
  expect(isMarketInsightsQuestion('What is BTC price now?',[])).toBe(false);
  expect(isMarketInsightsQuestion('So what should I do?',[{role:'user',text:'Check market insights for my portfolio'},{role:'user',text:'What did I spend?'}])).toBe(false);
 });
});
