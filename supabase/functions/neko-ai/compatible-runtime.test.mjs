import test from 'node:test'
import assert from 'node:assert/strict'
import { handleNekoAi } from './runtime.mjs'
const origin='https://fixture.invalid', a='11111111-1111-4111-8111-111111111111', b='22222222-2222-4222-8222-222222222222'
const base='https://api.adacode.ai/v1', savedModel='deepseek-v4.1-flash'
const updated='2026-12-28T12:38:15.921Z', expectedRef='admin-existing-'+Date.parse(updated)
const env={NEKO_AI_ENABLED:'true',NEKO_AI_ORIGIN:origin,NEKO_AI_SUPABASE_URL:'https://fixture.supabase.co',NEKO_AI_SUPABASE_PUBLIC_KEY:'fixture-public',NEKO_AI_SUPABASE_SERVICE_KEY:'fixture-service',NEKO_AI_ENVELOPE_KEY:btoa('x'.repeat(32)),NEKO_AI_USE_EXISTING_GEMINI:'true'}
function fixture(row={}){
 const upstream=[],events=[],personal=new Map()
 let denyQuota=false,providerStatus=200,toolResponse=null,textResponse='NEKO_FINANCE\nBuild an emergency fund.'
 const fetcher=async(url,init)=>{
  const u=new URL(url);const headers=new Headers(init.headers),auth=headers.get('authorization')
  if(u.pathname==='/auth/v1/user')return Response.json({id:auth==='Bearer fixture-admin'?a:b,email_confirmed_at:'ok',is_anonymous:false})
  if(u.pathname==='/rest/v1/omniflow_admins'){events.push('admin-check');assert.equal(auth,'Bearer fixture-service');return Response.json(u.searchParams.get('user_id')==='eq.'+a?[{user_id:a}]:[])}
  if(u.pathname==='/rest/v1/omniflow_llm_default'){events.push('read-default');assert.equal(auth,'Bearer fixture-service');return Response.json([{provider:'adacode',api_key:'fixture-old-key',model:savedModel,base_url:'https://api.mistral.ai/v1',updated_at:updated,...row}])}
  if(u.pathname.startsWith('/rest/v1/rpc/neko_ai_')){
    const data=JSON.parse(init.body);const action=u.pathname.split('neko_ai_').at(-1);events.push(action)
    if(action==='get')return Response.json(personal.get(data.p_user)??null)
    if(action==='put'){personal.set(data.p_user,{version:data.p_version,nonce:data.p_nonce,ciphertext:data.p_ciphertext});return Response.json(null)}
    if(action==='charge')return Response.json(!denyQuota)
  }
  upstream.push({url,authorization:auth,body:JSON.parse(init.body??'{}')})
  if(providerStatus!==200)return new Response('private error and fixture-old-key',{status:providerStatus,headers:{'Retry-After':'60'}})
  if(toolResponse)return Response.json({choices:[{message:{tool_calls:[{type:'function',function:{name:toolResponse.name,arguments:JSON.stringify(toolResponse.args)}}]},finish_reason:'tool_calls'}]})
  return Response.json({choices:[{message:{content:textResponse},finish_reason:'stop'}]})
 }
 const use=(path,body,token='fixture-admin')=>handleNekoAi(new Request(origin+'/api/neko-ai/'+path,{
  method:body===undefined?'GET':path==='connection'?'PUT':'POST',
  headers:{authorization:'Bearer '+token,origin,...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})
 }),env,fetcher)
 return {use,upstream,events,setStatus:n=>providerStatus=n,deny:()=>denyQuota=true,setTool:value=>toolResponse=value,setText:value=>textResponse=value}
}
const chat={ref:expectedRef,model:'nekopocket-default',text:'How do I build a budget?',policy:'text-only-v1',allowSend:true,toolPolicy:'local-vault-v2'}
const adminProbe={provider:'openai-compat',baseUrl:base,model:savedModel,key:null,expectedRef}
test('legacy admin default exposes only alias and live chat calls the intended gateway',async()=>{
 const f=fixture()
 const meta=await(await f.use('connection')).json()
 assert.deepEqual(meta,{source:'default',provider:null,model:'nekopocket-default',ref:expectedRef})
 const c=await f.use('chat',chat)
 assert.equal(c.status,200)
 assert.deepEqual(await c.json(),{reply:'Build an emergency fund.'})
 assert.equal(f.upstream.length,1)
 assert.equal(f.upstream[0].url,base+'/chat/completions')
 assert.equal(f.upstream[0].authorization,'Bearer fixture-old-key')
 assert.equal(f.upstream[0].body.model,savedModel)
 assert.equal(f.upstream[0].body.tools.length,2)
})
test('admin test uses same adapter, exact credential route, synthetic question and no output leakage',async()=>{
 const f=fixture()
 const r=await f.use('admin-test',adminProbe)
 assert.equal(r.status,200)
 assert.deepEqual(await r.json(),{ok:true})
 assert.equal(f.upstream.length,1)
 assert.equal(f.upstream[0].url,base+'/chat/completions')
 assert.equal(f.upstream[0].body.model,savedModel)
 assert.match(f.upstream[0].body.messages[1].content,/budget/i)
 assert.equal(f.upstream[0].body.tools.length,2)
 for(const bad of [{...adminProbe,baseUrl:'https://api.mistral.ai/v1'},{...adminProbe,expectedRef:'old'}]){
   const rejected=await f.use('admin-test',bad);assert.ok([400,409].includes(rejected.status),rejected.status)
 }
 assert.equal(f.upstream.length,1)
 const denied=await f.use('admin-test',{...adminProbe,key:'fixture-new-key'},'fixture-member')
 assert.equal(denied.status,403);assert.equal(f.upstream.length,1)
 const changed=await f.use('admin-test',{...adminProbe,baseUrl:'https://api.mistral.ai/v1',key:'fixture-new-key'})
 assert.equal(changed.status,200);assert.equal(f.upstream.at(-1).authorization,'Bearer fixture-new-key')
})
test('invalid stored compatibility route fails closed; quota and provider errors stay distinct',async()=>{
 const f=fixture({provider:'openai-compat',base_url:'https://127.0.0.1/v1'})
 assert.equal((await(await f.use('connection')).json()).source,'off')
 assert.equal(f.upstream.length,0)
 const g=fixture();g.setStatus(429)
 const r=await g.use('chat',chat)
 assert.equal(r.status,429);assert.deepEqual(await r.json(),{error:'provider_rate_limited'})
 assert.equal(g.upstream.length,1)
 g.deny()
 const result=await g.use('chat',chat)
 assert.equal(result.status,429);assert.deepEqual(await result.json(),{error:'quota_reached'})
 assert.equal(g.upstream.length,1)
})
test('personal provider API never accepts a platform compatibility credential',async()=>{
 const f=fixture()
 const r=await f.use('connection',{provider:'openai-compat',key:'fixture-personal'})
 assert.equal(r.status,400);assert.equal(f.upstream.length,0)
})

