// Opt-in only. Disposable staging user and synthetic fixture; never reads a
// real user's vault or requests a trade. The physical request counter includes
// rejected calls, and the approved cap is stricter than the user's 40 ceiling.
import {it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {makeNekoAiClient} from '../src/services/nekoAiClient';
import {activeFinanceTask,taskForLocalAnswer,runFinancePlan,plannerText} from '../src/ai/contextualFinanceAgent';
import {validContextualLookup} from '../supabase/functions/neko-ai/contextualAgent.mjs';
import {privateFixture,NOW} from './contextual-finance-fixture';
const project='xhrggxsbugsjglsyqngx',base='https://'+project+'.supabase.co',origin='https://nekopocket-staging.pages.dev';
function http(url:string,method:string,headers:Record<string,string>,body?:unknown){
 if(!url.startsWith(base+'/'))throw Error('out-of-scope host');
 const lines=['silent','show-error','max-time = 50','url = '+JSON.stringify(url),'request = '+JSON.stringify(method),...Object.entries(headers).map(([k,v])=>'header = '+JSON.stringify(k+': '+v)),'write-out = "\\n%{http_code}"',...(body===undefined?[]:['data = '+JSON.stringify(JSON.stringify(body))])];
 const raw=execFileSync('curl',['--config','-'],{input:lines.join('\n'),encoding:'utf8',timeout:55000,maxBuffer:2_000_000});const i=raw.lastIndexOf('\n');return new Response(raw.slice(0,i),{status:Number(raw.slice(i+1)),headers:{'content-type':'application/json'}});
}
it.skipIf(process.env.NEKO_CONTEXT_LIVE_UAT!=='1')('real configured staging provider preserves contextual scope, private facts and topic transitions',async()=>{
 const config=JSON.parse(readFileSync('/tmp/neko-context-uat-credentials.json','utf8'));
 if(!/^neko-context-uat-[a-z0-9]+@example\.test$/.test(config.email)||!/^[a-f0-9-]{36}$/.test(config.id))throw Error('Synthetic staging identity required');
 const auth=http(base+'/auth/v1/token?grant_type=password','POST',{'apikey':config.key,'content-type':'application/json'},{email:config.email,password:config.password});
 expect(auth.status).toBe(200);const a=await auth.json();expect(a.user.id).toBe(config.id);expect(a.user.email).toBe(config.email);
 let calls=0;const start=Date.now();
 const client=makeNekoAiClient(async()=>a.access_token,async(url,init)=>{
  const address=String(url);
  if(address.endsWith('/chat')){if(++calls>12)throw Error('Synthetic call cap reached');}
  const headers=Object.fromEntries(new Headers(init?.headers).entries());
  const payload=init?.body?JSON.parse(String(init.body)):undefined;
  if(payload?.taskFrame)expect(Object.keys(payload.taskFrame).sort()).toEqual(['period','scope','task','v']);
  if(payload)expect(JSON.stringify(payload)).not.toMatch(/60000|90000|30000|Example fund|Synthetic portfolio|NEKO_CONTEXT_UAT|accountId/);
  const r=http(address,init?.method??'GET',{...headers,origin},payload);
  if(!r.ok)console.log(JSON.stringify({request:calls,status:r.status,error:(await r.clone().json().catch(()=>({}))).error}));
  return r;
 },{url:base+'/functions/v1/neko-ai',publishableKey:config.key});
 const c=await client.connection();expect(c.source).toBe('default');expect(c.ref).toBeTruthy();expect(c.model).toBeTruthy();
 if(process.env.NEKO_CONTEXT_HORIZON==='1'){
  const frame={v:1,task:'portfolio_recommendations',scope:'combined',period:'current'} as const;
  const hist=[{role:'coach',source:'rules',text:'Synthetic retirement review',financeTask:{frame,goal:'retirement'}}];
  const q='About 15 years away';
  const reply=await client.contextualPlan(c.ref!,c.model!,plannerText(q),frame);
  const parsed=validContextualLookup(reply.lookup);
  const result=runFinancePlan(parsed?.args,q,hist,privateFixture(),NOW);
  console.log(JSON.stringify({call:calls,q,providerPlan:parsed?.args,executed:result.kind==='local'?result.state:result.kind}));
  expect(result.kind).toBe('local');if(result.kind==='local'){expect(result.state.goal).toBe('retirement');expect(result.state.years).toBe(15);expect(result.state.frame.scope).toBe('combined');}
  expect(calls).toBe(1);return;
 }
 if(process.env.NEKO_CONTEXT_RECHECK==='1'){
  const checks=[
   {q:'All of this is for retirement',prior:{v:1,task:'portfolio_recommendations',scope:'combined',period:'current'},expected:'portfolio_recommendations',scope:'combined',goal:'retirement'},
   {q:'Now exclude the emergency reserve from the total',prior:{v:1,task:'portfolio_resilience',scope:'combined',period:'current'},expected:'portfolio_overview',scope:'investments',match:/60,000.00/},
   {q:'Tambahkan dana darurat juga ke totalnya',prior:{v:1,task:'portfolio_overview',scope:'investments',period:'current'},expected:'portfolio_overview',scope:'combined',match:/90[.,]000[.,]00/},
  ] as const;
  const failed:string[]=[];
  for(const row of checks){
   const history=[{role:'coach',source:'rules',text:'Synthetic verified task',financeTask:{frame:row.prior}}] as const;
   const r=await client.contextualPlan(c.ref!,c.model!,plannerText(row.q),activeFinanceTask(history)?.frame??null);
   const selected=validContextualLookup(r.lookup);const actual=runFinancePlan(selected?.args,row.q,history,privateFixture(),NOW);
   const ok=actual.kind==='local'&&actual.state.frame.task===row.expected&&actual.state.frame.scope===row.scope&&(!('goal' in row)||actual.state.goal===row.goal)&&(!('match' in row)||row.match.test(actual.text));
   console.log(JSON.stringify({call:calls,question:row.q,providerPlan:selected?.args,executed:actual.kind==='local'?actual.state:actual.kind,passed:ok}));
   if(!ok)failed.push(row.q);
  }
  console.log(JSON.stringify({recheckCalls:calls,failures:failed}));expect(failed).toEqual([]);return;
 }
 const q='Check my overall portofolio';
 let h:any[]=[{role:'user',text:q},{role:'coach',source:'rules',text:'Synthetic portfolio review',financeTask:taskForLocalAnswer(q,[],'portfolioOverview')}];
 const checks:{q:string;tasks:string[];scope?:string;period?:string;local?:RegExp;stateGoal?:string}[]=[
  {q:'Include the emergency reserve',tasks:['portfolio_overview','portfolio_value'],scope:'combined',local:/90,000.00/},
  {q:'Can you also count my safety fund in the total?',tasks:['portfolio_overview','portfolio_value'],scope:'combined',local:/90,000.00/},
  {q:'What should I improve?',tasks:['portfolio_recommendations'],scope:'combined',local:/30,000.00/},
  {q:'All of this is for retirement',tasks:['portfolio_recommendations'],scope:'combined',stateGoal:'retirement'},
  {q:'How resilient is it against a crash?',tasks:['portfolio_resilience'],scope:'combined',local:/scenario|illustrative/i},
  {q:'Now exclude the emergency reserve from the total',tasks:['portfolio_overview','portfolio_value'],scope:'investments',local:/60,000.00/},
  {q:'What did I spend last month?',tasks:['spend_total'],scope:'none',period:'last_month',local:/recorded|spend|expenses/i},
  {q:'What was my smallest spending day in that period?',tasks:['spend_lowest_day'],scope:'none',period:'last_month',local:/recorded|spend|expenses/i},
  {q:'What is the difference between market and limit orders in general?',tasks:['order_compare','education'],scope:'none'},
 ];
 const errors:string[]=[];
 for(const row of checks){
  const before=activeFinanceTask(h),t=Date.now();
  try{
   const reply=await client.contextualPlan(c.ref!,c.model!,plannerText(row.q),before?.frame??null);
   const lookup=validContextualLookup(reply.lookup);if(!lookup)throw Error('Malformed planner output');
   const p=lookup.args,run=runFinancePlan(p,row.q,h,privateFixture(),NOW);
   let valid=row.tasks.includes(p.task)&&(!row.scope||p.scope===row.scope)&&(!row.period||p.period===row.period)&&(!row.local||run.kind==='local'&&row.local.test(run.text))&&(!row.stateGoal||run.kind==='local'&&run.state.goal===row.stateGoal)&&run.kind!=='clarify';
   console.log(JSON.stringify({call:calls,q:row.q,prior:before?.frame,plan:p,outcome:run.kind,passed:valid,ms:Date.now()-t}));
   if(!valid)errors.push(row.q);
   // Keep independent downstream checks anchored to expected scope even if
   // a model fails. An error must never silently change the verified state.
   if(valid&&run.kind==='local')h.push({role:'user',text:row.q},{role:'coach',source:'rules',text:run.text,financeTask:run.state,capitalArtifact:run.capitalArtifact});
   else if(valid&&(run.kind==='market'||run.kind==='education'))h.push({role:'user',text:row.q},{role:'coach',source:'rules',text:'Verified task',financeTask:run.state});
  }catch(e){console.log(JSON.stringify({call:calls,q:row.q,error:e instanceof Error?e.message:'unavailable',ms:Date.now()-t}));errors.push(row.q);if(calls===1)break;}
 }
 const contexts=[
  {q:'Please round that suggested deposit to the nearest 10',frame:{v:1,task:'capital_distribution',scope:'none',period:'current'} as const,expected:'capital_refine'},
  {q:'How to input each limit order in Hata?',frame:{v:1,task:'market_entry',scope:'none',period:'current'} as const,expected:'order_instructions'},
 ];
 if(calls>1)for(const row of contexts){
  try{const r=await client.contextualPlan(c.ref!,c.model!,plannerText(row.q),row.frame);const p=validContextualLookup(r.lookup)?.args;const ok=p?.task===row.expected;console.log(JSON.stringify({call:calls,q:row.q,plan:p,passed:ok}));if(!ok)errors.push(row.q);}
  catch(e){errors.push(row.q);console.log(JSON.stringify({call:calls,q:row.q,error:e instanceof Error?e.message:'unavailable'}));}
 }
 console.log(JSON.stringify({calls,elapsedMs:Date.now()-start,failures:errors}));
 expect(errors).toEqual([]);
},600000);
