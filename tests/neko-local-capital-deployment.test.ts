import { describe, it, expect } from 'vitest';
import { answerVaultQuestion, localVaultIntent } from '../src/ai/localVaultAnswers';
import type { CoachContext } from '../src/ai/coach';
const now=Date.UTC(2026,11,29);
const ask='i want to deposit 4000 ringgit how to distribute?';
function fixture():CoachContext {
 const specs=[['a','Example broker','STOCK','etf',6000],['b','Example metals','GOLD','gold',1000],['c','Example crypto','COIN','crypto',3000],['d','Emergency cash','CASH','cash',20000],['e','Duplicate view','STOCK','etf',50000]] as const;
 const accounts=specs.map(([id,platformName])=>({id,platformName,accountType:id==='d'?'cash':'broker',isSubView:id==='e'}));
 const holdings=specs.map(([id,_,symbol,assetClass,value])=>({id:'h'+id,accountId:id,symbol,assetClass,holdingCurrency:'MYR',units:value}));
 return {accounts,holdings,expenses:[],categories:[],quotes:{},prefs:{baseCurrency:'MYR',coachStrategy:'custom',targetAllocation:{equity:70,gold:10,crypto:20}},portfolio:{baseCurrency:'MYR',totalValueBase:80000,byAccount:specs.map(([id,_,symbol,assetClass,value],i)=>({account:accounts[i],valueBase:value,lines:[{holding:holdings[i],valueBase:value,ok:true}]})),uncounted:0,staleQuoteCount:0},valuation:null} as unknown as CoachContext;
}
describe('private capital deployment',()=>{
 it('uses eligible holdings and explicit targets, not reserve or duplicate values',()=>{
   expect(localVaultIntent(ask)).toBe('capitalDeployment');
   const reply=answerVaultQuestion(ask,fixture(),now)!;
   expect(reply).toContain('STOCK'); expect(reply).toContain('4,000.00'); expect(reply).toContain('10,000.00');expect(reply).toContain('70.0%');
   expect(reply).toContain('| Asset | Current | Target | Deposit | After |');expect(reply).not.toContain('20,000.00');expect(reply).not.toContain('Duplicate view');
 });
 it('recognizes Indonesian and follow-up amount',()=>{
   const q='Aku mau investasi Rp 4 juta, bagaimana alokasinya?';const ctx=fixture();
   ctx.prefs.baseCurrency='IDR';ctx.portfolio!.baseCurrency='IDR';
   expect(localVaultIntent(q)).toBe('capitalDeployment');expect(answerVaultQuestion(q,ctx,now)).toMatch(/4[.\s]000[.\s]000/);
   const history=[{role:'user',text:ask},{role:'coach',text:'Plan'}];
   expect(localVaultIntent('How about 5000?',history)).toBe('capitalDeployment');expect(answerVaultQuestion('How about 5000?',fixture(),now,history)).toContain('5,000.00');
 });
 it('does not invent omitted data or ambiguous amounts',()=>{
   const ctx=fixture();ctx.prefs.coachStrategy=undefined;ctx.prefs.targetAllocation=undefined;
   expect(answerVaultQuestion(ask,ctx,now)).toMatch(/target/i);
   expect(answerVaultQuestion('I want to invest, how should I distribute?',fixture(),now)).toMatch(/amount/i);
   expect(answerVaultQuestion('I want to deposit USD 4000, how to distribute?',fixture(),now)).toMatch(/exchange rate|currency/i);
   const missing=fixture();missing.portfolio!.byAccount[0].lines[0].ok=false;
   expect(answerVaultQuestion(ask,missing,now)).toMatch(/valuation|value/i);
 });
 it('does not route unrelated questions',()=>{
   for(const q of ['How do I deposit RM4000 into my bank?','What is a healthy portfolio allocation?','How can I split RM4000 rent with roommates?','Should I sell my portfolio?'])expect(localVaultIntent(q)).not.toBe('capitalDeployment');
 });
 it('flags missing destination and sums deposits exactly',()=>{
   const ctx=fixture();ctx.prefs.targetAllocation={equity:50,gold:10,crypto:20,bond:20};
   const reply=answerVaultQuestion(ask,ctx,now)!;
   expect(reply).toContain('Bonds');expect(reply).toContain('no recorded matching holding');
   const numbers=reply.split('\n').filter(l=>l.startsWith('| ')&&l.includes('MYR')&&!l.includes('Total')).map(l=>Number(l.split('|')[4].replace(/[^\d.]/g,'')));
   expect(numbers.reduce((a,b)=>a+b,0)).toBeCloseTo(4000,2);
 });
});

it('leads with what to allocate and explains the actual drift rather than repeating the table',()=>{
 const reply=answerVaultQuestion(ask,fixture(),now)!;
 expect(reply.split('\n')[0]).toMatch(/prioritize|put most/i);
 expect(reply).toMatch(/60\.0%.*70\.0%/s);
 expect(reply).toMatch(/overweight|above.*target/i);
 const history=[{role:'user',text:ask},{role:'coach',text:'Plan'},{role:'user',text:'How about 5000?'},{role:'coach',text:'Plan 2'}];
 const why=answerVaultQuestion('Why?',fixture(),now,history)!;
 expect(why).toMatch(/reason|because/i);expect(why).toContain('5,000.00');
 expect(answerVaultQuestion('How about 6000?',fixture(),now,[...history,{role:'user',text:'Why?'}])).toContain('6,000.00');
 expect(localVaultIntent('How about 6000?',[...history,{role:'user',text:'What is the weather?'}])).not.toBe('capitalDeployment');
});

