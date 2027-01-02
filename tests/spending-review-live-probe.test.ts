// Optional live synthetic staging UAT, no user data or production endpoint.
import {it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {makeNekoAiClient,NekoAiProviderError} from '../src/services/nekoAiClient';
import {privateFixture} from './contextual-finance-fixture';
import {runFinancePlan} from '../src/ai/contextualFinanceAgent';
import {buildNaturalFinanceEvidence,transportNaturalEvidence,renderNaturalFinanceReply} from '../src/ai/naturalFinance';
const base='https://xhrggxsbugsjglsyqngx.supabase.co';
function http(url:string,method:string,headers:Record<string,string>,body?:unknown){
 if(!url.startsWith(base+'/'))throw Error('staging only');
 const config=['silent','show-error','max-time = 50','url = '+JSON.stringify(url),'request = '+JSON.stringify(method),...Object.entries(headers).map(([k,v])=>'header = '+JSON.stringify(k+': '+v)),'write-out = "\\n%{http_code}"',...(body===undefined?[]:['data = '+JSON.stringify(JSON.stringify(body))])];
 const raw=execFileSync('curl',['--config','-'],{input:config.join('\n'),encoding:'utf8',timeout:55000,maxBuffer:2_000_000});const i=raw.lastIndexOf('\n');return new Response(Number(raw.slice(i+1))===204?null:raw.slice(0,i),{status:Number(raw.slice(i+1)),headers:{'content-type':'application/json'}});
}
it.skipIf(process.env.NEKO_SPEND_LIVE_UAT!=='1')('real provider gives grounded comparative feedback for an invented monthly spending scenario',async()=>{
 const cfg=JSON.parse(readFileSync('/tmp/neko-spend-uat.json','utf8'));expect(cfg.email).toMatch(/^neko-spend-uat-[a-f0-9]+@example\.test$/);
 const auth=await http(base+'/auth/v1/token?grant_type=password','POST',{'apikey':cfg.key,'content-type':'application/json'},{email:cfg.email,password:cfg.password}).json();
 expect(auth.user?.id).toBe(cfg.id);
 let calls=0;
 const headers={'apikey':cfg.key,'authorization':'Bearer '+auth.access_token,'content-type':'application/json'};
 try{
 const client=makeNekoAiClient(async()=>auth.access_token,async(url,init)=>{
   const payload=init?.body?JSON.parse(String(init.body)):undefined;
   if(String(url).endsWith('/chat')&&++calls>2)throw Error('call budget exhausted');
   if(payload?.naturalEvidence)expect(JSON.stringify(payload)).not.toMatch(/Synthetic merchant|Private category|Example fund|localNames|accountId/);
   const r=http(String(url),init?.method??'GET',{...Object.fromEntries(new Headers(init?.headers).entries()),origin:'https://nekopocket-staging.pages.dev'},payload);
   if(!r.ok)console.log(JSON.stringify({status:r.status,error:(await r.clone().json()).error}));
   return r;
 },{url:base+'/functions/v1/neko-ai',publishableKey:cfg.key});
 const conn=await client.connection();expect(conn.ref).toBeTruthy();expect(conn.model).toBeTruthy();
 const ctx=privateFixture(),now=new Date(2027,0,2,17).getTime();
 const row=(date:Date,amount:number)=>({timestamp:date.getTime(),baseCurrency:'MYR',baseAmount:amount,originalCurrency:'MYR',originalAmount:amount,category:'Private category',merchant:'Synthetic merchant'});
 ctx.expenses=[row(new Date(2027,0,1,9),75),row(new Date(2027,0,2,9),48.45),row(new Date(2026,11,1,9),170),row(new Date(2026,11,2,9),30)] as any;
 ctx.budgets=[]; 
 const q='Is this month spend good?',r=runFinancePlan({task:'spend_review',scope:'none',period:'this_month',transition:'new',presentation:'recommendations',language:'en'},q,[],ctx,now);
 expect(r.kind).toBe('local');if(r.kind!=='local')throw Error('local failed');
 const e=buildNaturalFinanceEvidence(r.state,ctx,now)!,transport=transportNaturalEvidence(e)!;let rendered:string|null=null;
 try{const a=await client.naturalAnswer(conn.ref!,conn.model!,q,transport,true);rendered=renderNaturalFinanceReply(a.reply,e,q);}catch(e){if(!(e instanceof NekoAiProviderError&&e.code==='provider_response_invalid'))throw e;}
 if(!rendered){const correction=await client.naturalAnswer(conn.ref!,conn.model!,q,transport,true,true);rendered=renderNaturalFinanceReply(correction.reply,e,q);}
 console.log(JSON.stringify({calls,rendered}));expect(rendered).toBeTruthy();expect(rendered).toMatch(/123\.45|123\b/);expect(rendered).toMatch(/early|month|days/i);expect(rendered).toMatch(/lower|less|down|compar|budget/i);
 }finally{const logout=http(base+'/auth/v1/logout','POST',headers);expect([200,204]).toContain(logout.status);}
},120000);
