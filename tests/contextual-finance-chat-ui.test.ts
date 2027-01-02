// @vitest-environment happy-dom
import {it,expect,vi} from 'vitest';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {CoachView} from '../src/views/CoachView';
import {NekoAiProviderError,NekoAiQuotaError} from '../src/services/nekoAiClient';
import {privateFixture} from './contextual-finance-fixture';
const mock=vi.hoisted(()=>({ctx:null as any,connection:vi.fn(),plan:vi.fn(),cloud:vi.fn(),natural:vi.fn(),messages:[] as any[],seq:0,thread:'synthetic-thread',subject:'synthetic-owner'}));
vi.mock('../src/auth/AuthProvider',()=>({useOptionalAuthStore:()=>({user:{id:mock.subject}})}));
vi.mock('../src/services/nekoAiClient',async original=>({...await original<typeof import('../src/services/nekoAiClient')>(),privateNekoAi:true,hybridNekoAgent:true,contextualNekoAgent:true,naturalNekoAi:true,nekoAiClient:{connection:mock.connection,chat:mock.cloud,contextualPlan:mock.plan,naturalAnswer:mock.natural,models:vi.fn()}}));
vi.mock('../src/hooks/useLiveData',()=>({useLiveData:()=>mock.ctx??{quotes:{},portfolio:null,valuation:null,fx:null}}));
vi.mock('../src/store/store',async()=>{const {useState}=await import('react');return {useVaultStore:()=>{
 const [messages,setMessages]=useState<any[]>(mock.messages),[pending,setPending]=useState<string[]>([]),[,refresh]=useState(0);
 return {vault:mock.ctx,categories:[],coachMessages:messages,activeCoachThread:mock.thread,coachThreads:[],coachPendingThreads:pending,entitlements:new Set(['llm-coach']),llmConfig:null,
 setPrefs:(patch:any)=>{mock.ctx={...mock.ctx,prefs:{...mock.ctx.prefs,...patch}};refresh(n=>n+1);},addCoachThread:()=>{mock.thread='synthetic-new-'+(++mock.seq);setMessages([]);refresh(n=>n+1);return mock.thread;},markCoachPending:()=>setPending([mock.thread]),clearCoachPending:()=>setPending([]),pushCoachMessageTo:(_id:string,message:any)=>setMessages(current=>[...current,{id:'synthetic-'+(++mock.seq),...message}])};
 }}});
it('runs the real mounted UI: overview, reserve inclusion, advice, new spending topic; no private values leave the vault',async()=>{
 mock.ctx={...privateFixture(),quotes:{},categories:[]};
 mock.connection.mockResolvedValue({source:'default',ref:'fixture-ref',provider:null,model:'nekopocket-default'});
 mock.cloud.mockRejectedValue(new Error('No ungrounded cloud reply should be requested.'));
 mock.plan.mockImplementation(async(_ref,_model,q)=>{
  const common={period:'current',language:'en',presentation:'brief'};
  if(q==='Include the emergency reserve')return {lookup:{name:'plan_finance_turn',args:{...common,task:'portfolio_overview',scope:'combined',transition:'revise'}}};
  if(q==='What should I improve?')return {lookup:{name:'plan_finance_turn',args:{...common,task:'portfolio_recommendations',scope:'combined',transition:'continue',presentation:'recommendations'}}};
  throw Error('unexpected semantic request '+q);
 });
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 const host=document.body.appendChild(document.createElement('div')),root=createRoot(host);
 try{
  await act(async()=>{root.render(createElement(CoachView,{compact:true}));await new Promise(r=>setTimeout(r,20));});
  async function send(q:string){
   const input=host.querySelector<HTMLTextAreaElement>('textarea[placeholder="Message Neko…"]')!;
   await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(input,q);input.dispatchEvent(new Event('input',{bubbles:true}));});
   await act(async()=>{host.querySelector<HTMLButtonElement>('button[aria-label="Send message"]')!.click();await new Promise(r=>setTimeout(r,25));});
   const replies=host.querySelectorAll('.gem-ai-prose');return replies[replies.length-1]?.textContent??'';
  }
  expect(await send('Check my overall portofolio')).toContain('60,000.00');
  expect(await send('Include the emergency reserve')).toContain('90,000.00');
  expect(await send('What should I improve?')).toContain('30,000.00');
  expect(await send('How much did I spend last month?')).toMatch(/recorded|spend|expenses/i);
  expect(mock.plan.mock.calls[0][3]).toEqual({v:1,task:'portfolio_overview',scope:'investments',period:'current'});
  expect(mock.plan.mock.calls[1][3].scope).toBe('combined');
  expect(JSON.stringify(mock.plan.mock.calls)).not.toMatch(/60,000|90,000|30000|60000|Example fund|Synthetic portfolio/);
  expect(mock.cloud).not.toHaveBeenCalled();
 }finally{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();}
});
it('invalidates an outstanding semantic response if the vault is locked and reopened before the provider returns',async()=>{
 mock.ctx={...privateFixture(),quotes:{},categories:[]};
 mock.messages=[];mock.connection.mockResolvedValue({source:'default',ref:'fixture-ref',provider:null,model:'nekopocket-default'});
 mock.plan.mockClear();
 let finish:(value:any)=>void=()=>{};
 mock.plan.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 const host=document.body.appendChild(document.createElement('div')),root=createRoot(host);
 try{
  await act(async()=>{root.render(createElement(CoachView,{compact:true}));await new Promise(r=>setTimeout(r,15));});
  async function send(q:string){
   const input=host.querySelector<HTMLTextAreaElement>('textarea[placeholder="Message Neko…"]')!;
   await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(input,q);input.dispatchEvent(new Event('input',{bubbles:true}));});
   await act(async()=>{host.querySelector<HTMLButtonElement>('button[aria-label="Send message"]')!.click();await new Promise(r=>setTimeout(r,10));});
  }
  await send('Check my overall portofolio');await send('Include the emergency reserve');expect(mock.plan).toHaveBeenCalledTimes(1);
  await act(async()=>{mock.ctx=null;root.render(createElement(CoachView,{compact:true}));});
  await act(async()=>{mock.ctx={...privateFixture(),quotes:{},categories:[]};root.render(createElement(CoachView,{compact:true}));});
  await act(async()=>{finish({lookup:{name:'plan_finance_turn',args:{task:'portfolio_overview',scope:'combined',period:'current',transition:'revise',presentation:'brief',language:'en'}}});await new Promise(r=>setTimeout(r,20));});
  expect(host.textContent).not.toContain('90,000.00');
 }finally{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();}
});

