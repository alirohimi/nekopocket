// @vitest-environment happy-dom
import {describe,it,expect,vi} from 'vitest';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {CoachView} from '../src/views/CoachView';
import type {CoachContext} from '../src/ai/coach';
import {answerVaultQuestion,localVaultIntent} from '../src/ai/localVaultAnswers';
import {capitalDeploymentRequest,deploymentMarketBudget,type CapitalAllocationArtifact} from '../src/ai/localCapitalDeployment';
import {routeCoachMarket} from '../src/ai/coachMarketRouter';
import {composeMarketAnswer,type MarketEvidence} from '../src/ai/marketIntelligence';
const mock=vi.hoisted(()=>({ctx:null as any,cloud:vi.fn(),connection:vi.fn(),agentPlan:vi.fn(),agentExplain:vi.fn(),seq:0,initialMessages:[] as any[]}));
vi.mock('../src/auth/AuthProvider',()=>({useOptionalAuthStore:()=>({user:{id:'synthetic-owner'}})}));
vi.mock('../src/services/nekoAiClient',async original=>({
 ...await original<typeof import('../src/services/nekoAiClient')>(),
 privateNekoAi:true,hybridNekoAgent:true,nekoAiClient:{connection:mock.connection,chat:mock.cloud,agentPlan:mock.agentPlan,agentExplain:mock.agentExplain,models:vi.fn()}
}));
vi.mock('../src/hooks/useLiveData',()=>({useLiveData:()=>mock.ctx}));
vi.mock('../src/store/store',async()=>{
 const {useState}=await import('react');
 return {useVaultStore:()=>{
  const [messages,setMessages]=useState<any[]>(mock.initialMessages),[pending,setPending]=useState<string[]>([]);
  return {vault:mock.ctx,categories:[],coachMessages:messages,activeCoachThread:'synthetic-thread',coachThreads:[],
    coachPendingThreads:pending,entitlements:new Set(['llm-coach']),llmConfig:null,
    markCoachPending:()=>setPending(['synthetic-thread']),clearCoachPending:()=>setPending([]),
    pushCoachMessageTo:(_id:string,message:any)=>setMessages(current=>[...current,{id:'synthetic-'+(++mock.seq),...message}])};
 }};
});
const now=Date.UTC(2027,0,1);
const initial='I want to buy btc for 1600 myr but i need price to set limit buy for this month contribution';
const follow='Please align with my montly portofolio i want to distribute 4k myr total';
const review='U can check my montly allocation';
type Turn={role:string;text:string};
const first:Turn[]=[{role:'user',text:initial},{role:'coach',text:'Example limit order prices'}];
function fixture():CoachContext{
 const accounts=[{id:'a',platformName:'Flexible portfolio',accountType:'robo'},{id:'b',platformName:'Crypto exchange',accountType:'crypto'},{id:'c',platformName:'Reserve',accountType:'cash'}];
 const holdings=[{id:'s',accountId:'a',symbol:'ETF',assetClass:'etf',isAllocation:true,allocationPct:90},{id:'g',accountId:'a',symbol:'GLDM',assetClass:'gold',isAllocation:true,allocationPct:10},{id:'btc',accountId:'b',symbol:'BTCMYR',assetClass:'crypto'},{id:'reserve',accountId:'c',symbol:'CASH',assetClass:'cash'}];
 return {accounts,holdings,prefs:{baseCurrency:'MYR',coachStrategy:'custom',targetAllocation:{equity:80,gold:5,crypto:15}},expenses:[],portfolio:{baseCurrency:'MYR',staleQuoteCount:0,byAccount:accounts.map((account,i)=>({account,valueBase:[47000,7400,30000][i],lines:holdings.filter(h=>h.accountId===account.id).map(holding=>({holding,ok:true,valueBase:({s:44000,g:3000,btc:7400,reserve:30000} as Record<string,number>)[holding.id]}))}))},valuation:{accounts:accounts.map((account,i)=>({account,valueBase:[51000,7400,30000][i],provenance:{source:'manual',stale:false,asOf:'2027-01-01'}}))}} as unknown as CoachContext;
}
function local(q:string,h:Turn[]=[],ctx=fixture()){
 const answer=answerVaultQuestion(q,ctx,now,h);
 return {answer,route:routeCoachMarket(q,h,'MYR',answer)};
}
describe('private portfolio conversation: actual user report and holdout wording',()=>{
 it('routes the 4k total correction locally after a BTC-only entry, regardless of the previous provider reply',()=>{
  const r=local(follow,first);
  expect(r.route.kind).toBe('local');expect(r.answer).toContain('4,000.00');expect(r.answer).toContain('1,960.00');expect(r.answer).toContain('2,040.00');expect(r.answer).not.toContain('1,600.00');
 });
 it('recovers the saved allocation and 4k budget after a failed assistant reply and repeated request',()=>{
  const h=[...first,{role:'user',text:follow},{role:'coach',text:'What are your targets?'}];
  for(let i=0;i<2;i++){
   const r=local(review,h);
   expect(r.route.kind).toBe('local');expect(r.answer).toContain('1,960.00');expect(r.answer).toContain('85.0%');expect(r.answer).toContain('15.0%');
   h.push({role:'user',text:review},{role:'coach',text:'I could not answer just now'});
  }
 });
 it.each(['Align RM4000 with my portfolio','Split 4k MYR across my investment portfolio','Distribute 4000 ringgit across my monthly portfolio','Rebalance my portfolio with RM4k','Allocate my MYR 4000 contribution across my portfolio'])('direct plan: %s',q=>{
  const r=local(q,first);expect(r.route.kind).toBe('local');expect(r.answer).toContain('1,960.00');
 });
 it.each(['Check my investment allocation','What is my target strategy?','Show my portfolio allocation','Check my monthly portfolio allocation'])('reports saved allocation without inventing a budget: %s',q=>{
  const r=local(q);expect(r.route.kind).toBe('local');expect(r.answer).toContain('85.0%');expect(r.answer).toContain('15.0%');expect(r.answer).not.toContain('4,000.00');
 });
 it('ambiguous monthly allocation without investment context is clarified locally, not sent to the cloud',()=>{
  const r=local(review);expect(r.route.kind).toBe('local');expect(r.answer).toMatch(/spending|investment/i);expect(r.answer).not.toContain('1,960');
 });
 it('does not treat spending, rent or general finance as private investment plans',()=>{
  for(const q of ['Split 4k MYR rent with friends','How to distribute RM4000 in my monthly grocery budget?','What is a diversified portfolio?','How much did I spend this month?']){
   expect(localVaultIntent(q,first)).not.toBe('capitalDeployment');
  }
 });
 it('does not resurrect the older deposit after an unrelated user turn',()=>{
  const h=[...first,{role:'user',text:follow},{role:'user',text:'What are my groceries this month?'}];
  const r=local(review,h);expect(r.route.kind).toBe('local');expect(r.answer).not.toContain('1,960.00');
 });
 it('never uses BTC-only entry amount as a total contribution when just asked to review',()=>{
  const r=local(review,first);expect(r.route.kind).toBe('local');expect(r.answer).not.toContain('1,600.00');expect(r.answer).toContain('15.0%');
 });
 it('uses only new portfolio plan amount for a later BTC entry question',()=>{
  const h=[...first,{role:'user',text:follow},{role:'coach',text:'allocation'},{role:'user',text:review},{role:'coach',text:'allocation'}];
  const q='What buy limit should I set for BTC?';
  const req=capitalDeploymentRequest(q,h)!;
  expect(req.amount).toBe(4000);expect(req.entryOnly).toBe(true);
  const budget=deploymentMarketBudget(req,fixture())!;
  expect(budget.bitcoin).toBe(1960);
  const r=local(q,h);expect(r.route.kind).toBe('market');if(r.route.kind!=='market')throw Error('market');
  const evidence:MarketEvidence[]=r.route.plan.assets.map(asset=>({asset,quote:{price:206000,currency:'MYR',source:'CoinGecko',url:'https://www.coingecko.com/en/coins/bitcoin',asOf:now,status:'recent'}}));
  const answer=composeMarketAnswer(r.answer,r.route.plan,evidence,budget);
  expect(answer).toContain('1,960.00');expect(answer).not.toContain('1,600.00');
 });
 it('provides an honest local message when target details or valuation are unavailable',()=>{
  const ctx=fixture();ctx.prefs.targetAllocation=undefined;
  const r=local(follow,first,ctx);expect(r.route.kind).toBe('local');expect(r.answer).toMatch(/target.*not set|incomplete/i);
  const ctx2=fixture();ctx2.valuation!.accounts[0].valueBase=NaN;
  expect(local(follow,first,ctx2).answer).toMatch(/valuation.*unavailable|incomplete/i);
 });
});
it.each(['Use my saved strategy','Check my allocation','You already have my portfolio','What is the best allocation for my portfolio with RM4k?'])('ground follow-up variation: %s',q=>{
 const h=[...first,{role:'user',text:follow},{role:'coach',text:'Plan'}];
 const r=local(q,h);expect(r.route.kind).toBe('local');expect(r.answer).toContain('1,960.00');
});
it('explicit target review sticks to saved strategy, not stale contribution',()=>{
 const h=[...first,{role:'user',text:follow}];
 const r=local('What is my target strategy?',h);expect(r.route.kind).toBe('local');expect(r.answer).toContain('Saved asset targets');expect(r.answer).toContain('80.0%');expect(r.answer).not.toContain('4,000.00');
});
it('new independent investment budget needs explicit amount and selection, not a previous BTC order amount',()=>{
 const r=local('Check my portfolio allocation',first);expect(r.route.kind).toBe('local');expect(r.answer).not.toContain('1,600.00');
});

