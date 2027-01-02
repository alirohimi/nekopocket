import test from 'node:test'
import assert from 'node:assert/strict'
import { handleNekoAi } from './runtime.mjs'
const origin='https://private.example.invalid'
const a='11111111-1111-4111-8111-111111111111', b='22222222-2222-4222-8222-222222222222'
const e={
 NEKO_AI_ENABLED:'true',NEKO_AI_ORIGIN:origin,NEKO_AI_SUPABASE_URL:'https://fixture.supabase.co',
 NEKO_AI_SUPABASE_PUBLIC_KEY:'fixture-public',NEKO_AI_SUPABASE_SERVICE_KEY:'fixture-service',
 NEKO_AI_ENVELOPE_KEY:btoa('x'.repeat(32)), NEKO_AI_DEFAULT_PROVIDER:'openai',
 NEKO_AI_DEFAULT_KEY:'fixture-admin',NEKO_AI_DEFAULT_REVISION:'default-r1'
}
const fixture=(nativeTool=false)=>{
 const events=[],store=new Map(),outbound=[]
 let allowed=true
 const fetcher=async(url,input)=>{
  const u=new URL(url), headers=new Headers(input.headers), auth=headers.get('authorization')
  if(u.pathname==='/auth/v1/user'){
    events.push('auth')
    return auth==='Bearer fixture-a'||auth==='Bearer fixture-b' ? Response.json({id:auth.endsWith('a')?a:b,email_confirmed_at:'confirmed',is_anonymous:false}) : new Response('',{status:401})
  }
  if(u.pathname==='/rest/v1/omniflow_llm_default'){
    assert.equal(headers.get('apikey'),'fixture-service')
    assert.equal(auth,'Bearer fixture-service')
    assert.equal(u.searchParams.get('row_id'),'eq.default')
    events.push('legacy-default')
    return Response.json([{provider:'gemini',api_key:'fixture-existing',updated_at:'2026-12-20T00:00:00.000Z'}])
  }
  if(u.pathname.startsWith('/rest/v1/rpc/')){
    assert.equal(headers.get('apikey'),'fixture-service')
    assert.equal(auth,'Bearer fixture-service')
    const body=JSON.parse(input.body)
    assert.ok([a,b].includes(body.p_user))
    events.push(u.pathname.split('/').at(-1))
    if(u.pathname.endsWith('neko_ai_get'))return Response.json(store.get(body.p_user)??null)
    if(u.pathname.endsWith('neko_ai_put')){store.set(body.p_user,{version:body.p_version,nonce:body.p_nonce,ciphertext:body.p_ciphertext});return Response.json(null)}
    if(u.pathname.endsWith('neko_ai_remove')){store.delete(body.p_user);return Response.json(null)}
    if(u.pathname.endsWith('neko_ai_charge'))return Response.json(allowed)
  }
  outbound.push({url,auth,body:input.body})
  if(u.pathname==='/v1beta/models'){
    assert.equal(headers.get('x-goog-api-key'),'fixture-existing')
    assert.equal(u.search,'?pageSize=100')
    return Response.json({models:[{name:'models/gemini-2.5-flash',supportedGenerationMethods:['generateContent']}]})
  }
  if(u.pathname==='/v1/models')return Response.json({data:[{id:'gpt-4o'}]})
  if(u.pathname==='/v1/responses'&&nativeTool==='contextual')return Response.json({output:[{type:'function_call',name:'plan_finance_turn',arguments:JSON.stringify({task:'portfolio_overview',scope:'combined',period:'current',transition:'revise',presentation:'brief',language:'en'})}]})
  if(u.pathname==='/v1/responses'&&nativeTool)return Response.json({output:[{type:'function_call',name:'read_vault_fact',arguments:JSON.stringify({metric:'highest_daily_spend',period:'this_month'})}]})
  if(u.pathname==='/v1/responses')return Response.json({output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'NEKO_FINANCE\nmock reply'}]}]})
  throw Error('Unexpected mock route')
 }
 const use=(path,opts={},env=e)=>handleNekoAi(new Request(origin+'/api/neko-ai/'+path,{
  method:opts.method??'GET',
  headers: {authorization:opts.token??'Bearer fixture-a',origin:opts.origin??origin,...opts.headers,...(opts.body?{'content-type':'application/json'}:{})},
  ...(opts.body?{body:JSON.stringify(opts.body)}:{})
 }),env,fetcher)
 return {use,events,outbound,store,deny:()=>{allowed=false}}
}
test('flag off, wrong origin, and missing verified auth fail closed before storage',async()=>{
 const f=fixture()
 assert.equal((await f.use('connection',{},{})).status,404)
 assert.equal((await f.use('connection',{origin:'https://not-the-app.invalid'})).status,403)
 assert.equal((await f.use('connection',{token:'Bearer fixture-spoof'})).status,401)
 assert.deepEqual(f.events,['auth'])
})
test('credentials stay server-side and quota gates provider calls',async()=>{
 const f=fixture()
 const c=await (await f.use('connection')).json()
 assert.deepEqual(c,{source:'default',provider:null,model:'nekopocket-default',ref:'default-r1'})
 const r=await f.use('connection',{method:'PUT',body:{provider:'openai',key:'fixture-user'}})
 assert.equal(r.status,200)
 const p=await r.json()
 assert.equal(p.source,'personal')
 assert.ok(!JSON.stringify(p).includes('fixture-user'))
 assert.ok(!JSON.stringify(f.store.get(a)).includes('fixture-user'))
 assert.equal((await (await f.use('connection',{token:'Bearer fixture-b'})).json()).source,'default')
 const bad={ref:p.ref,model:'gpt-4o',text:'x',policy:'text-only-v1',allowSend:false}
 assert.equal((await f.use('chat',{method:'POST',body:bad})).status,428)
 assert.equal(f.outbound.length,0)
 const good={...bad,allowSend:true}
 assert.deepEqual(await (await f.use('chat',{method:'POST',body:good})).json(),{reply:'mock reply'})
 assert.equal(f.outbound.at(-1).auth,'Bearer fixture-user')
 assert.equal(JSON.parse(f.outbound.at(-1).body).input,'x')
 f.deny()
 assert.equal((await f.use('models')).status,429)
 assert.equal(f.outbound.length,2)
 assert.equal((await (await f.use('connection',{method:'DELETE'})).json()).source,'default')
})