it('opt-in Natural AI lets the model write each answer from verified context and remembers retirement without replaying a script',async()=>{
 mock.ctx={...privateFixture(),quotes:{},categories:[]};mock.messages=[];
 mock.connection.mockResolvedValue({source:'default',ref:'fixture-ref',provider:null,model:'nekopocket-default'});
 mock.natural.mockReset();mock.plan.mockReset();
 mock.plan.mockImplementation(async(_ref,_model,q)=>{
   const task=q==='Include the emergency reserve'?'portfolio_overview':'portfolio_recommendations';
   return {lookup:{name:'plan_finance_turn',args:{task,scope:'combined',period:'current',transition:'revise',presentation:'brief',language:'en'}}};
 });
 mock.natural.mockImplementation(async(_ref,_model,q,e)=>{
   expect(JSON.stringify(e)).not.toMatch(/Example|reserve-account|localNames/);
   if(q==='Check my overall portofolio')return {reply:'Your investment balance is [[investment_total]]. Let’s look at how it is invested.'};
   if(q==='Include the emergency reserve')return {reply:'Including that reserve brings it to [[combined_total]].'};
   if(q==='Give me feedback based on all my portofolio')return {reply:'Liquidity and concentration are the two things I would review. Your reserve is [[reserve_total]].'};
   if(q==='Overall my portifolio is for my retirement'){expect(e.goal).toBe('retirement');return {reply:'That changes my perspective: focus on long-term purchasing power and protecting near-term cash, including your [[reserve_liquid]] marked liquid.'};}
   throw Error('unexpected question '+q);
 });
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 const host=document.body.appendChild(document.createElement('div')),root=createRoot(host);
 try{
  await act(async()=>{root.render(createElement(CoachView,{compact:true}));await new Promise(r=>setTimeout(r,20));});
  expect(host.querySelector('input[aria-label="Enable Natural AI for this chat"]')).toBeNull();
  const allow=host.querySelector<HTMLButtonElement>('button[aria-label="Allow personalized AI"]')!;
  expect(allow).toBeTruthy();
  expect(mock.natural).toHaveBeenCalledTimes(0);
  await act(async()=>allow.click());
  expect(host.querySelector('button[aria-label="Allow personalized AI"]')).toBeNull();
  async function send(q:string){
   const input=host.querySelector<HTMLTextAreaElement>('textarea[placeholder="Message Neko…"]')!;
   await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(input,q);input.dispatchEvent(new Event('input',{bubbles:true}));});
   await act(async()=>{host.querySelector<HTMLButtonElement>('button[aria-label="Send message"]')!.click();await new Promise(r=>setTimeout(r,40));});
   const replies=host.querySelectorAll('.gem-ai-prose');return replies[replies.length-1]?.textContent??'';
  }
  expect(await send('Check my overall portofolio')).toContain('Let’s look at how it is invested.');
  expect(await send('Include the emergency reserve')).toContain('90,000.00');
  expect(await send('Give me feedback based on all my portofolio')).toContain('Liquidity and concentration');
  expect(await send('Overall my portifolio is for my retirement')).toContain('That changes my perspective');
  expect(mock.natural).toHaveBeenCalledTimes(4);
  await act(async()=>{host.querySelector<HTMLButtonElement>('button[aria-label="AI privacy settings"]')!.click();});
  await act(async()=>{host.querySelector<HTMLButtonElement>('button[aria-label="Keep financial summaries private"]')!.click();});
  expect(await send('Check my overall portofolio')).toContain('60,000.00');
  expect(mock.natural).toHaveBeenCalledTimes(4);
  expect(host.querySelector('button[aria-label="Allow personalized AI"]')).toBeNull();
 }finally{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();}
});
it('repairs one ungrounded natural reply, and disabling consent prevents further summary calls',async()=>{
 mock.ctx={...privateFixture(),quotes:{},categories:[]};mock.messages=[];
 mock.connection.mockResolvedValue({source:'default',ref:'fixture-ref',provider:null,model:'nekopocket-default'});
 mock.plan.mockClear();mock.natural.mockReset();
 mock.natural.mockResolvedValueOnce({reply:'Your investments total [[investment_total]].'});
 mock.natural.mockResolvedValueOnce({reply:'Can you share more about your current portfolio and the main asset types you hold?'});
 mock.natural.mockResolvedValueOnce({reply:'For retirement, your equity exposure of [[exposure_equity_pct]] makes your time horizon important.'});
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 const host=document.body.appendChild(document.createElement('div')),root=createRoot(host);
 try{
  await act(async()=>{root.render(createElement(CoachView,{compact:true}));await new Promise(r=>setTimeout(r,20));});
  await act(async()=>host.querySelector<HTMLButtonElement>('button[aria-label="Allow personalized AI"]')!.click());
  async function send(q:string){
   const input=host.querySelector<HTMLTextAreaElement>('textarea[placeholder="Message Neko…"]')!;
   await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(input,q);input.dispatchEvent(new Event('input',{bubbles:true}));});
   await act(async()=>{host.querySelector<HTMLButtonElement>('button[aria-label="Send message"]')!.click();await new Promise(r=>setTimeout(r,35));});
   const replies=host.querySelectorAll('.gem-ai-prose');return replies[replies.length-1]?.textContent??'';
  }
  await send('Check my overall portfolio');
  const reply=await send('My portfolio is for retirement');
  expect(reply).toContain('your equity exposure');
  expect(reply).not.toContain('share more about');
  expect(mock.natural.mock.calls).toHaveLength(3);
  expect(mock.natural.mock.calls[2][5]).toBe(true);
  mock.natural.mockRejectedValueOnce(new NekoAiProviderError('provider_response_invalid'));
  mock.natural.mockResolvedValueOnce({reply:'Your verified investment total is [[investment_total]].'});
  expect(await send('Check my overall portfolio')).toContain('Your verified investment total');
  expect(mock.natural.mock.calls).toHaveLength(5);
  expect(mock.natural.mock.calls[4][5]).toBe(true);
  mock.natural.mockRejectedValueOnce(new NekoAiQuotaError());
  expect(await send('Check my overall portfolio')).toContain('Showing the on-device calculation instead');
  expect(mock.natural.mock.calls).toHaveLength(6);
  await act(async()=>host.querySelector<HTMLButtonElement>('button[aria-label="AI privacy settings"]')!.click());
  await act(async()=>host.querySelector<HTMLButtonElement>('button[aria-label="Keep financial summaries private"]')!.click());
  await send('Check my overall portfolio');
  expect(mock.natural.mock.calls).toHaveLength(6);
 }finally{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();}
});