it('complete private-mode chat UI: BTC order, portfolio correction, repeated allocation and new BTC amount; cloud unavailable',async()=>{
 mock.ctx={...fixture(),quotes:{},categories:[]};
 mock.connection.mockRejectedValue(new Error('synthetic provider unavailable'));
 mock.cloud.mockRejectedValue(new Error('cloud must not receive private portfolio queries'));
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 const urls:string[]=[];
 vi.stubGlobal('fetch',async(input:string|URL)=>{
  const url=String(input);urls.push(url);
  if(url.includes('api.coingecko.com/api/v3/simple/price?ids=bitcoin'))return Response.json({bitcoin:{myr:206000,last_updated_at:Math.floor(Date.now()/1000)}});
  if(url.includes('api.coingecko.com/api/v3/coins/bitcoin/market_chart'))return Response.json({prices:[[Date.now()-7*86400000,198000],[Date.now()-60000,206000]]});
  return new Response('',{status:503});
 });
 const host=document.body.appendChild(document.createElement('div')),root=createRoot(host);
 try{
  await act(async()=>root.render(createElement(CoachView,{compact:true})));
  async function send(q:string){
   const input=host.querySelector<HTMLTextAreaElement>('textarea[placeholder="Message Neko…"]')!;
   await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(input,q);input.dispatchEvent(new Event('input',{bubbles:true}));});
   await act(async()=>host.querySelector<HTMLButtonElement>('button[aria-label="Send message"]')!.click());
   await act(async()=>{await new Promise(r=>setTimeout(r,20));});
   const replies=host.querySelectorAll('.gem-ai-prose');const latest=replies[replies.length-1]!;
   expect(latest).toBeDefined();return latest;
  }
  expect((await send(initial)).textContent).toContain('1,600.00');
  const before=urls.length;
  for(const q of [follow,review,review]){
   const reply=await send(q);expect(reply.textContent).toContain('1,960.00');expect(reply.textContent).toContain('2,040.00');expect(reply.querySelector('table')).not.toBeNull();
   expect(reply.textContent).not.toContain('1,600.00');
  }
  expect(urls.length).toBe(before);
  const entry=await send('What buy limit should I set for BTC?');
  expect(entry.textContent).toContain('1,960.00');expect(entry.textContent).not.toContain('1,600.00');
  expect(entry.querySelectorAll('tbody tr')).toHaveLength(3);
  // Only public ticker and quote currency go to the public market feed.
  expect(urls.every(u=>!u.includes('4000')&&!u.includes('1960')&&!u.includes('Flexible')&&!u.includes('allocation'))).toBe(true);
  expect(mock.cloud).not.toHaveBeenCalled();
 }finally{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();}
});
it('a fresh portfolio review can be followed by an explicit new total without reusing a BTC order budget',()=>{
 const h=[...first,{role:'user',text:'Show my portfolio allocation'},{role:'coach',text:'Saved targets'}];
 const r=local('How about 4k MYR?',h);expect(r.route.kind).toBe('local');expect(r.answer).toContain('1,960.00');
 expect(capitalDeploymentRequest('How about 4k MYR?',first)).toBeNull();
});
it('does not hijack other private portfolio facts as DCA or allocation reviews',()=>{
 for(const q of ['Check my portfolio value','Check my portfolio performance','Check my portfolio holdings','Check my portfolio return']){
  expect(capitalDeploymentRequest(q,first)).toBeNull();
 }
});

