import { describe, expect, it } from 'vitest';
import { resolveMarketPlan, resolveMarketDecision } from '../src/ai/marketIntelligence';
type Turn={role:'user'|'coach';text:string};
const u=(text:string):Turn=>({role:'user',text});
const a=(text:string):Turn=>({role:'coach',text});
const seed=[u('Invest RM3000 in my portfolio and should I buy BTC now or set a limit order?'),a('Allocation with sourced market data.'),u('What is the market price to set price limit?'),a('Provider unavailable')];
const cases=[
 ['Give me price action to set buy limit','entry'],
 ['What price should I set?','entry'],
 ['Where should I put my limit order?','entry'],
 ['How far below current price?','entry'],
 ['What is the support and resistance?','history'],
 ['Show me the 7 day range','history'],
 ['What about the last 30 days?','history'],
 ['What is the market price to set price limit?','entry'],
 ['I know but I need the exact price to set','entry'],
 ['What price would make sense today?','entry'],
 ['What is the best entry zone?','entry'],
 ['In MYR please','entry'],
] as const;
describe('baseline multi-turn market intent eval',()=>{
 it.each(cases)('%s (%s)',(q,k)=>{
  const p=resolveMarketPlan(q,seed,'MYR');
  expect(p?.assets[0]).toMatchObject({symbol:'BTC',currency:'MYR'});
  if(k==='entry')expect(p?.timing).toBe(true);
  if(k==='history')expect(p?.history).toBe(true);
 });
});
describe('holdout market conversation eval: phrasing, language, domain boundaries',()=>{
 const buyQueries=[
 'Can you show me an entry level based on the chart?', 'At which price would you place a buy limit?',
 'Should I wait for a pullback?', 'Where are the potential buy zones?', 'How low should I set my buy order?',
 'Berapa harga yang cocok buat pasang buy limit?', 'Kasih level masuk berdasarkan grafik', 'Kapan cocok masuk?','Nak letak buy limit berapa?',
 'Give me two limit prices instead', 'Could I enter near the recent low?', 'What would be a reasonable entry?', 'Is buying on a dip safer?', 'How much lower than spot would the limit be?'
 ];
 it.each(buyQueries)('entry: %s',(q)=>{
  expect(resolveMarketPlan(q,seed,'MYR')).toMatchObject({assets:[{symbol:'BTC',currency:'MYR'}],timing:true});
 });
 const historyQueries=['What are the latest highs and lows?','How has it moved this week?', 'Show me the last month chart','Berapa perubahan harga minggu ini?', 'Trend sekarang macam mana?', 'Show the recent volatility','How far from its peak is it?','Chart for the past 7 days please'];
 it.each(historyQueries)('history: %s',(q)=>{
  expect(resolveMarketPlan(q,seed,'MYR')).toMatchObject({assets:[{symbol:'BTC'}],history:true});
 });
 const blocks=['What did I spend on food?','How much does a laptop cost?','What is my salary?','Can you tell me how to cook pasta?', 'What is the price of my rent?', 'How much is the internet bill?', 'Buy me some shoes', 'Where can I buy a new phone today?', 'Tell me the weather today'];
 it.each(blocks)('unrelated or private: %s',(q)=>expect(resolveMarketPlan(q,seed,'MYR')).toBeNull());
 it('rewrites explicit currency without losing operation',()=>{
  expect(resolveMarketPlan('Can you show that in USD?',seed,'MYR')).toMatchObject({assets:[{symbol:'BTC',currency:'USD'}],timing:true});
 });
 it('switches explicitly to another asset without inheriting BTC',()=>{
  expect(resolveMarketPlan('And ETH?',seed,'MYR')).toMatchObject({assets:[{symbol:'ETH'}]});
 });
 it('clears stale subject at a real topic change',()=>{
  expect(resolveMarketPlan('Show entry levels',[...seed,u('How much did I spend on groceries?'),a('RM200')],'MYR')).toBeNull();
 });
 it('ask a single clarification instead of guessing across multiple assets',()=>{
  expect(resolveMarketDecision('What exact entry price should I set?',[u('Compare BTC and ETH market prices'),a('Both quotes')],'MYR')).toMatchObject({kind:'clarify'});
 });
 it('accepts the user answer to the clarification as the subject',()=>{
  const turns=[u('Give me buy limit levels'),a('Which asset are you referring to?')];
  expect(resolveMarketPlan('BTC',turns,'MYR')).toMatchObject({assets:[{symbol:'BTC'}],timing:true});
 });
 it('does not trust invented symbols in assistant answers or reuse other-thread state',()=>{
  expect(resolveMarketDecision('What is a good buy limit?',[a('BTC price')],'MYR')).toMatchObject({kind:'clarify'});
  expect(resolveMarketDecision('What price should I set?',[],'MYR')).toMatchObject({kind:'clarify'});
 });
 it('replays valid user context across a provider failure and another follow-up',()=>{
  const turns=[...seed,u('Give me the price action'),a('Provider unavailable'),u('How far below current price?'),a('Unavailable')];
  expect(resolveMarketPlan('Where is a good entry level?',turns,'MYR')).toMatchObject({assets:[{symbol:'BTC'}],timing:true});
 });
});

