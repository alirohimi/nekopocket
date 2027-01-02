// Disposable synthetic staging identities only; live provider calls are opt-in.
import {it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {makeNekoAiClient,NekoAiProviderError} from '../src/services/nekoAiClient';
import {activeFinanceTask,runFinancePlan,plannerText} from '../src/ai/contextualFinanceAgent';
import {validContextualLookup} from '../supabase/functions/neko-ai/contextualAgent.mjs';
import {buildNaturalFinanceEvidence,transportNaturalEvidence,renderNaturalFinanceReply} from '../src/ai/naturalFinance';
import {privateFixture,NOW} from './contextual-finance-fixture';
const base='https://xhrggxsbugsjglsyqngx.supabase.co',origin='https://nekopocket-staging.pages.dev';
function http(url:string,method:string,headers:Record<string,string>,body?:unknown){
 if(!url.startsWith(base+'/'))throw Error('Staging host required');
 const lines=['silent','show-error','max-time = 50','url = '+JSON.stringify(url),'request = '+JSON.stringify(method),...Object.entries(headers).map(([k,v])=>'header = '+JSON.stringify(k+': '+v)),'write-out = "\\n%{http_code}"',...(body===undefined?[]:['data = '+JSON.stringify(JSON.stringify(body))])];
 const raw=execFileSync('curl',['--config','-'],{input:lines.join('\n'),encoding:'utf8',timeout:55000,maxBuffer:2_000_000});const i=raw.lastIndexOf('\n');return new Response(raw.slice(0,i),{status:Number(raw.slice(i+1)),headers:{'content-type':'application/json'}});
}
it.skipIf(process.env.NEKO_NATURAL_LIVE_UAT!=='1')('real configured LLM authors grounded natural answers to the reported conversation and holdouts',async()=>{
 const cfg=JSON.parse(readFileSync('/tmp/neko-natural-uat-credentials.json','utf8'));
 expect(cfg.email).toBe('neko-natural-uat-20270102@example.test');
 const auth=http(base+'/auth/v1/token?grant_type=password','POST',{'apikey':cfg.key,'content-type':'application/json'},{email:cfg.email,password:cfg.password});
 expect(auth.status).toBe(200);const a=await auth.json();expect(a.user.id).toBe(cfg.id);
 let calls=0;const max=Number(process.env.NEKO_NATURAL_MAX_CALLS??'10');
 const client=makeNekoAiClient(async()=>a.access_token,async(url,init)=>{
  const addr=String(url),payload=init?.body?JSON.parse(String(init.body)):undefined;
  if(addr.endsWith('/chat')&&++calls>max)throw Error('synthetic call ceiling reached');
  if(payload?.naturalEvidence){expect(payload.financeContextPolicy).toBe('explicit-finance-summary-v1');expect(JSON.stringify(payload)).not.toMatch(/Example fund|Example exchange|reserve-account|rawVault|localNames|accountId/);}
  else if(payload)expect(JSON.stringify(payload)).not.toMatch(/60000|90000|30000|Example fund/);
  const r=http(addr,init?.method??'GET',{...Object.fromEntries(new Headers(init?.headers).entries()),origin},payload);
  if(!r.ok)console.log(JSON.stringify({call:calls,status:r.status,error:(await r.clone().json().catch(()=>({}))).error}));
  return r;
 },{url:base+'/functions/v1/neko-ai',publishableKey:cfg.key});
 const c=await client.connection();expect(c.source).toBe('default');expect(c.ref).toBeTruthy();expect(c.model).toBeTruthy();
 const checks=[
 {q:'Check my overall portofolio',task:'portfolio_overview',scope:'investments',transition:'new',must:/60,000/},
 {q:'Include the emergency reserve',task:'portfolio_overview',scope:'combined',transition:'revise',must:/90,000/},
 {q:'Give me feedback based on all my portofolio',task:'portfolio_recommendations',scope:'combined',transition:'continue',must:/risk|cash|reserve|liquid|allocation|diversif/i},
 {q:'Overall my portifolio is for my retirement',task:'portfolio_recommendations',scope:'combined',transition:'revise',must:/retire|long.term|horizon|pension/i,goal:'retirement'},
 {q:'About 15 years away',task:'portfolio_recommendations',scope:'combined',transition:'revise',must:/15|fifteen|horizon|retire|long.term/i,goal:'retirement',years:15},
 {q:'Kalau aku mau melihat total aset tanpa dana darurat?',task:'portfolio_overview',scope:'investments',transition:'revise',must:/60[,\.]/},
 ] as const;
 const h:any[]=[];const fails:string[]=[];let previous='';
 const finalMode=process.env.NEKO_NATURAL_FINAL==='1';
 const synthetic=privateFixture();
 if(finalMode){synthetic.emergency!.targetOverrideBase=12000;const reserve=synthetic.portfolio!.byAccount.find(a=>a.account.id==='d')!;reserve.lines[0].holding.assetClass='etf';reserve.lines[0].holding.symbol='BND';}
 const recheck=process.env.NEKO_NATURAL_TARGETED==='1';
 if(recheck)h.push({role:'user',text:checks[0].q},{role:'coach',source:'llm',text:'Verified local investment overview',financeTask:{frame:{v:1,task:'portfolio_overview',scope:'investments',period:'current'}}});
 for(const row of (recheck?checks.slice(1,4):finalMode&&process.env.NEKO_NATURAL_ALL!=='1'?checks.slice(0,4):checks)){
  try{
   const prior=activeFinanceTask(h);
   let p:any={task:row.task,scope:row.scope,period:'current',transition:row.transition,presentation:'brief',language:row.q.startsWith('Kalau')?'id':'en'};
   if(!recheck&&(!finalMode||process.env.NEKO_NATURAL_ALL==='1')&&(row.q==='Include the emergency reserve'||row.q==='Overall my portifolio is for my retirement')){
    const response=await client.contextualPlan(c.ref!,c.model!,plannerText(row.q),prior?.frame??null);const lookup=validContextualLookup(response.lookup);
    expect(lookup).toBeTruthy();p=lookup!.args;
   }
   const result=runFinancePlan(p,row.q,h,synthetic,NOW);expect(result.kind).toBe('local');if(result.kind!=='local')throw Error('local calculation failed');
   if('goal' in row)expect(result.state.goal).toBe(row.goal);
   if('years' in row)expect(result.state.years).toBe(row.years);
   expect(result.state.frame.scope).toBe(row.scope);
   const e=buildNaturalFinanceEvidence(result.state,synthetic,NOW,result.capitalArtifact)!;
   const transported=transportNaturalEvidence(e)!;
   let ans:{reply?:string}={},rendered:string|null=null,repaired=false;
   try{ans=await client.naturalAnswer(c.ref!,c.model!,row.q,transported,true);rendered=renderNaturalFinanceReply(ans.reply,e);}catch(error){if(!(error instanceof NekoAiProviderError&&error.code==='provider_response_invalid'))throw error;}
   if(!rendered&&calls<max){repaired=true;ans=await client.naturalAnswer(c.ref!,c.model!,row.q,transported,true,true);rendered=renderNaturalFinanceReply(ans.reply,e);}
   const pass=!!rendered&&row.must.test(rendered)&&rendered!==previous&&!(finalMode&&row.task==='portfolio_recommendations'&&(/\b(?:your (?:reserve|emergency fund) is below (?:your )?target|30,000(?:\.00)? in liquid|MYR\s*30,000(?:\.00)? (?:is|marked) liquid)\b/i.test(rendered)));
   console.log(JSON.stringify({q:row.q,calls,scope:result.state.frame.scope,goal:result.state.goal,years:result.state.years,raw:ans.reply,rendered,repaired,pass}));
   if(!pass)fails.push(row.q);
   if(rendered)previous=rendered;
   h.push({role:'user',text:row.q},{role:'coach',source:'llm',text:rendered??result.text,financeTask:result.state,capitalArtifact:result.capitalArtifact});
  }catch(e){console.log(JSON.stringify({q:row.q,calls,error:e instanceof Error?e.message:'error'}));fails.push(row.q);if(calls>=max||calls===1)break;}
 }
 console.log(JSON.stringify({calls,fails}));expect(fails).toEqual([]);
},600000);