it('hybrid private-mode UI follows AI-selected intent, retains exact order values and keeps private numbers on-device',async()=>{
 mock.ctx={...fixture(),quotes:{},categories:[]};
 mock.connection.mockResolvedValue({source:'default',ref:'synthetic-ref',provider:null,model:'nekopocket-default'});
 mock.agentPlan.mockReset().mockResolvedValueOnce({lookup:{name:'select_finance_task',args:{purpose:'entry'}}}).mockResolvedValueOnce({lookup:{name:'select_finance_task',args:{purpose:'order_instructions'}}});
 mock.agentExplain.mockReset().mockResolvedValue({reply:'Open Spot trading and select Buy, then Limit. Enter the price and total for each order.'});
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 const urls:string[]=[];
 vi.stubGlobal('fetch',async(input:string|URL)=>{
  const url=String(input);urls.push(url);
  if(url.includes('api.coingecko.com/api/v3/simple/price?ids=bitcoin'))return Response.json({bitcoin:{myr:206786,last_updated_at:Math.floor(Date.now()/1000)}});
  if(url.includes('api.coingecko.com/api/v3/coins/bitcoin/market_chart'))return Response.json({prices:[[Date.now()-7*86400000,198954.49],[Date.now()-60000,206786]]});
  return new Response('',{status:503});
 });
 const host=document.body.appendChild(document.createElement('div')),root=createRoot(host);
 try{
  await act(async()=>root.render(createElement(CoachView,{compact:true})));
  await act(async()=>{await new Promise(r=>setTimeout(r,25));});
  async function send(q:string){
   const input=host.querySelector<HTMLTextAreaElement>('textarea[placeholder="Message Neko…"]')!;
   await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(input,q);input.dispatchEvent(new Event('input',{bubbles:true}));});
   await act(async()=>host.querySelector<HTMLButtonElement>('button[aria-label="Send message"]')!.click());
   await act(async()=>{await new Promise(r=>setTimeout(r,25));});
   const replies=host.querySelectorAll('.gem-ai-prose');return replies[replies.length-1]!;
  }
  const firstQ='I want to buy btc for 1900 myr but i need price to set limit buy for this month contribution';
  const first=await send(firstQ);expect(first.textContent).toContain('1,900.00');expect(first.textContent).toContain('Example limit order prices');
  const firstCells=first.querySelectorAll('tbody tr:first-child td');
  const firstPrice=Number(firstCells[1].textContent!.replace(/[^0-9.]/g,''));
  const quantity=(Math.floor(950/firstPrice*1e8)/1e8).toFixed(8);
  const count=urls.length;
  const followQ='How to set buy limit on hata? How do i input each one of them?';
  const reply=await send(followQ);expect(reply.textContent).toContain('Open Spot trading');expect(reply.textContent).toContain(quantity);expect(reply.textContent).not.toContain('Example limit order prices');
  expect(reply.querySelectorAll('tbody tr')).toHaveLength(3);expect(urls.length).toBe(count);
  expect(mock.agentPlan.mock.calls).toEqual([['synthetic-ref','nekopocket-default',firstQ],['synthetic-ref','nekopocket-default',followQ]]);
  expect(mock.agentExplain.mock.calls[0]).toEqual(['synthetic-ref','nekopocket-default',followQ,{purpose:'order_instructions',hasOrder:true,quotes:[],instrument:{symbol:'BTC',currency:'MYR'}}]);
  expect(JSON.stringify(mock.agentExplain.mock.calls.map(c=>c[3]))).not.toMatch(/1900|budget|holdings|orderArtifact|Flexible portfolio/);
  const local=await send('Please align with my montly portofolio i want to distribute 4k myr total');
  expect(local.textContent).toContain('1,960.00');
  expect(mock.agentPlan.mock.calls).toHaveLength(2);
 }finally{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();}
});

