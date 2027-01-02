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

describe('actionable private review continuity',()=>{
 const overall='Is my overall assets good and resilience?';
 const advice='Like anything to improve from my overall assets and portofolio?';
 const h=[...history,user(overall),coach('Stress table'),user('So how?'),coach('Clarify'),user(advice),coach('What is your goal?')];
 it.each(['So how?','What should I do?','Any suggestions?','How can I improve it?','Gimana dong?','Terus sebaiknya gimana?'])('answers short follow-ups using current holdings: %s',q=>{
  const actual=ask(q,[...history,user(overall),coach('Stress table')]);
  expect(actual.route.kind).toBe('local');expect(actual.a).toMatch(/80.0%/);expect(actual.a).toMatch(/15.0%/);expect(actual.a).toMatch(/cash runway|dana darurat/i);expect(actual.a).not.toMatch(/what amount|which market detail/i);
 });
 it('preserves the original task through advice and a goal answer without trusting assistant errors',()=>{
  const result=ask('All is for retirement fund',h);
  expect(result.route.kind).toBe('local');expect(result.a).toMatch(/retirement/i);expect(result.a).toContain('80.0%');expect(result.a).toMatch(/horizon|years until/i);expect(result.a).not.toMatch(/what amount|clarify|which market detail/i);
  expect(ask(advice,h.slice(0,-2)).route.kind).toBe('local');
 });
 it('uses explicitly stated investment horizon and keeps retirement goal without inventing one',()=>{
  const before=[...h,user('All is for retirement fund'),coach('How many years?')];
  const a=ask('15 years',before).a;expect(a).toMatch(/15 years/);expect(a).toMatch(/retirement/i);expect(a).toContain('80.0%');
  expect(ask('So how?',history).a).toBeNull(); // public crash question has no private portfolio intent
 });
 it('fresh recommendation can resolve explicit own assets even without preceding crash',()=>{
  const a=ask('What can I improve in my investment portfolio?').a;
  expect(a).toMatch(/80.0%/);expect(a).toMatch(/target|diversif/i);
 });
 it.each(['What is Bitcoin?','How much did I spend on lunch?','What is the BTC price?','I want to distribute a new RM4000 deposit across my portfolio'])('clears risk advice after a distinct task: %s',q=>{
  const cleared=[...h,user(q),coach('new topic')];expect(ask('So how?',cleared).a??'').not.toMatch(/33.5%|80.0%|retirement/i);
 });
 it('goals without a personal context remain public rather than inventing holdings review',()=>{
  expect(ask('All is for retirement fund').a).toBeNull();
  expect(ask('What is a retirement fund?',h).a).toBeNull();
 });
 it('does not leak and ask for a contribution when advice lacks holdings',()=>{
  const ctx=fixture();ctx.portfolio!.byAccount[0].lines[0].ok=false;
  const result=ask('All is for retirement fund',h,ctx);
  expect(result.route.kind).toBe('local');expect(result.a).toMatch(/incomplete/i);expect(result.a).not.toMatch(/what amount/);
 });
 it('understands Indonesian recommendations/goal and preserves a confirmed retirement purpose',()=>{
  const id=[user('Apakah aset saya tahan kalau pasar anjlok?'),coach('Skenario'),user('Ada yang bisa diperbaiki dari portofolio saya?'),coach('Tujuan?')];
  const a=ask('Semua untuk dana pensiun',id).a;expect(a).toMatch(/pensiun/i);expect(a).toContain('80.0%');expect(a).toMatch(/tahun|jangka/i);
 });
});
it('does not let an active portfolio discussion hijack personal but unrelated safety questions',()=>{
 const prior=[...history,user('Is my overall assets good and resilience?'),coach('Scenario')];
 for(const q of ['Is it safe enough to travel with my cat?','Is my car safe enough to drive?','Retirement fund rules in Malaysia'])expect(ask(q,prior).a).toBeNull();
});
it('recommendations use the actual selected strategy and normalize relative weights, not stale custom preferences',()=>{
 const ctx=fixture();ctx.prefs.coachStrategy='80-15-5';ctx.prefs.targetAllocation={equity:80,crypto:15,gold:5};
 const r=ask('What can I improve in my investment portfolio?',[],ctx).a;
 expect(r).toContain('Crypto +10.0 pp');expect(r).toContain('Gold -10.0 pp');
});
it('does not absorb unrelated question into a goal statement or infer time to retirement from age',()=>{
 const h=[...history,user('Is my overall assets good and resilience?'),coach('Scenario')];
 expect(ask('All is for retirement fund, what is inflation?',h).a).toBeNull();
 const answer=ask('I plan to retire at 45',h).a;expect(answer).toMatch(/retirement/i);expect(answer).not.toMatch(/45 years/);expect(answer).toMatch(/How many years/);
 expect(answerFinanceInsight('What is my retirement target?',fixture(),now)).toMatch(/spending/i);
});
it('explains the loss driver when asked why after a private downturn analysis',()=>{
 const h=[...history,user('Is my overall assets good and resilience?'),coach('Scenario')];
 expect(ask('Why?',h).a).toMatch(/largest contributor is equities.*2,400.00/i);
});

