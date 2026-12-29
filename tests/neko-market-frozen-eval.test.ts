// Frozen final release gate, evaluated without changing the implementation
// to fit these individual sentences. "semantic" cases use an injected typed
// outcome and do not claim real-model quality.
import {describe,it,expect} from 'vitest';
import {routeCoachMarket} from '../src/ai/coachMarketRouter';
import {resolveMarketReferenceLookup} from '../src/ai/marketIntelligence';
const h=[{role:'user',text:'What is the current BTC price in MYR and how should I choose a buy limit?'},{role:'coach',text:'Market data'},{role:'user',text:'What is the price action?'},{role:'coach',text:'Failed to fetch provider response'}];
const cases=[
 ['How much below the spot price would the order be?','entry'],
 ['Give me a possible buy limit in MYR','entry'],
 ['What entry price could I consider if it falls?','entry'],
 ['Is a dip a better time to buy?', 'entry'],
 ['Berapa limit order yang wajar sekarang?','entry'],
 ['Please compare the highs and lows over a month','history'],
 ['Chart and price movement last 7 days','history'],
 ['How far has it drawn down?', 'history'],
 ['Cuba tengok trend harga minggu ini','history'],
 ['Show the current price in USD','entry'],
 ['And BNB?', 'entry'],
 ['ETH price today', 'quote'],
 ['Please calculate what I paid for BTC','private'],
 ['How much do I spend on electricity?','private'],
 ['What is the price of a camera?', 'private'],
 ['Write a travel itinerary', 'private'],
 ['Can you give me a summary of this recipe?', 'private'],
 ['What would you do about it?', 'semantic'],
 ['Could you explain that a little more?', 'semantic'],
 ['Show me the risk of that level?', 'semantic'],
] as const;
describe('frozen release trajectory evaluation (local tools plus injected semantic enum)',()=>{
 it.each(cases)('%s -> %s',(q,kind)=>{
  const route=routeCoachMarket(q,h,'MYR',null);
  if(kind==='private'){expect(route.kind).not.toBe('market');return;}
  const semantic={name:'resolve_market_reference',args:{reference:'active',operation:kind==='history'?'history':'entry'}};
  const expected=q==='And BNB?'?'BNB':q==='ETH price today'?'ETH':'BTC';
  const decided=route.kind==='market'?route:route.kind==='cloud'&&route.hasActiveMarket?resolveMarketReferenceLookup(semantic,q,h,'MYR'):null;
  expect(decided?.kind).toBe('market');
  if(decided?.kind!=='market')throw Error('No safe market plan');
  expect(decided.plan.assets[0].symbol).toBe(expected);
  if(kind==='entry')expect(decided.plan.timing).toBe(true);
  if(kind==='history')expect(decided.plan.history).toBe(true);
  if(kind==='quote')expect(decided.plan.timing).toBe(false);
  if(q==='Show the current price in USD')expect(decided.plan.assets[0]).toMatchObject({currency:'USD'});
 });
});