it('one-time explicit permission persists in encrypted preferences, applies automatically to new chats and reloads, but never new accounts or provider connections',async()=>{
 mock.ctx={...privateFixture(),quotes:{},categories:[]};mock.messages=[];mock.thread='consent-original';mock.subject='synthetic-owner';
 mock.connection.mockResolvedValue({source:'default',ref:'fixture-ref',provider:null,model:'nekopocket-default'});
 mock.natural.mockReset();mock.natural.mockResolvedValue({reply:'Your investment balance is [[investment_total]]. Natural response.'});
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 const host=document.body.appendChild(document.createElement('div'));let root=createRoot(host);
 async function mount(){await act(async()=>{root.render(createElement(CoachView,{compact:true}));await new Promise(r=>setTimeout(r,20));});}
 async function send(){
  const input=host.querySelector<HTMLTextAreaElement>('textarea[placeholder="Message Neko…"]')!;
  await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(input,'Check my overall portfolio');input.dispatchEvent(new Event('input',{bubbles:true}));});
  await act(async()=>{host.querySelector<HTMLButtonElement>('button[aria-label="Send message"]')!.click();await new Promise(r=>setTimeout(r,30));});
 }
 try{
  await mount();await send();expect(mock.natural).not.toHaveBeenCalled();
  await act(async()=>host.querySelector<HTMLButtonElement>('button[aria-label="Allow personalized AI"]')!.click());
  expect(mock.ctx.prefs.naturalAiContextConsent).toMatchObject({v:1,subject:'synthetic-owner',decision:'allow'});
  await send();expect(mock.natural).toHaveBeenCalledTimes(1);
  await act(async()=>host.querySelector<HTMLButtonElement>('button[aria-label="New chat"]')!.click());
  expect(host.querySelector('button[aria-label="Allow personalized AI"]')).toBeNull();
  await send();expect(mock.natural).toHaveBeenCalledTimes(2);
  await act(async()=>root.unmount());root=createRoot(host);await mount();
  expect(host.querySelector('button[aria-label="Allow personalized AI"]')).toBeNull();
  await send();expect(mock.natural).toHaveBeenCalledTimes(3);
  mock.thread='';await mount();await send();expect(mock.natural).toHaveBeenCalledTimes(4);
  mock.connection.mockResolvedValue({source:'default',ref:'different-ref',provider:null,model:'nekopocket-default'});
  await act(async()=>{window.dispatchEvent(new Event('neko-ai-config-changed'));await new Promise(r=>setTimeout(r,20));});
  expect(host.querySelector('button[aria-label="Allow personalized AI"]')).toBeTruthy();
  await send();expect(mock.natural).toHaveBeenCalledTimes(4);
  mock.subject='synthetic-other';await mount();
  expect(host.querySelector('button[aria-label="Allow personalized AI"]')).toBeTruthy();
  await send();expect(mock.natural).toHaveBeenCalledTimes(4);
 }finally{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();mock.thread='synthetic-thread';mock.subject='synthetic-owner';}
});