test('v3 tool opt-in retains quota and text-only boundary',async()=>{
 const f=fixture()
 const r=await f.use('chat',{...chat,text:'How has CRWD performed?',toolPolicy:'local-vault-v3'})
 assert.equal(r.status,200)
 assert.equal(f.upstream[0].body.tools.length,3)
 assert.ok(f.upstream[0].body.tools.some(t=>t.function.name==='read_public_market'))
 assert.equal(f.upstream[0].body.messages.at(-1).content,'How has CRWD performed?')
 assert.equal((await f.use('chat',{...chat,toolPolicy:'local-vault-v3',portfolio:{amount:100}})).status,400)
 assert.equal(f.upstream.length,1)
})

test('v4 semantic routing sends current typed message only; rejects private context fields',async()=>{
 const f=fixture()
 const r=await f.use('chat',{...chat,text:'Where would you put it?',toolPolicy:'local-vault-v4'})
 assert.equal(r.status,200)
 assert.equal(f.upstream.length,1)
 assert.equal(f.upstream[0].body.messages.length,2)
 assert.equal(f.upstream[0].body.messages.at(-1).content,'Where would you put it?')
 assert.equal(f.upstream[0].body.tools.length,4)
 assert.ok(f.upstream[0].body.tools.some(t=>t.function.name==='resolve_market_reference'))
 assert.equal((await f.use('chat',{...chat,toolPolicy:'local-vault-v4',marketSubject:{symbol:'BTC',balance:50}})).status,400)
 assert.equal(f.upstream.length,1)
})

