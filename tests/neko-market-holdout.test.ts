// Freeze a second test set after the redesign; unlike unit tests, these score
// conversational outcomes with fresh wording and data, not matching regex text.
import { describe,it,expect } from 'vitest';
import { routeCoachMarket } from '../src/ai/coachMarketRouter';
import { resolveMarketPlan, resolveMarketReferenceLookup, createMarketTools, composeMarketAnswer } from '../src/ai/marketIntelligence';
const history=[{role:'user',text:'For BTC/MYR, assess the entry timing using price action'},{role:'coach',text:'Temporary provider failure'}];
const entry=['Can you suggest two buy prices below spot?','How about a sensible entry for this coin?','How low would you put the limit?','Nak beli time harga turun, letak berapa?','Tentukan harga entry dari chart','Should I avoid buying near the peak?','Would a limit below the market work?'];
const historyQuestions=['What does the weekly price movement look like?','What happened to it in the last 7 days?','Show its latest highs and lows','How much has it fallen from the 30d peak?','Berapa range harga 7 hari?'];
describe('second conversational holdout, no model or external data required',()=>{
 it.each(entry)('entry: %s',q=>expect(resolveMarketPlan(q,history,'MYR')).toMatchObject({assets:[{symbol:'BTC',currency:'MYR'}],timing:true}));
 it.each(historyQuestions)('history: %s',q=>expect(resolveMarketPlan(q,history,'MYR')).toMatchObject({assets:[{symbol:'BTC'}],history:true}));
 it('explicit separate assets keep the exact selected ticker',()=>expect(resolveMarketPlan('Switch to SOL; what is its market price?',history,'MYR')).toMatchObject({assets:[{symbol:'SOL'}]}));
 it('does not blend MYR and USD entry evidence for same ticker',()=>expect(routeCoachMarket('Buy limit for BTCUSD and BTCMYR',[],'MYR',null).kind).toBe('clarify'));
 it('does not treat investment deposit as a market quote without market intent',()=>expect(resolveMarketPlan('What is my monthly portfolio deposit?',history,'MYR')).toBeNull());
 it.each(['Write a poem about it','What is the history of this country?','Give me a recipe','Can you help with coding?','Price of an airline ticket?','I want to speak to customer support'])('does not execute unrelated semantic request: %s',q=>{
  const response=resolveMarketReferenceLookup({name:'resolve_market_reference',args:{reference:'active',operation:'entry'}},q,history,'MYR');
  expect(response?.kind).not.toBe('market');
 });
 it('routes ambiguous phrasing for semantic planning with only current typed message',()=>{
  const q='What would you do in this situation?';
  const routed=routeCoachMarket(q,history,'MYR',null);
  expect(routed).toMatchObject({kind:'cloud',hasActiveMarket:true});
  // Mock the new structured semantic result. Real provider performance is
  // measured separately in staging, not credited by this deterministic eval.
  expect(resolveMarketReferenceLookup({name:'resolve_market_reference',args:{reference:'active',operation:'entry'}},q,history,'MYR')).toMatchObject({kind:'market',plan:{assets:[{symbol:'BTC'}],timing:true}});
 });
 it('evaluates a full market episode with real route and mocked public quote tool',async()=>{
  const q='Could you show the price action and where I might set a buy limit?';
  const r=routeCoachMarket(q,history,'MYR','Generic definitions');
  expect(r.kind).toBe('market');if(r.kind!=='market')throw Error('wrong route');
  const now=Date.UTC(2026,11,29,6),d=86400000,urls:string[]=[];
  const tools=createMarketTools(async(url)=>{urls.push(url);return Response.json(url.includes('simple/price')?{bitcoin:{myr:210000,last_updated_at:now/1000}}:{prices:[[now-30*d,181000],[now-7*d,190000],[now-3*d,200000],[now-d,216000],[now,210000]]})},()=>now);
  const answer=composeMarketAnswer(null,r.plan,await tools.run(r.plan));
  expect(answer).toContain('210,000');
  expect(answer).toContain('190,000');
  expect(answer).toContain('CoinGecko');
  expect(answer).toMatch(/not a forecast/i);
  expect(urls).toHaveLength(2);
  expect(urls.every(url=>url.startsWith('https://api.coingecko.com/')&&!url.includes('Temporary')&&!url.includes('where'))).toBe(true);
 });
});

it('uses same-pair fresh alternative quote during primary-feed outage, but never a stale or wrong currency value',async()=>{
 const plan=resolveMarketPlan('What buy limit should I set?',history,'MYR')!;
 const now=Date.UTC(2026,11,29,6);
 const run=async(currency:string,minutes:number)=>{
  const tools=createMarketTools(async(url)=>url.includes('coingecko')?new Response('',{status:429}):Response.json({chart:{result:[{meta:{symbol:'BTC-MYR',currency,regularMarketPrice:200000,regularMarketTime:now/1000-minutes*60}}]}}),()=>now);
  return composeMarketAnswer(null,plan,await tools.run(plan));
 };
 const recent=await run('MYR',1);
 expect(recent).toContain('196,000');
 expect(recent).toContain('Yahoo Finance');
 expect(await run('USD',1)).not.toContain('196,000');
 expect(await run('MYR',6)).not.toContain('196,000');
});