it('evaluates recorded spending naturally and keeps useful assessment if the provider fails',async()=>{
 const now=Date.now(),date=new Date(now),start=new Date(date.getFullYear(),date.getMonth(),1).getTime();
 mock.ctx={...privateFixture(),quotes:{},categories:[],expenses:[{timestamp:start,baseAmount:123.45,baseCurrency:'MYR',originalCurrency:'MYR',originalAmount:123.45,category:'Food',merchant:'Private merchant'}]};mock.messages=[];
 mock.connection.mockResolvedValue({source:'default',ref:'fixture-ref',provider:null,model:'nekopocket-default'});
 mock.plan.mockReset();mock.natural.mockReset();
 mock.natural.mockImplementationOnce(async(_r,_m,_q,e)=>{expect(e.frame.task).toBe('spend_review');expect(e.facts.spend_total).toBe(123.45);expect(e.facts.spend_days_elapsed).toBe(date.getDate());expect(JSON.stringify(e)).not.toContain('Private merchant');return {reply:'You have spent [[spend_total]] so far. Without a comparable budget, it is too early to call your spending healthy.'};});
 mock.natural.mockRejectedValueOnce(new NekoAiProviderError('provider_response_invalid'));
 mock.natural.mockRejectedValueOnce(new NekoAiProviderError('provider_response_invalid'));
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 const host=document.body.appendChild(document.createElement('div')),root=createRoot(host);
 try{
  await act(async()=>{root.render(createElement(CoachView,{compact:true}));await new Promise(r=>setTimeout(r,20));});
  await act(async()=>host.querySelector<HTMLButtonElement>('button[aria-label="Allow personalized AI"]')!.click());
  async function send(){
   const input=host.querySelector<HTMLTextAreaElement>('textarea[placeholder="Message Neko…"]')!;
   await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(input,'Is this month spend good?');input.dispatchEvent(new Event('input',{bubbles:true}));});
   await act(async()=>{host.querySelector<HTMLButtonElement>('button[aria-label="Send message"]')!.click();await new Promise(r=>setTimeout(r,35));});
   const replies=host.querySelectorAll('.gem-ai-prose');return replies[replies.length-1]?.textContent??'';
  }
  expect(await send()).toContain('Without a comparable budget');
  const fallback=await send();
  expect(fallback).toContain('123.45');expect(fallback).toMatch(/not enough|too early/);expect(fallback).toContain('upcoming bills');
  expect(mock.natural).toHaveBeenCalledTimes(3);
  expect(mock.plan).not.toHaveBeenCalled();
 }finally{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();}
});