it('private crash review after an older order stays in the vault, including missing-data follow-up',async()=>{
 mock.ctx={...fixture(),quotes:{},categories:[]};
 mock.connection.mockResolvedValue({source:'default',ref:'synthetic-ref',provider:null,model:'nekopocket-default'});
 mock.cloud.mockClear();mock.agentPlan.mockClear();mock.agentExplain.mockClear();
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 const host=document.body.appendChild(document.createElement('div')),root=createRoot(host);
 try{
  await act(async()=>root.render(createElement(CoachView,{compact:true})));
  async function send(q:string){
   const input=host.querySelector<HTMLTextAreaElement>('textarea[placeholder="Message Neko…"]')!;
   await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(input,q);input.dispatchEvent(new Event('input',{bubbles:true}));});
   await act(async()=>{host.querySelector<HTMLButtonElement>('button[aria-label="Send message"]')!.click();await new Promise(r=>setTimeout(r,30));});
   const replies=host.querySelectorAll('.gem-ai-prose'); return replies[replies.length-1]?.textContent??'';
  }
  expect(await send('I want to distribute a new RM4000 deposit across my portfolio')).toContain('4,000.00');
  const answer=await send('Could u check my current allocation is it good enough to survive?');
  expect(answer).toMatch(/illustrative/i);expect(answer).not.toMatch(/what amount|4,000.00|spending allocation/i);
  mock.ctx.portfolio.byAccount[0].lines[0].ok=false;
  const missing=await send('Yes my investment portofolio');
  expect(missing).toMatch(/incomplete/i);
  expect(mock.cloud).not.toHaveBeenCalled();expect(mock.agentPlan).not.toHaveBeenCalled();expect(mock.agentExplain).not.toHaveBeenCalled();
 }finally{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();}
});