import { createMarketTools, composeMarketAnswer } from '../src/ai/marketIntelligence';
describe('price action grounds entry examples in observed evidence',()=>{
 const now=Date.UTC(2026,11,29,6);
 const day=86400000;
 const plan=resolveMarketPlan('Give me price action to set buy limit',seed,'MYR')!;
 const response=(x:unknown)=>Response.json(x);
 it('reports recent sampled range and an actual historical price level, not fictional support',async()=>{
  const tools=createMarketTools(async(url)=>url.includes('simple/price')
    ?response({bitcoin:{myr:200000,last_updated_at:now/1000-60}})
    :response({prices:[[now-30*day,179000],[now-7*day,189000],[now-5*day,185000],[now-2*day,210000],[now-60000,200000]]}),()=>now);
  const evidence=await tools.run(plan);
  const answer=composeMarketAnswer(null,plan,evidence);
  expect(answer).toContain('185,000');
  expect(answer).toContain('210,000');
  expect(answer).toMatch(/observed.*(?:7.day|7d)/i);
  expect(answer).toContain('CoinGecko');
  expect(answer).toMatch(/not a forecast/i);
 });
 it('does not offer made-up prices if quote freshness cannot be verified',async()=>{
  const tools=createMarketTools(async(url)=>url.includes('simple/price')
   ?response({bitcoin:{myr:200000,last_updated_at:now/1000-3600}})
   :response({prices:[[now-7*day,185000],[now-day,210000]]}),()=>now);
  const answer=composeMarketAnswer(null,plan,await tools.run(plan));
  expect(answer).toMatch(/without a verified recent quote/i);
  expect(answer).not.toContain('196,000');
  expect(answer).not.toContain('190,000');
 });
});

import { resolveMarketReferenceLookup } from '../src/ai/marketIntelligence';
import { routeCoachMarket } from '../src/ai/coachMarketRouter';
describe('orchestrator integration and safety',()=>{
 const descriptor={name:'resolve_market_reference',args:{reference:'active',operation:'entry'}};
 it('uses the data route before generic local explanations',()=>{
  const route=routeCoachMarket('Give me price action to set buy limit',seed,'MYR','Generic limit definitions');
  expect(route.kind).toBe('market');
 });
 it('uses the clarification route before even a local generic answer',()=>{
  expect(routeCoachMarket('Where should I put my limit order?',[],'MYR','Generic limit definitions').kind).toBe('clarify');
 });
 it('binds semantic reference only to active validated subject; no raw model-chosen asset',()=>{
  expect(resolveMarketReferenceLookup(descriptor,'Where would you put it?',seed,'MYR')).toMatchObject({kind:'market',plan:{assets:[{symbol:'BTC'}],timing:true}});
  expect(resolveMarketReferenceLookup({...descriptor,args:{...descriptor.args,symbol:'ETH'}},'Where would you put it?',seed,'MYR')).toBeNull();
  expect(resolveMarketReferenceLookup(descriptor,'Tell me the weather today',seed,'MYR')).toMatchObject({kind:'none'});
  expect(resolveMarketReferenceLookup(descriptor,'Where would you put it?',[],'MYR')).toMatchObject({kind:'clarify'});
 });
 it('retains subject when semantic follow-up and a tool error precede further question',()=>{
  const turns=[...seed,u('Where would you put it?'),{...a('Market tool result'),marketIntent:descriptor.args as {reference:'active';operation:'entry'}},u('What price should I set?'),a('Provider error')];
  expect(resolveMarketPlan('Give me price action',turns,'MYR')).toMatchObject({assets:[{symbol:'BTC'}],history:true});
 });
 it('uses exact explicit other ticker rather than stale BTC',()=>{
  expect(resolveMarketPlan('AMD stock price today',seed,'MYR')).toMatchObject({assets:[{symbol:'AMD'}]});
  expect(resolveMarketPlan('Compare BTC and AMD stock prices',seed,'MYR')?.assets.map(x=>x.symbol)).toEqual(['BTC','AMD']);
 });
 it('routes personal cost basis and unrelated history away from market tools',()=>{
  for(const q of ['What was my purchase price of BTC?', 'How much did I spend on BTC?', 'What is my BTC cost basis?', 'Tell me the history of the Roman Empire', 'What is the price of a bicycle?', 'I need customer support']) {
    expect(resolveMarketPlan(q,seed,'MYR')).toBeNull();
  }
 });
});

it('keeps the local allocation anchor when the next turn asks about price action',()=>{
 const route=routeCoachMarket('Give me price action to set buy limit',seed,'MYR',null);
 expect(route.kind).toBe('market');
 if(route.kind==='market')expect(route.state.anchorQuestion).toBe(seed[0].text);
});
it('handles mixed portfolio assets and a specific BTC entry subquestion',()=>{
 const q='Allocate RM3000 between CSPX and BTC; how should I buy BTC on a dip?';
 const route=routeCoachMarket(q,[],'MYR',null);
 expect(route.kind).toBe('market');
 if(route.kind==='market'){
  expect(route.plan.assets.map(a=>a.symbol)).toContain('BTC');
  expect(route.plan.entrySymbol).toBe('BTC');
 }
});
