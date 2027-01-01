import {describe,it,expect} from 'vitest';
import {calculateOrderArtifact,findActiveOrderArtifact,renderOrderFields} from '../src/ai/orderArtifact';
import {resolveMarketDecision,composeMarketAnswer} from '../src/ai/marketIntelligence';
const at=Date.UTC(2027,0,1,11,36);
const q='I want to buy btc for 1900 myr but i need price to set limit buy for this month contribution';
const route=resolveMarketDecision(q,[],'MYR');
if(route.kind!=='market')throw Error('expected entry');
const evidence=[{asset:route.plan.assets[0],quote:{price:206786,currency:'MYR',source:'CoinGecko',url:'https://www.coingecko.com/en/coins/bitcoin',asOf:at,status:'recent' as const},history:{asOf:at,source:'CoinGecko',range7d:{low:198954.49,high:214448.35,observations:169,from:at-604800000,to:at}}}];
describe('private authoritative order artifact',()=>{
 it('uses the exact displayed prices and quantities for the three prior orders',()=>{
  const a=calculateOrderArtifact(route.plan,evidence)!;
  expect(a.rows.map(r=>[r.price,r.budget])).toEqual([[204718.14,950],[198954.49,475],[196446.70,475]]);
  const fields=renderOrderFields(a,false);
  expect(fields).toContain('0.00464052');expect(fields).toContain('0.00238748');expect(fields).toContain('0.00241795');expect(fields).toContain('1,900.00');
 });
 it('recovers only the immediately preceding trusted local plan, including legacy rules-generated text',()=>{
  const a=calculateOrderArtifact(route.plan,evidence)!;
  const history=[{role:'user',text:q},{role:'coach',source:'rules',text:composeMarketAnswer(null,route.plan,evidence)}];
  expect(findActiveOrderArtifact(history)?.rows).toEqual(a.rows);
  expect(findActiveOrderArtifact([...history,{role:'user',text:'What did I spend this week?'},{role:'coach',source:'rules',text:'No expenses.'}])).toBeNull();
  expect(findActiveOrderArtifact([{...history[1],source:'system'}])).toBeNull();
  expect(findActiveOrderArtifact([{role:'coach',source:'rules',text:'synthetic',orderArtifact:{...a,rows:[...a.rows,{price:1,budget:1}]}}])).toBeNull();
 });
 it('only calculates a ticket for recent evidence with valid budget',()=>{
  expect(calculateOrderArtifact(route.plan,[{...evidence[0],quote:{...evidence[0].quote,status:'stale'}}])).toBeNull();
  expect(calculateOrderArtifact({...route.plan,orderBudget:undefined},evidence)?.rows.every(r=>r.budget===null)).toBe(true);
 });
});

it('keeps the verified order across a failed instruction or explanation response, never a new price request',()=>{
 const a=calculateOrderArtifact(route.plan,evidence)!;
 const h=[{role:'user',text:q},{role:'coach',source:'rules',text:'Order plan',orderArtifact:a}];
 const recover=[...h,{role:'user',text:'How do I input each one on Hata?'},{role:'coach',source:'system',text:'Which part are you referring to?'}];
 expect(findActiveOrderArtifact(recover)?.rows).toEqual(a.rows);
 expect(findActiveOrderArtifact([...recover,{role:'user',text:'Why those prices?'},{role:'coach',source:'system',text:'Try again.'}])?.rows).toEqual(a.rows);
 for(const text of ['What is BTC price now?','I want to buy BTC for 3000 MYR at a new limit price','What did I spend this week?','How do I buy ETH instead?']){
  expect(findActiveOrderArtifact([...recover,{role:'user',text},{role:'coach',source:'system',text:'Try again.'}])).toBeNull();
 }
});
