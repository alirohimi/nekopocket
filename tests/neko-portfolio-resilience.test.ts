import {describe,it,expect} from 'vitest';
import {answerVaultQuestion,localVaultIntent} from '../src/ai/localVaultAnswers';
import {routeCoachMarket} from '../src/ai/coachMarketRouter';
import {answerFinanceInsight} from '../src/ai/financeInsights';
import type {CoachContext} from '../src/ai/coach';
const now=Date.UTC(2027,0,1),user=(text:string)=>({role:'user',text}),coach=(text:string)=>({role:'coach',text});
const crash='If the market crashed, what survives?',review='Could u check my current allocation is it good enough to survive?',clarify='Do you mean your investment portfolio allocation or your monthly spending allocation in NekoPocket?';
function fixture():CoachContext{
 const specs=[['a','Index','CSPX','etf',8000],['b','Gold','GLDM','etf',500],['c','Exchange','BTC','crypto',1500],['d','Reserve','CASH','cash',25000]] as const;
 const accounts=specs.map(([id,platformName])=>({id,platformName,accountType:id==='d'?'cash':'broker'}));
 const holdings=specs.map(([id,_,symbol,assetClass,units])=>({id,accountId:id,symbol,assetClass,units,holdingCurrency:'MYR'}));
 return {accounts,holdings,expenses:[],categories:[],quotes:{},prefs:{baseCurrency:'MYR',coachStrategy:'custom',targetAllocation:{equity:80,gold:5,crypto:15}},portfolio:{baseCurrency:'MYR',totalValueBase:35000,staleQuoteCount:0,byAccount:specs.map(([,,,,value],i)=>({account:accounts[i],valueBase:value,lines:[{holding:holdings[i],ok:true,valueBase:value}]}))}} as unknown as CoachContext;
}
const history=[user(crash),coach('Liquidity matters in a downturn.')];
function ask(q:string,h:typeof history=[],ctx=fixture()){
 const a=answerVaultQuestion(q,ctx,now,h);return {a,route:routeCoachMarket(q,h,'MYR',a)};
}
describe('purpose-preserving private portfolio conversations',()=>{
 it.each([
  [review,history],['Yes my investment portofolio',[...history,user(review),coach(clarify)]],
  ['How about mine?',history],['Is my current mix resilient in a bear market?',[]],
  ['Check my current allocation',history],['My portfolio',[user('Would my investments hold up in a downturn?'),coach('Which portfolio?')]]
 ] as const)('resolves the request to risk, not a deposit: %s',(q,h)=>{
  const {a,route}=ask(q,[...h]);expect(route.kind).toBe('local');expect(a).toMatch(/illustrative/i);expect(a).toContain('33.5%');expect(a).toContain('3,350.00');expect(a).toContain('10,000.00');expect(a).not.toContain('25,000.00');expect(a).not.toMatch(/what amount|monthly spending allocation|deposit plan/i);
 });
 it('uses actual weights, not saved target or an old BTC order budget',()=>{
  const ctx=fixture();ctx.prefs.targetAllocation={cash:100};
  const h=[user('How should I distribute a RM4000 contribution across my portfolio?'),coach('Plan'),...history];
  const {a}=ask(review,h,ctx);expect(a).toContain('33.5%');expect(a).not.toContain('4,000.00');
 });
 it('interprets a fresh current-allocation review as holdings, not the last contribution',()=>{
  const h=[user('How should I distribute a RM4000 contribution across my portfolio?'),coach('Plan')];
  expect(ask('Show my current portfolio allocation',h).a).toMatch(/recorded investment allocation/i);
  expect(ask('Show my current portfolio allocation',h).a).not.toContain('4,000.00');
 });
 it.each(['Yes my investment portofolio','Investments','Yang investasi','My investment portfolio'])('scope answer preserves the unresolved review, never starts a deposit: %s',q=>{
  const {a}=ask(q,[user('Check my monthly allocation'),coach(clarify)]);expect(a).toMatch(/allocation|alokasi/i);expect(a).not.toMatch(/what amount|berapa nominal|spending allocation/i);
 });
 it('continues the risk lens in Indonesian',()=>{
  const {a}=ask('Alokasi saya cukup tahan kalau pasar anjlok?',[]);expect(a).toMatch(/skenario/i);expect(a).toContain('33.5%');
 });
 it('does not inherit a risk question beyond an intervening topic or across threads',()=>{
  expect(ask('How about mine?',[...history,user('How much did I spend on lunch?')]).a??'').not.toMatch(/illustrative/i);
  expect(ask('How about mine?',[]).a).toBeNull();
 });
 it('general education, ambiguous assent and price questions do not disclose private data',()=>{
  for(const q of [crash,'What survives a market crash?','yes','What is the BTC price today?'])expect(ask(q,history).a).toBeNull();
 });
 it('explicitly requested new money and numeric user-specified shocks retain their tools',()=>{
  expect(ask('I want to distribute a new RM4000 deposit across my portfolio',history).a).toContain('4,000.00');
  expect(answerFinanceInsight('What if Bitcoin drops 20%?',fixture(),now)).toContain('300.00');
 });
 it('invalid valuations fail locally, without claiming a risk result',()=>{
  const ctx=fixture();ctx.portfolio!.byAccount[0].lines[0].ok=false;
  const {a,route}=ask(review,history,ctx);expect(route.kind).toBe('local');expect(a).toMatch(/incomplete|unavailable/i);expect(a).not.toMatch(/33.5%|what amount/i);
 });
 it('uses a local private route even after a market quote',()=>{
  const h=[user('What is the BTC price?'),coach('Public quote'),...history];
  expect(localVaultIntent(review,h)).not.toBeNull();expect(ask(review,h).route.kind).toBe('local');
 });
});