it('keeps optional cloud history compact in the header without replacing the message feed or changing consent',async()=>{
 mock.ctx={...fixture(),quotes:{},categories:[]};
 mock.connection.mockResolvedValue({source:'default',ref:'synthetic-ref',provider:null,model:'nekopocket-default'});
 const scope=JSON.stringify(['synthetic-ref','nekopocket-default']);
 mock.initialMessages=[
  {id:'prior-private-user',role:'user',text:'Private question',at:1},
  {id:'prior-private-answer',role:'coach',text:'Private vault answer',at:2},
  {id:'prior-cloud-user',role:'user',text:'What is inflation?',cloudConversationRef:scope,at:3},
  {id:'prior-cloud-answer',role:'coach',text:'Prices rise. '.repeat(120),cloudConversationRef:scope,at:4},
 ];
 mock.cloud.mockClear();
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 const host=document.body.appendChild(document.createElement('div')),root=createRoot(host);
 try{
  await act(async()=>root.render(createElement(CoachView,{compact:true,initialDraft:'How do interest rates work?'})));
  await act(async()=>new Promise(r=>setTimeout(r,20)));
  const main=host.querySelector('.gem-main')!;
  const details=main.querySelector<HTMLDetailsElement>('details.gem-cloud-history')!;
  const feed=main.querySelector('.gem-scroll-wrap')!;
  const composer=main.querySelector('.gem-bottom')!;
  expect(details).not.toBeNull();
  expect([...main.children].map(e=>e.className)).toEqual(['gem-top','gem-scroll-wrap','gem-bottom']);
  expect(details.closest('.gem-top')).not.toBeNull();
  expect(feed.parentElement).toBe(main);
  expect(composer.parentElement).toBe(main);
  expect(details.open).toBe(false);
  expect(details.textContent).toContain('What is inflation?');
  expect(details.querySelector('.gem-cloud-history-preview')?.textContent).not.toContain('Private vault answer');
  await act(async()=>{details.open=true;});
  const box=details.querySelector<HTMLInputElement>('input[type=checkbox]')!;
  expect(box.checked).toBe(false);
  await act(async()=>box.click());
  expect(box.checked).toBe(true);
  const input=composer.querySelector<HTMLTextAreaElement>('textarea')!;
  await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(input,'How do inflation expectations work?');input.dispatchEvent(new Event('input',{bubbles:true}));});
  expect(box.checked).toBe(false);
  expect(mock.cloud).not.toHaveBeenCalled();
 }finally{await act(async()=>root.unmount());host.remove();mock.initialMessages=[];vi.unstubAllGlobals();}
});

it('keeps the exact extended resilience-to-retirement conversation private in the mounted chat',async()=>{
 mock.ctx={...fixture(),quotes:{},categories:[]};
 mock.connection.mockResolvedValue({source:'default',ref:'synthetic-ref',provider:null,model:'nekopocket-default'});
 mock.initialMessages=[
  {id:'public-question',role:'user',text:'If the market crashed, what survives?',at:1},
  {id:'public-answer',role:'coach',text:'Diversification and liquidity matter in a crash.',at:2},
 ];
 mock.cloud.mockClear();mock.agentPlan.mockClear();mock.agentExplain.mockClear();
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 const host=document.body.appendChild(document.createElement('div')),root=createRoot(host);
 try{
  await act(async()=>root.render(createElement(CoachView,{compact:true})));
  async function send(q:string){
   const input=host.querySelector<HTMLTextAreaElement>('textarea[placeholder="Message Neko…"]')!;
   await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(input,q);input.dispatchEvent(new Event('input',{bubbles:true}));});
   expect(host.querySelector('.gem-cloud-history')).toBeNull();
   await act(async()=>{host.querySelector<HTMLButtonElement>('button[aria-label="Send message"]')!.click();await new Promise(r=>setTimeout(r,30));});
   const replies=host.querySelectorAll('.gem-ai-prose');return replies[replies.length-1]?.textContent??'';
  }
  expect(await send('Is my overall assets good and resilience?')).toMatch(/illustrative/i);
  expect(await send('So how?')).toMatch(/what i would improve/i);
  expect(await send('Like anything to improve from my overall assets and portofolio?')).toMatch(/allocation targets/i);
  expect(await send('All is for retirement fund')).toMatch(/retirement/i);
  expect(await send('12 years')).toMatch(/12 years/i);
  mock.ctx.portfolio.byAccount[0].lines[0].ok=false;
  expect(await send('What should I do?')).toMatch(/incomplete/i);
  expect(mock.cloud).not.toHaveBeenCalled();expect(mock.agentPlan).not.toHaveBeenCalled();expect(mock.agentExplain).not.toHaveBeenCalled();
 }finally{await act(async()=>root.unmount());host.remove();mock.initialMessages=[];vi.unstubAllGlobals();}
});

