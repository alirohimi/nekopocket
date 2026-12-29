import { describe, expect, it, vi } from 'vitest';
import { resolveMarketPlan, marketPlanFromLookup, createMarketTools, renderMarketEvidence, composeMarketAnswer } from '../src/ai/marketIntelligence';
const now=Date.UTC(2026,11,29,6,0,0);
const day=86400000;
const mockJson=(value:unknown)=>new Response(JSON.stringify(value),{status:200});
describe('market intelligence',()=>{
 it('resolves a compound deposit and BTC entry request without exposing other words',()=>{
  const p=resolveMarketPlan('I want to invest RM4200 in my portfolio, how to distribute and should I buy BTC now or use a limit order?',[],'MYR')!;
  expect(p.assets).toEqual([{kind:'crypto',symbol:'BTC',id:'bitcoin',currency:'MYR'}]);
  expect(p.timing).toBe(true);expect(p.history).toBe(true);
 });
 it('resolves distinct assets and exact ETF ticker without mapping to an index',()=>{
  const p=resolveMarketPlan('Compare BTC, CSPX, GLD and AAPL prices today',[],'MYR')!;
  expect(p.assets.map(a=>a.symbol)).toEqual(['BTC','CSPX.L','GLD','AAPL']);
 });
 it('recognizes FX and follow-up, never invents an asset after topic change',()=>{
  expect(resolveMarketPlan('USD to MYR exchange rate today',[],'MYR')?.assets[0]).toMatchObject({kind:'fx',symbol:'USD/MYR'});
  expect(resolveMarketPlan('What about the last 30 days?', [{role:'user',text:'BTC price today'}], 'MYR')?.assets[0].symbol).toBe('BTC');
  expect(resolveMarketPlan('What about the last 30 days?', [{role:'user',text:'BTC price today'},{role:'user',text:'What did I spend on food?'}], 'MYR')).toBeNull();
  expect(resolveMarketPlan('What is bitcoin?',[],'MYR')).toBeNull();
  expect(resolveMarketPlan('What is my salary today?',[],'MYR')).toBeNull();
 });
 it('takes the provider timestamp and computes supported returns and drawdown', async()=>{
  const p=resolveMarketPlan('BTC current price and 30 day performance',[],'MYR')!;
  const f=vi.fn(async(url:string)=>url.includes('simple/price')?mockJson({bitcoin:{myr:300000,myr_24h_change:2,last_updated_at:now/1000-60}}):mockJson({prices:[[now-30*day,250000],[now-7*day,280000],[now-day,310000],[now-60000,300000]]}));
  const result=await createMarketTools(f,()=>now).run(p);
  expect(result[0].quote).toMatchObject({price:300000,asOf:now-60000,status:'recent',source:'CoinGecko'});
  expect(result[0].history?.change7d).toBeCloseTo(7.142857);
  expect(result[0].history?.change30d).toBeCloseTo(20);
  const out=renderMarketEvidence(p,result);
  expect(out).toContain('300,000');expect(out).toContain('CoinGecko');expect(out).toContain('7.14%');
  expect(f.mock.calls.length).toBe(2);
  expect(f.mock.calls.every(([u])=>!u.includes('4200'))).toBe(true);
 });
 it('rejects stale/missing timestamps and currency mismatch',async()=>{
  const p=resolveMarketPlan('BTC price now',[],'MYR')!;
  const old=await createMarketTools(async()=>mockJson({bitcoin:{myr:3,last_updated_at:now/1000-3600}}),()=>now).run(p);
  expect(old[0].quote?.status).toBe('stale');
  const bad=await createMarketTools(async()=>mockJson({bitcoin:{usd:3}}),()=>now).run(p);
  expect(bad[0].quote).toBeUndefined();
 });
 it('renders market data with a local portfolio answer without deleting caveats',async()=>{
  const p=resolveMarketPlan('Should I buy BTC now or use limit?',[],'MYR')!;
  const results=await createMarketTools(async(u)=>u.includes('simple/price')?mockJson({bitcoin:{myr:300000,last_updated_at:now/1000}}):mockJson({prices:[]}),()=>now).run(p);
  const out=composeMarketAnswer('Portfolio calculation: MYR 1,800.00',p,results);
  expect(out).toContain('MYR 1,800.00');expect(out).toContain('300,000');expect(out).toMatch(/limit order/i);
  expect(out).toMatch(/not guarantee|no guarantee|not guaranteed/i);
 });
 it('fails honestly if feeds are down and never invents a synthetic quote', async()=>{
  const p=resolveMarketPlan('Bitcoin current price',[],'MYR')!;
  const values=await createMarketTools(async()=>new Response('',{status:429}),()=>now).run(p);
  expect(values[0].quote).toBeUndefined();expect(renderMarketEvidence(p,values)).toMatch(/unavailable/i);
 });
});

