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