it('keeps general crash education out of private single-factor calculator',()=>{
 expect(answerFinanceInsight('If the market crashes, what survives?',fixture(),now)).toBeNull();
});
it('does not reinterpret a spending scope selection as an investment',()=>{
 expect(localVaultIntent('No, my spending',[user(review),coach(clarify)])).not.toBe('capitalDeployment');
});
it('marks an unknown ETF as unmodelled rather than claiming it is equity or safe cash',()=>{
 const ctx=fixture();ctx.holdings[0].symbol='UNKNOWN-ETF';
 const {a}=ask(review,history,ctx);expect(a).toMatch(/unmodelled|not modelled/i);expect(a).toContain('80.0%');expect(a).not.toContain('33.5%');
});
it('counts designated emergency holdings separately without promising access or guessed coverage',()=>{
 const ctx=fixture();ctx.emergency={targetMonths:6,items:[{id:'em',kind:'account',accountId:'b',currency:'MYR',name:'Reserve',createdAt:now}]};
 const {a}=ask(review,history,ctx);expect(a).toContain('9,500.00');expect(a).toContain('500.00');expect(a).not.toContain('10,000.00');expect(a).toMatch(/reserve/i);expect(a).not.toMatch(/covers [0-9.]+ months/i);
});
it.each(['What amount is at risk if my portfolio crashes?','Should I reduce my crypto allocation to survive a recession?','Is mine safe enough?'])('stress holdout independent of old order budget: %s',q=>{
 const {a}=ask(q,[user('Buy BTC with RM1600'),coach('Three order levels'),...history]);
 expect(a).toContain('33.5%');expect(a).not.toContain('1,600.00');
});
it('user-specified shock overrides broad scenario defaults after a risk review',()=>{
 const ctx=fixture();
 const a=answerFinanceInsight('What if my BTC crashes by 40%?',ctx,now);
 expect(a).toContain('600.00');expect(a).not.toContain('3,350.00');
});
it('cash inside the investment account stays in the denominator, not the excluded emergency bucket',()=>{
 const ctx=fixture();ctx.holdings[0].assetClass='cash';ctx.holdings[0].symbol='CASH';
 const {a}=ask(review,history,ctx);expect(a).toContain('9.5%');expect(a).toContain('80.0%');expect(a).toContain('950.00');
});
it('an allocation percentage in a crash discussion is not a requested price decline',()=>{
 const q='If my allocation is 80% equities and the market crashes, can it survive?';
 expect(answerFinanceInsight(q,fixture(),now)).toBeNull();
 expect(ask(q,history).a).toContain('33.5%');
});
it('does not apply a gold shock to a mentioned BTC holding when multiple assets make the stress subject unclear',()=>{
 const q='What if I hold both BTC and gold, and gold falls 20%?';
 const a=answerFinanceInsight(q,fixture(),now);expect(a).not.toContain('300.00');expect(a).toMatch(/Gold|which asset/i);
});
it('labels the missing household safety net and does not imply unknown funds are safe',()=>{
 const ctx=fixture();ctx.holdings[0].symbol='UNKNOWN-ETF';const {a}=ask(review,history,ctx);
 expect(a).toMatch(/80.0% \| Not modelled/i);expect(a).toMatch(/cash runway is unknown/i);
});
it.each(['How about my portfolio?','Gimana dengan investasi saya?','I do not want to invest, just check my current allocation in a crash'])('handles an owned follow-up or negated deposit: %s',q=>{
 expect(ask(q,history).a).toContain('33.5%');
});
it('a specified stress calculation wins over an active market order',()=>{
 const q='What if BTC drops 40%?',fx=answerFinanceInsight(q,fixture(),now);
 expect(routeCoachMarket(q,[user('Give me BTC limit buy prices for RM2000')], 'MYR',fx)).toEqual({kind:'local',answer:fx});
});