it('uses the exact plan budget for BTC units, never treats all crypto as BTC',async()=>{
 const p=resolveMarketPlan('Should I use a BTC limit order today?',[],'MYR')!;
 const results=await createMarketTools(async(url)=>url.includes('simple/price')?mockJson({bitcoin:{myr:200000,last_updated_at:now/1000}}):mockJson({prices:[]}),()=>now).run(p);
 const out=composeMarketAnswer('Prior allocation',p,results,{currency:'MYR',bitcoin:1000,crypto:5000});
 expect(out).toContain('0.005 BTC');expect(out).not.toContain('0.025 BTC');
 expect(composeMarketAnswer('Prior allocation',p,results,{currency:'USD',bitcoin:1000,crypto:5000})).not.toContain('0.005 BTC');
});
it('handles a last-trade quote with history and preserves actual ETF ticker', async()=>{
 const p=resolveMarketPlan('CSPX price and 30 day performance',[],'USD')!;
 const dates=[now-30*day,now-7*day,now-day].map(t=>t/1000);
 const f=vi.fn(async(url:string)=>mockJson({chart:{result:[{meta:{symbol:'CSPX.L',currency:'USD',regularMarketPrice:120,regularMarketTime:(now-day)/1000},timestamp:dates,indicators:{quote:[{close:[100,112,120]}]}}]}}));
 const result=await createMarketTools(f,()=>now).run(p);
 expect(f.mock.calls[0][0]).toContain('range=1mo');
 expect(result[0].quote).toMatchObject({status:'last-trade',currency:'USD',price:120});
 expect(result[0].history?.change30d).toBeCloseTo(20);
 expect(renderMarketEvidence(p,result)).toContain('last reported trade');
});

it('executes only a validated model-selected ticker from the typed question',()=>{
 const lookup={name:'read_public_market',args:{symbol:'CRWD',currency:'USD',detail:'history'}};
 expect(marketPlanFromLookup(lookup,'How has CRWD performed?','MYR')?.assets).toEqual([{kind:'listed',symbol:'CRWD'}]);
 expect(marketPlanFromLookup(lookup,'How is my portfolio?','MYR')).toBeNull();
});

describe('contextual price-limit regression',()=>{
 const first={role:'user',text:'I am planning to invest RM3000 in my monthly portfolio. How much to distribute, and should I buy BTC now or set a buy limit?'};
 const follow={role:'user',text:'Whats the market price to set price limit?'};
 const exact='I know but, i need exact price price to set';
 it('keeps BTC and timing on the first elliptical price-limit question',()=>{
  expect(resolveMarketPlan(follow.text,[first],'MYR')).toMatchObject({assets:[{kind:'crypto',symbol:'BTC',currency:'MYR'}],timing:true,history:true});
 });
 it('resolves a repeated clarification through previous follow-ups and provider errors',()=>{
  const turns=[first,{role:'coach',text:'Market data: BTC price'},follow,{role:'coach',text:'Provider unavailable'},follow,{role:'coach',text:'What ticker?'},{role:'user',text:exact},{role:'coach',text:'I can only help with finance questions.'}];
  const plan=resolveMarketPlan(exact,turns,'MYR');
  expect(plan).toMatchObject({assets:[{kind:'crypto',symbol:'BTC',currency:'MYR'}],timing:true,history:true});
 });
 it('preserves explicit quote currency, but stops at a genuine new topic',()=>{
  expect(resolveMarketPlan(follow.text,[{role:'user',text:'BTC price in USD'}],'MYR')?.assets[0]).toMatchObject({currency:'USD'});
  expect(resolveMarketPlan(exact,[first,{role:'user',text:'How much did I spend on groceries?'},follow],'MYR')).toBeNull();
  expect(resolveMarketPlan('I need the exact price of a laptop',[first],'MYR')).toBeNull();
  expect(resolveMarketPlan(exact,[{role:'coach',text:'BTC price'}],'MYR')).toBeNull();
 });
 it('actually renders new numeric entry examples without inventing a quote',async()=>{
  const p=resolveMarketPlan(exact,[first,follow],'MYR')!;
  const results=await createMarketTools(async(url)=>url.includes('simple/price')?mockJson({bitcoin:{myr:200000,last_updated_at:now/1000}}):mockJson({prices:[]}),()=>now).run(p);
  const answer=composeMarketAnswer(null,p,results);
  expect(answer).toContain('196,000');
  expect(answer).toContain('190,000');
  expect(answer).toContain('CoinGecko');
  expect(answer).toContain('not a forecast');
 });
});