test('v4 authenticated runtime returns only the semantic descriptor and rejects it for old protocol or invalid payload',async()=>{
 const f=fixture()
 const descriptor={name:'resolve_market_reference',args:{reference:'active',operation:'entry'}}
 f.setTool(descriptor)
 const request={...chat,text:'Where would you put it?',toolPolicy:'local-vault-v4'}
 const r=await f.use('chat',request)
 assert.equal(r.status,200)
 assert.deepEqual(await r.json(),{lookup:descriptor})
 assert.equal(f.upstream[0].body.messages.length,2)
 const old=await f.use('chat',{...request,toolPolicy:'local-vault-v3'})
 assert.equal(old.status,502)
 f.setTool({...descriptor,args:{...descriptor.args,asset:'BTC'}})
 assert.equal((await f.use('chat',request)).status,502)
 const before=f.upstream.length
 assert.equal((await f.use('chat',{...request,historyPolicy:'explicit-cloud-history-v1',history:[{role:'user',text:'BTC'},{role:'assistant',text:'private details'}]})).status,400)
 assert.equal(f.upstream.length,before)
})

test('hybrid protocol accepts semantic selection, rejects private metadata, and only forwards public continuation facts',async()=>{
 const f=fixture();
 const descriptor={name:'select_finance_task',args:{purpose:'order_instructions'}};
 f.setTool(descriptor);
 const prompt='How to enter each prior buy limit on Hata?';
 const p={...chat,text:prompt,toolPolicy:'hybrid-agent-v1'};
 let r=await f.use('chat',p);assert.equal(r.status,200);assert.deepEqual(await r.json(),{lookup:descriptor});
 assert.ok(f.upstream[0].body.tools.some(t=>t.function.name===descriptor.name));
 assert.equal(f.upstream[0].body.messages.at(-1).content,prompt);
 const {toolPolicy,...rest}=p;
 const c={...rest,agentEvidence:{purpose:'order_instructions',hasOrder:true,quotes:[]}};
 for(const bad of [{...c,vault:{balance:123}},{...c,agentEvidence:{...c.agentEvidence,budget:1900}},{...c,toolPolicy:'hybrid-agent-v1'},{...c,agentEvidence:{...c.agentEvidence,quotes:[{symbol:'BTC',currency:'MYR',price:1,asOf:1,source:'CoinGecko',status:'recent',orderBudget:1900}]}}]){
   r=await f.use('chat',bad);assert.equal(r.status,400);
 }
 assert.equal(f.upstream.length,1);
 f.setTool(null);
 r=await f.use('chat',c);assert.equal(r.status,200);assert.equal(f.upstream.length,2);
 assert.equal(f.upstream[1].body.tools,undefined);
 assert.match(f.upstream[1].body.messages[0].content,/order_instructions/);
 assert.doesNotMatch(JSON.stringify(f.upstream),/1900|orderBudget|balance.:123/);
});

test('hybrid planner accepts only a valid tool or exact task tag; ordinary generated prose cannot masquerade as selection',async()=>{
 const f=fixture();
 const p={...chat,text:'How to set buy limit on Hata?',toolPolicy:'hybrid-agent-v1'};
 const r=await f.use('chat',p);
 assert.equal(r.status,502);assert.deepEqual(await r.json(),{error:'provider_response_invalid'});
});

test('hybrid planner normalizes exact classification text fallback without another model request',async()=>{
 const f=fixture();f.setText('NEKO_TASK order_instructions');
 const r=await f.use('chat',{...chat,text:'How do I input those on Hata?',toolPolicy:'hybrid-agent-v1'});
 assert.equal(r.status,200);assert.deepEqual(await r.json(),{lookup:{name:'select_finance_task',args:{purpose:'order_instructions'}}});
 assert.equal(f.upstream.length,1);
});