describe('allocation refinement is a private continuation, not a new question',()=>{
 const anchor='I have 4k myr to invest, how to distribute?';
 function allocationFixture(){
  const ctx=fixture();
  // Synthetic account balances preserve the rounding edge case without recording private balances.
  ctx.valuation!.accounts[0].valueBase=59366.76;
  ctx.valuation!.accounts[1].valueBase=8838.38;
  return ctx;
 }
 const history=()=>[{role:'user',text:anchor},{role:'coach',text:answerVaultQuestion(anchor,allocationFixture(),now)!}];
 it.each(['Please round up/down the value','Round it off','Can you give me round numbers?','Make the amounts easier to transfer','Tolong bulatkan nominalnya'])('rounds previous amounts and preserves the total: %s',q=>{
  const r=local(q,history(),allocationFixture());
  expect(r.route.kind).toBe('local');expect(r.answer).toMatch(/2[,.]008[,.]00/);expect(r.answer).toMatch(/4[,.]000[,.]00/);
  expect(r.answer).toMatch(/1[,.]992[,.]00/);expect(r.answer).not.toMatch(/Which part/);
 });
 it('honors an explicit increment rather than treating it as new capital',()=>{
  const r=local('Round to nearest 10',history(),allocationFixture());
  expect(r.route.kind).toBe('local');expect(r.answer).toContain('2,010.00');expect(r.answer).toContain('1,990.00');expect(r.answer).toContain('4,000.00');
 });
 it('supports a concise follow-up without rounding or changing the budget',()=>{
  const r=local('Just give me the amounts',history(),allocationFixture());
  expect(r.route.kind).toBe('local');expect(r.answer).toContain('2,007.61');expect(r.answer).toContain('1,992.39');expect(r.answer).not.toContain('| Current |');
 });
 it('retains the rounded BTC contribution for entry guidance',()=>{
  const h=[...history(),{role:'user',text:'Please round up/down the value'},{role:'coach',text:'Rounded plan'}];
  const req=capitalDeploymentRequest('What buy limit should I set for BTC?',h);
  expect(req?.amount).toBe(4000);expect(deploymentMarketBudget(req!,allocationFixture())?.bitcoin).toBe(1992);
 });
 it('rounds the exact previous local plan, even if current valuations change',()=>{
  const ctx=allocationFixture();
  let artifact:CapitalAllocationArtifact|undefined;
  const answer=answerVaultQuestion(anchor,ctx,now,[],a=>{artifact=a;})!;
  expect(artifact).toBeDefined();
  const h=[{role:'user',text:anchor},{role:'coach',text:answer,source:'rules',capitalArtifact:artifact}];
  ctx.valuation!.accounts[1].valueBase=11000;
  const r=local('Please round up/down the value',h,ctx);
  expect(r.route.kind).toBe('local');expect(r.answer).toContain('2,008.00');expect(r.answer).toContain('previous');
  expect(r.answer).not.toContain('current recorded balances');
 });
 it('recovers the exact old rule-generated account table from an existing chat after upgrade',()=>{
  const ctx=allocationFixture();
  const text=answerVaultQuestion(anchor,ctx,now)!;
  const h=[{role:'user',text:anchor},{role:'coach',text,source:'rules'}];
  ctx.valuation!.accounts[1].valueBase=11000;
  expect(local('Please round up/down the value',h,ctx).answer).toContain('2,008.00');
  const cloud=[{role:'user',text:anchor},{role:'coach',text,source:'system'}];
  expect(local('Please round up/down the value',cloud,ctx).answer).toContain('3,845.00');
 });
 it('uses the actual original suggestion across a failed clarification and another retry',()=>{
  const context=allocationFixture();
  const text=answerVaultQuestion(anchor,context,now)!;
  const h=[{role:'user',text:anchor},{role:'coach',text,source:'rules'},
    {role:'user',text:'Please round up/down the value'},{role:'coach',text:'Which part are you referring to? Tell me the topic so I can pick up without guessing.',source:'system'}];
  context.valuation!.accounts[1].valueBase=11000;
  const r=local('Please round up/down the value',h,context);
  expect(r.route.kind).toBe('local');
  expect(r.answer).toMatch(/2,007\.61.*2,008\.00/);
  expect(r.answer).toMatch(/1,992\.39.*1,992\.00/);
  expect(r.answer).toContain('4,000.00');expect(r.answer).not.toContain('3,845');
 });
 it('does not use an earlier suggestion when a new plan with the same budget failed',()=>{
  const context=allocationFixture();
  const text=answerVaultQuestion(anchor,context,now)!;
  const h=[{role:'user',text:anchor},{role:'coach',text,source:'rules'},
    {role:'user',text:anchor},{role:'coach',text:'Unable to calculate',source:'system'}];
  context.valuation!.accounts[1].valueBase=11000;
  const r=local('Round the amounts',h,context);
  expect(r.answer).toContain('3,845.00');expect(r.answer).not.toContain('2,008.00');
 });
 it('keeps a verified suggestion through long active threads and repeated follow-ups',()=>{
  const context=allocationFixture();
  const text=answerVaultQuestion(anchor,context,now)!;
  const h=[{role:'user',text:anchor},{role:'coach',text,source:'rules'}];
  for(let i=0;i<16;i++)h.push({role:'user',text:'Round to nearest 10'},{role:'coach',text:'Which part are you referring to?',source:'system'});
  context.valuation!.accounts[1].valueBase=11000;
  const r=local('Just give me the amounts',h,context);
  expect(r.route.kind).toBe('local');expect(r.answer).toContain('2,010.00');expect(r.answer).toContain('1,990.00');
 });
 it.each(['Round the amounts you suggested','Round based on your suggestion','Round the values based on the previous recommendation','What should I do now?','So how?','How much for each?'])('handles a related follow-up without a generic clarification: %s',q=>{
  const r=local(q,history(),allocationFixture());expect(r.route.kind).toBe('local');expect(r.answer).toContain('4,000.00');
 });
 it('uses the rounded original BTC-only account amount for a later entry plan in migrated chats',()=>{
  const ctx=allocationFixture();
  const text=answerVaultQuestion(anchor,ctx,now)!;
  const h=[{role:'user',text:anchor},{role:'coach',text,source:'rules'},{role:'user',text:'Please round up/down the value'},{role:'coach',text:'Which part?',source:'system'}];
  ctx.valuation!.accounts[1].valueBase=11000;
  const req=capitalDeploymentRequest('What buy limit should I set for BTC?',h)!;
  expect(deploymentMarketBudget(req,ctx)?.bitcoin).toBe(1992);
  // A platform name is not sufficient evidence of asset identity.
  ctx.holdings!.find(h=>h.accountId==='b')!.symbol='ETHMYR';
  expect(deploymentMarketBudget(req,ctx)?.bitcoin).toBeNull();
 });
 it('uses only the active plan snapshot, never a cloud or unrelated reply',()=>{
  const h=[...history(),{role:'user',text:'What is my target strategy?'},{role:'coach',text:'My saved targets'}];
  expect(localVaultIntent('Round the amounts',h)).not.toBe('capitalDeployment');
 });
 it('replays the reported flow through the complete chat UI without cloud calls or consent',async()=>{
  mock.ctx={...allocationFixture(),quotes:{},categories:[]};
  mock.initialMessages=[];mock.connection.mockResolvedValue({source:'default',ref:'synthetic-ref',provider:null,model:'nekopocket-default'});
  mock.cloud.mockClear();mock.agentPlan.mockClear();mock.agentExplain.mockClear();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  const host=document.body.appendChild(document.createElement('div')),root=createRoot(host);
  try{
   await act(async()=>root.render(createElement(CoachView,{compact:true})));
   async function send(q:string){
    const input=host.querySelector<HTMLTextAreaElement>('textarea[placeholder="Message Neko…"]')!;
    await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(input,q);input.dispatchEvent(new Event('input',{bubbles:true}));});
    expect(host.querySelector('.gem-cloud-history')).toBeNull();
    await act(async()=>{host.querySelector<HTMLButtonElement>('button[aria-label="Send message"]')!.click();await new Promise(r=>setTimeout(r,30));});
    const replies=host.querySelectorAll('.gem-ai-prose');return replies[replies.length-1]?.textContent??'';
   }
   expect(await send(anchor)).toContain('2,007.61');
   mock.ctx.valuation.accounts[1].valueBase=11000;
   expect(await send('Please round up/down the value')).toContain('2,008.00');
   expect(await send('Round to nearest 10')).toContain('2,010.00');
   expect(await send('Just give me the amounts')).toContain('1,990.00');
   expect(mock.cloud).not.toHaveBeenCalled();expect(mock.agentPlan).not.toHaveBeenCalled();expect(mock.agentExplain).not.toHaveBeenCalled();
  }finally{await act(async()=>root.unmount());host.remove();mock.initialMessages=[];vi.unstubAllGlobals();}
 });
 it('does not hijack explicitly unrelated or unanchored rounding',()=>{
  for(const q of ['Round the BTC price to nearest 100','Round my electricity bill','What is rounding?','Please round up/down the value']){
   const h=q==='Please round up/down the value'?[...history(),{role:'user',text:'What did I spend on food?'}]:history();
   expect(localVaultIntent(q,h)).not.toBe('capitalDeployment');
  }
 });
 it('does not round a stale contribution after a distinct order request',()=>{
  const h=[...history(),{role:'user',text:'What buy limit should I set for BTC?'},{role:'coach',text:'Order plan'}];
  expect(localVaultIntent('Round the amounts',h)).not.toBe('capitalDeployment');
 });
 it('keeps explanation grounded in the previously shown plan even after valuations change',()=>{
  const ctx=allocationFixture();
  let artifact:CapitalAllocationArtifact|undefined;
  const text=answerVaultQuestion(anchor,ctx,now,[],a=>{artifact=a;})!;
  const h=[{role:'user',text:anchor},{role:'coach',text,source:'rules',capitalArtifact:artifact}];
  ctx.valuation!.accounts[1].valueBase=11000;
  const answer=local('Why that split?',h,ctx).answer;
  expect(answer).toContain('2,007.61');expect(answer).toContain('1,992.39');expect(answer).toMatch(/target/i);
 });
 it('does not mistake a prior BTC-only budget or a portfolio review for a contribution',()=>{
  for(const h of [first,[{role:'user',text:'What is my target strategy?'},{role:'coach',text:'Review'}],[]]){
   expect(localVaultIntent('Round the amounts',h)).not.toBe('capitalDeployment');
  }
 });
});