it('addresses goal and horizon refinements without replaying the entire earlier checklist',()=>{
 const h=[...history,user('Is my overall assets good and resilience?'),coach('Scenario'),user('So how?'),coach('Recommendations')];
 const goal=ask('All is for retirement fund',h).a;
 expect(goal).toMatch(/retirement/i);expect(goal).toContain('80.0%');expect(goal).not.toMatch(/What I would improve/);
 const horizon=ask('12 years',[...h,user('All is for retirement fund'),coach(goal!)]).a;
 expect(horizon).toMatch(/12 years/);expect(horizon).not.toMatch(/What I would improve|How many years/);
 expect(horizon).not.toEqual(goal);
});
it('distinguishes recorded debt from missing debt information in advice',()=>{
 const ctx=fixture();ctx.liabilities=[{id:'test-loan',name:'Loan',balance:800,apr:24,minPayment:50}];
 const q='What can I improve in my investment portfolio?';
 expect(ask(q,[],ctx).a).toMatch(/800\.00.*50\.00/);
 ctx.liabilities=undefined;
 expect(ask(q,[],ctx).a).toMatch(/debt.*not (?:recorded|verified|available)/i);
});

it('retains the risk purpose and retirement goal throughout a long active conversation',()=>{
 const h=[...history,user('Is my overall assets good and resilience?'),coach('Scenario'),user('All is for retirement fund'),coach('Goal acknowledged')];
 for(let i=0;i<16;i++)h.push(user('What should I do?'),coach('Clarify'));
 const r=ask('12 years',h);expect(r.route.kind).toBe('local');expect(r.a).toMatch(/retirement/i);expect(r.a).toContain('12 years');
});

describe('explicit whole-portfolio overview is a private task, not a clarification or new deposit',()=>{
 const prompts=['Check my overall portofolio','Check my overall portfolio','Please review my investment portfolio','Can you assess my portfolio?','Give me an overview of my portfolio','How is my portfolio doing?','Tolong cek portofolio saya','Semak keseluruhan portfolio saya'];
 const oldOrder=[user('I want to distribute a new RM4000 deposit across my portfolio'),coach('Plan'),user('What buy limit should I set for BTC?'),coach('Example order prices')];
 it.each(prompts)('reviews current holdings and not a stale order: %s',q=>{
  for(const h of [[],oldOrder,[user(q),coach('Which part are you referring to? Tell me the topic so I can pick up without guessing.')]]){
   const {a,route}=ask(q,h);
   expect(route.kind).toBe('local');expect(a).toMatch(/10[,\.]000[.,]00/);expect(a).toContain('80.0%');expect(a).toContain('15.0%');expect(a).toContain('5.0%');
   expect(a).not.toMatch(/4,000.00|which part|what amount|25,000.00/i);
  }
 });
 it('uses actual values and does not show pending deposits as crypto or confirmed positions',()=>{
  const ctx=fixture();
  ctx.valuation={accounts:ctx.accounts.map((account,i)=>({account,valueBase:[8000,500,3500,25000][i],provenance:{source:'manual',stale:false},...(i===2?{contributionReconciliation:{pendingBase:2000,reviewBase:0}}:{})}))} as CoachContext['valuation'];
  const {a}=ask(prompts[0],[],ctx);
  expect(a).toContain('12,000.00');expect(a).toContain('2,000.00');expect(a).toMatch(/pending|unreconciled|estimated/i);expect(a).toContain('12.5%');
 });
 it('handles follow-up recommendations using the overview frame',()=>{
  const {a}=ask('What should I improve?',[user(prompts[0]),coach('Current recorded portfolio')]);
  expect(a).toMatch(/diversification|allocation targets/i);expect(a).toContain('80.0%');
 });
 it('answers locally even if holdings are missing',()=>{
  const ctx=fixture();ctx.portfolio!.byAccount[0].lines[0].ok=false;
  const {a,route}=ask(prompts[0],[],ctx);expect(route.kind).toBe('local');expect(a).toMatch(/incomplete|unavailable/i);expect(a).not.toContain('10,000.00');
 });
 it.each(['What is a portfolio?','Check my portfolio fees','Check my portfolio return','What is my portfolio worth?','What is the BTC price?','Review my portfolio and buy BTC','How should I distribute RM4000 across my portfolio?'])('does not hijack other tasks: %s',q=>{
  expect(localVaultIntent(q,[])).not.toBe('portfolioOverview');
 });
});

describe('independent natural-language overview holdouts',()=>{
 it.each(['U can check my overall portofolio','Could you give me a complete review of my portfolio?','How does my investment portfolio look?','What are my current holdings?','Check my portfolio holdings','Can you check my overall portfolio and tell me how it looks?','I want you to review my whole portfolio','Tolong review semua aset investasi saya'])('recognizes read-only overview phrasing: %s',q=>{
  const result=ask(q);expect(result.route.kind).toBe('local');expect(result.a).toMatch(/10[,\.]000[.,]00/);expect(result.a).toContain('80.0%');
 });
 it('does not send private P/L when pending contributions prevent reconciliation',()=>{
  const ctx=fixture();
  ctx.valuation={accounts:ctx.accounts.map((account,i)=>({account,pnlBase:100,valueBase:[8000,500,3500,25000][i],provenance:{source:'manual',stale:false},...(i===2?{contributionReconciliation:{pendingBase:2000,reviewBase:0}}:{})}))} as CoachContext['valuation'];
  const r=ask('Review my entire investment portfolio',[],ctx);expect(r.a).toMatch(/profit\/loss is not verified/);expect(r.a).not.toMatch(/Recorded investment profit\/loss:.*300/);
 });
 it('does not resume an old contribution artifact after a new overview',()=>{
  const h=[user('Distribute RM4000 across my portfolio'),coach('Plan'),user('Check my overall portofolio'),coach('Review')];
  expect(ask('Round it off',h).a??'').not.toContain('4,000.00');
 });
});