const {NEKO_AI_DEFAULT_PROVIDER,NEKO_AI_DEFAULT_KEY,NEKO_AI_DEFAULT_REVISION,...base}=e
const legacy={...base,NEKO_AI_USE_EXISTING_GEMINI:'true'}
test('existing Gemini is server-only and only used when there is no personal provider', async()=>{
 const f=fixture()
 assert.equal((await f.use('connection',{token:'Bearer fixture-spoof'},legacy)).status,401)
 assert.ok(!f.events.includes('legacy-default'))
 const response=await (await f.use('connection',{},legacy)).json()
 assert.equal(response.provider,null)
 assert.equal(response.model,'nekopocket-default')
 assert.equal(response.source,'default')
 assert.ok(!JSON.stringify(response).includes('fixture-existing'))
 assert.equal(f.outbound.length,0)
 assert.equal((await f.use('models',{},legacy)).status,200)
 assert.equal(f.events.filter(x=>x==='legacy-default').length,2)
 f.events.length=0
 const personal=await (await f.use('connection',{method:'PUT',body:{provider:'openai',key:'fixture-personal'}},legacy)).json()
 assert.equal(personal.source,'personal')
 assert.equal((await f.use('models',{},legacy)).status,200)
 assert.ok(!f.events.includes('legacy-default'))
 assert.equal(f.outbound.at(-1).auth,'Bearer fixture-personal')
 f.events.length=0
 assert.equal((await f.use('connection',{},{...e,NEKO_AI_USE_EXISTING_GEMINI:'true'})).status,503)
 assert.deepEqual(f.events,[])
})

test('authenticated opt-in receives only a lookup descriptor, without accepting vault data',async()=>{
 const f=fixture(true)
 const q='What was my priciest day this month?'
 const request={ref:'default-r1',model:'nekopocket-default',text:q,policy:'text-only-v1',allowSend:true,toolPolicy:'local-vault-v2'}
 const requestWithVault={...request,vault:[]}
 assert.equal((await f.use('chat',{method:'POST',body:requestWithVault})).status,400)
 assert.equal(f.outbound.length,0)
 const r=await f.use('chat',{method:'POST',body:request})
 assert.equal(r.status,200)
 assert.deepEqual(await r.json(),{lookup:{name:'read_vault_fact',args:{metric:'highest_daily_spend',period:'this_month'}}})
 const providerRequests=f.outbound.filter(x=>x.url.endsWith('/responses'))
 assert.equal(providerRequests.length,1)
 const sent=JSON.parse(providerRequests[0].body)
 assert.equal(sent.input,q)
 assert.equal(sent.tools.length,2)
 assert.ok(!Object.hasOwn(sent,'vault'))
})