describe('compound financial intent coverage',()=>{
 it('answers both allocation and BTC entry timing in English even with portfolio typos',()=>{
  const reply=answerVaultQuestion('im looking to deposit 4.2k myr into a montly portofolio how should i distribute it? and how to buy btc without buying the peak, should i buy now or use a buy limit?',fixture(),now)!;
  expect(reply).toContain('| Asset | Current | Target | Deposit | After |');
  expect(reply).toMatch(/4,200\.00/);
  expect(reply).toMatch(/limit order/i);
  expect(reply).toMatch(/market order/i);
  expect(reply).toMatch(/peak|top/i);
  expect(reply).toMatch(/may not fill|not guaranteed to fill/i);
  expect(reply).toMatch(/monthly contribution/i);
 });
 it('keeps the secondary price separate from the deposit amount',()=>{
  const reply=answerVaultQuestion('I want to distribute my RM4000 monthly portfolio deposit, and should I buy BTC with a limit order at RM300000?',fixture(),now)!;
  expect(reply).toContain('4,000.00');
  expect(reply).toMatch(/limit order/i);
  expect(reply).not.toMatch(/specify one deposit amount/i);
  expect(reply).not.toMatch(/place.*order at.*300,000/i);
 });
 it('handles Indonesian mixed timing intent in Indonesian',()=>{
  const reply=answerVaultQuestion('Aku mau setor RM4000 untuk alokasi portofolio, dan bagaimana cara beli BTC supaya tidak di harga puncak?',fixture(),now)!;
  expect(reply).toContain('| Aset | Saat ini | Target | Deposit | Setelah |');
  expect(reply).toMatch(/limit order/i);
  expect(reply).toMatch(/harga puncak|puncak harga/i);
 });
 it('acknowledges an additional question rather than silently ignoring it',()=>{
  const reply=answerVaultQuestion('I want to deposit RM4000 to distribute across my portfolio. Also, what taxes apply to foreign ETF dividends?',fixture(),now)!;
  expect(reply).toContain('4,000.00');
  expect(reply).toMatch(/tax/i);
  expect(reply).toMatch(/separately|another question|second question/i);
 });
});

it('grounds the timing advice in the planned BTC amount, not all crypto holdings',()=>{
 const ctx=fixture();
 ctx.holdings![2].symbol='BTCMYR';
 ctx.portfolio!.byAccount[2].lines[0].holding.symbol='BTCMYR';
 ctx.prefs.targetAllocation={equity:45,gold:10,crypto:45};
 const q='I want to deposit RM4000 in my monthly portfolio and how should I buy BTC, market or limit order?';
 const reply=answerVaultQuestion(q,ctx,now)!;
 const planned=reply.match(/BTCMYR[^\n]*?: \*\*(MYR[^*]+)\*\*/)?.[1];
 expect(planned).toBeDefined();
 expect(reply.split('**Entry strategy:')[1]).toContain(planned);
 expect(reply).toMatch(/two|four|installments/i);
});
it('uses the previous local allocation for an order-timing follow-up',()=>{
 const ctx=fixture();
 ctx.holdings![2].symbol='BTCMYR';
 ctx.portfolio!.byAccount[2].lines[0].holding.symbol='BTCMYR';
 ctx.prefs.targetAllocation={equity:45,gold:10,crypto:45};
 const history=[{role:'user',text:ask},{role:'coach',text:'prior local plan'}];
 const reply=answerVaultQuestion('Should I buy BTC now or use a limit order?',ctx,now,history)!;
 expect(reply).toMatch(/entry strategy/i);
 expect(reply).toMatch(/BTC.*MYR/s);
 expect(reply).not.toContain('| Asset | Current | Target | Deposit | After |');
});

it('does not turn a plain DCA allocation question into an order-timing question',()=>{
 const reply=answerVaultQuestion('I want to DCA RM4000 into my portfolio, how should I distribute it?',fixture(),now)!;
 expect(reply).toContain('4,000.00');
 expect(reply).not.toMatch(/entry strategy/i);
});
it('respects the current language of a follow-up rather than forcing old language',()=>{
 const history=[{role:'user',text:'Aku mau setor RM4000 untuk alokasi portofolio'},{role:'coach',text:'Rencana'}];
 expect(answerVaultQuestion('Why?',fixture(),now,history)).toMatch(/The key reason/);
 expect(answerVaultQuestion('5000',fixture(),now,history)).toMatch(/5\.000,00/);
});

it('balanced practical rounding preserves exact total and excludes zero destinations',async()=>{
 const {practicalAllocation}=await import('../src/ai/capitalRefinement');
 for(const total of [0.01,0.57,4.20,99.99,100.01,4050.37,4000,1e9]){
  const rows=[total*.37,0,total*.13,total*.5];
  for(const step of [.01,1,10,100,1000]){
   const r=practicalAllocation(rows,total,step);
   expect(Math.round(r.amounts.reduce((s,v)=>s+v,0)*100)).toBe(Math.round(total*100));
   expect(r.amounts[1]).toBe(0);expect(r.amounts.every(x=>x>=0&&Number.isFinite(x))).toBe(true);
  }
 }
});


it('rounds the original asset-class plan from an older local chat, not revised market values',()=>{
 const ctx=fixture();
 const text=answerVaultQuestion(ask,ctx,now)!;
 const history=[{role:'user',text:ask},{role:'coach',text,source:'rules'}];
 ctx.portfolio!.byAccount[0].lines[0].valueBase=10000;
 ctx.portfolio!.byAccount[0].valueBase=10000;
 const r=answerVaultQuestion('Round the amounts',ctx,now,history)!;
 expect(r).toContain('previous plan');expect(r).toContain('4,000.00');
 const original=text.match(/\| Equities \|[^\n]+?MYR[^\d]*([\d,]+\.\d{2})/);
 expect(original).not.toBeNull();expect(r).toContain(original![1]);expect(r).not.toContain('2,600.00');
});
