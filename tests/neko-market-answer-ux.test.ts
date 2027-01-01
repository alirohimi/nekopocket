import {createElement} from "react";
import {describe,it,expect} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {routeCoachMarket} from '../src/ai/coachMarketRouter';
import {composeMarketAnswer, type MarketEvidence} from '../src/ai/marketIntelligence';
import Markdown from '../src/components/Markdown';
import {parseBlocks} from '../src/lib/markdown';

const initial='I want to buy btc for 1600 myr but i need price to set limit buy for this month contribution';
const quoteTime=Date.UTC(2027,0,1,9,34);
function answer(q:string,history:{role:string;text:string}[]=[],status:'recent'|'stale'='recent'){
 const route=routeCoachMarket(q,history,'MYR',null);
 if(route.kind!=='market')throw Error('Expected market route');
 const results:MarketEvidence[]=route.plan.assets.map(asset=>({asset,quote:{price:206757,currency:asset.kind==='crypto'?asset.currency:'MYR',source:'CoinGecko',url:'https://www.coingecko.com/en/coins/bitcoin',asOf:quoteTime,status,change24h:-2.63,comparison:'24h'},history:{asOf:quoteTime,source:'CoinGecko',range7d:{low:198954.49,high:214448.35,observations:169,from:quoteTime-7*86400000,to:quoteTime}}}));
 return composeMarketAnswer(null,route.plan,results);
}
describe('answer-first limit order experience',()=>{
 it('uses the explicitly supplied BTC budget and leads with three concrete limit rows',()=>{
  const out=answer(initial);
  const blocks=parseBlocks(out);
  expect(blocks[0]).toMatchObject({t:'h'});
  expect(blocks[1]).toMatchObject({t:'table',rows:[expect.any(Array),expect.any(Array),expect.any(Array)]});
  expect(out).toContain('800.00');expect(out.match(/400\.00/g)?.length).toBe(2);
  expect(out).toContain('1,600.00');expect(out).toContain('198,954');
  expect(out).toMatch(/not a forecast/i);
  expect(out).not.toContain('samples');
 });
 it('retains the exact budget on a follow-up and avoids repeating the market dump',()=>{
  const out=answer('So whats price then?',[{role:'user',text:initial},{role:'coach',text:'Market data with repeated disclosure'}]);
  expect(out).toContain('800.00');expect(out).toContain('1,600.00');
  expect(out).not.toContain('Market data');expect(out.length).toBeLessThan(900);
 });
 it('does not apply a BTC budget to a different coin, wrong currency or stale quote',()=>{
  const history=[{role:'user',text:initial}];
  expect(answer('And ETH?',history)).not.toContain('800.00');
  expect(answer('In USD',history)).not.toContain('800.00');
  expect(answer(initial,[],'stale')).not.toContain('800.00');
 });
 it('uses an updated explicit budget rather than the prior amount',()=>{
  const out=answer('I want to buy BTC for 2000 MYR with limit orders',[{role:'user',text:initial}]);
  expect(out).toContain('1,000.00');expect(out).not.toContain('800.00');
 });
 it('does not treat a whole portfolio deposit as an asset-specific amount',()=>{
  const out=answer('I want to invest MYR 4000 in my portfolio and buy BTC with a limit order');
  expect(out).not.toContain('2,000.00');
 });
 it('renders a vetted source as a safe clickable link, not raw Markdown',()=>{
  const html=renderToStaticMarkup(createElement(Markdown,{text:answer(initial)}));
  expect(html).toContain('href="https://www.coingecko.com/en/coins/bitcoin"');
  expect(html).toContain('rel="noopener noreferrer"');expect(html).not.toContain('[CoinGecko]');
  const hostile=renderToStaticMarkup(createElement(Markdown,{text:'[bad](javascript:alert(1)) [fake](https://www.coingecko.com.evil.test/path)'}));
  expect(hostile).not.toContain('<a ');
 });
});