it('reproduces the reported overall portfolio prompt twice in the mounted chat without a cloud call',async()=>{
 mock.ctx={...fixture(),quotes:{},categories:[]};
 mock.connection.mockResolvedValue({source:'default',ref:'synthetic-ref',provider:null,model:'nekopocket-default'});
 mock.initialMessages=[{id:'old-question',role:'user',text:'Check my overall portofolio',at:1},{id:'old-error',role:'coach',text:'Which part are you referring to? Tell me the topic so I can pick up without guessing.',at:2,source:'system'}];
 mock.cloud.mockClear();mock.agentPlan.mockClear();mock.agentExplain.mockClear();
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 const host=document.body.appendChild(document.createElement('div')),root=createRoot(host);
 try{
  await act(async()=>root.render(createElement(CoachView,{compact:true})));
  for(const q of ['Check my overall portofolio','Check my overall portofolio']){
   const input=host.querySelector<HTMLTextAreaElement>('textarea[placeholder="Message Neko…"]')!;
   await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(input,q);input.dispatchEvent(new Event('input',{bubbles:true}));});
   await act(async()=>{host.querySelector<HTMLButtonElement>('button[aria-label="Send message"]')!.click();await new Promise(r=>setTimeout(r,25));});
   const replies=host.querySelectorAll('.gem-ai-prose');
   expect(replies[replies.length-1]?.textContent).toContain('58,400.00');
   expect(replies[replies.length-1]?.textContent).not.toMatch(/which part|what amount/i);
  }
  expect(mock.cloud).not.toHaveBeenCalled();expect(mock.agentPlan).not.toHaveBeenCalled();expect(mock.agentExplain).not.toHaveBeenCalled();
 }finally{await act(async()=>root.unmount());host.remove();mock.initialMessages=[];vi.unstubAllGlobals();}
});