test('cached v1 clients are not offered expanded tools',async()=>{
 const f=fixture(true)
 const r=await f.use('chat',{method:'POST',body:{ref:'default-r1',model:'nekopocket-default',text:'cheapest day?',policy:'text-only-v1',allowSend:true,toolPolicy:'local-vault-v1'}})
 assert.equal(r.status,200)
 const req=JSON.parse(f.outbound.find(x=>x.url.endsWith('/responses')).body)
 assert.equal(req.tools.length,1)
 assert.ok(!req.tools[0].parameters.properties.metric.enum.includes('lowest_daily_spend'))
})

test('only explicitly consented history is forwarded and invalid history cannot incur provider work',async()=>{
 const f=fixture()
 const base={ref:'default-r1',model:'nekopocket-default',text:'Why?',policy:'text-only-v1',allowSend:true}
 const history=[{role:'user',text:'What is inflation?'},{role:'assistant',text:'Earlier public answer'}]
 assert.equal((await f.use('chat',{method:'POST',body:{...base,history}})).status,400)
 assert.equal((await f.use('chat',{method:'POST',body:{...base,history,historyPolicy:'wrong'}})).status,400)
 assert.equal(f.outbound.length,0)
 assert.ok(!f.events.includes('neko_ai_charge'))
 const r=await f.use('chat',{method:'POST',body:{...base,history,historyPolicy:'explicit-cloud-history-v1'}})
 assert.equal(r.status,200)
 const payload=JSON.parse(f.outbound.find(x=>x.url.endsWith('/responses')).body)
 assert.deepEqual(payload.input,[{role:'user',content:history[0].text},{role:'assistant',content:history[1].text},{role:'user',content:'Why?'}])
 assert.doesNotMatch(payload.instructions,/Earlier public answer/)
})
test('contextual task descriptor is checked before quota/provider, and correct lookup returns through authenticated runtime',async()=>{
 const f=fixture('contextual');
 const payload={ref:'default-r1',model:'nekopocket-default',text:'Include the emergency reserve',policy:'text-only-v1',allowSend:true,toolPolicy:'contextual-agent-v1',taskFrame:{v:1,task:'portfolio_overview',scope:'investments',period:'current'}};
 for(const bad of [{...payload,taskFrame:{...payload.taskFrame,total:42}},{...payload,history:[{role:'user',text:'private'}]},{...payload,allowSend:false}]){
  const r=await f.use('chat',{method:'POST',body:bad});assert.ok([400,428].includes(r.status));
 }
 assert.equal(f.outbound.length,0);
 const r=await f.use('chat',{method:'POST',body:payload});assert.equal(r.status,200);
 assert.equal((await r.json()).lookup.args.scope,'combined');
 const sent=JSON.parse(f.outbound.at(-1).body);assert.match(sent.instructions,/portfolio_overview/);assert.equal(sent.input,payload.text);assert.equal(sent.tools.length,1);
});
test('natural context requires explicit distinct consent before quota or provider, then uses only verified summary',async()=>{
 const f=fixture();
 const naturalEvidence={v:1,frame:{v:1,task:'portfolio_overview',scope:'combined',period:'current'},currency:'MYR',goal:'retirement',reserveStatus:'recorded',estimated:true,facts:{investment_total:60000,reserve_total:30000,combined_total:90000,pending_contributions:2000}};
 const body={ref:'default-r1',model:'nekopocket-default',text:'Review combined assets',policy:'text-only-v1',allowSend:true,naturalEvidence};
 for(const invalid of [body,{...body,financeContextPolicy:'explicit-finance-summary-v1',naturalEvidence:{...naturalEvidence,rawVault:[]}},{...body,financeContextPolicy:'explicit-finance-summary-v1',allowSend:false}]){
  const r=await f.use('chat',{method:'POST',body:invalid});assert.ok([400,428].includes(r.status));
 }
 assert.equal(f.outbound.length,0);assert.ok(!f.events.includes('neko_ai_charge'));
 const r=await f.use('chat',{method:'POST',body:{...body,financeContextPolicy:'explicit-finance-summary-v1'}});
 assert.equal(r.status,200);
 const payload=JSON.parse(f.outbound.find(x=>x.url.endsWith('/responses')).body);
 assert.equal(payload.tools,undefined);assert.match(payload.instructions,/60000/);assert.match(payload.instructions,/your own words/i);
})
