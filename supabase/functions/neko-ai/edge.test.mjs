import test from 'node:test'
import assert from 'node:assert/strict'
import { makeEdgeHandler } from './edge.mjs'
import { proxyNekoAi } from './proxy.mjs'

const endpoint='https://tewaulkfcrakeyedxunj.supabase.co'
const origin='https://nekopocket.pages.dev'
const identity={id:'11111111-1111-4111-8111-111111111111',is_anonymous:false,email_confirmed_at:'confirmed'}
const base={NEKO_AI_ENABLED:'true',NEKO_AI_SUPABASE_URL:endpoint,NEKO_AI_ORIGIN:origin,NEKO_AI_SUPABASE_PUBLIC_KEY:'fixture-publishable'}
const envelope=btoa('a'.repeat(32))

test('same-origin proxy uses only user auth; envelope never leaves Supabase',async()=>{
 const events=[]
 const edge=makeEdgeHandler({origin,url:endpoint,publishableKey:'fixture-publishable',serviceKey:'fixture-service',enabled:true,reuseGemini:false},async(url,init)=>{
  events.push(new URL(url).pathname)
  switch(new URL(url).pathname){
   case '/auth/v1/user':
    assert.equal(init.headers.apikey,'fixture-publishable')
    return init.headers.Authorization==='Bearer fixture-account'?Response.json(identity):new Response(null,{status:401})
   case '/rest/v1/rpc/neko_ai_edge_envelope':
    assert.equal(init.headers.apikey,'fixture-service')
    assert.equal(init.headers.Authorization,'Bearer fixture-service')
    return Response.json(envelope)
   case '/rest/v1/rpc/neko_ai_get':
    return Response.json(null)
   default: throw Error('unexpected fixture route')
  }
 })
 const forward=async(url,init)=>{
  assert.equal(url,endpoint+'/functions/v1/neko-ai/connection')
  assert.equal(init.headers.apikey,'fixture-publishable')
  assert.equal(init.headers.cookie,undefined)
  return edge(new Request(url,init))
 }
 const use=(headers,env=base)=>proxyNekoAi(new Request(origin+'/api/neko-ai/connection',{headers}),env,forward)
 assert.equal((await use({'authorization':'Bearer fixture-account'},{})).status,404)
 assert.equal((await use({'authorization':'Bearer fixture-account',origin:'https://foreign.invalid'})).status,403)
 assert.deepEqual(events,[])
 assert.equal((await use({'authorization':'Bearer fixture-mismatch'})).status,401)
 assert.deepEqual(events,['/auth/v1/user'])
 const success=await use({authorization:'Bearer fixture-account',cookie:'vault-session=not-forwarded'})
 assert.equal(success.status,200)
 assert.deepEqual(await success.json(),{source:'off',provider:null,ref:null})
 assert.deepEqual(events,['/auth/v1/user','/auth/v1/user','/rest/v1/rpc/neko_ai_edge_envelope','/rest/v1/rpc/neko_ai_get'])
})

test('a proxy cannot send user session or data to an arbitrary origin',async()=>{
 const call=()=>{throw Error('no network expected')}
 const request=new Request(origin+'/api/neko-ai/chat',{method:'POST',headers:{origin,authorization:'Bearer fixture-account','content-type':'application/json'},body:'{}'})
 assert.equal((await proxyNekoAi(request,{...base,NEKO_AI_SUPABASE_URL:'https://other.supabase.co'},call)).status,503)
})

test('browser preflight accepts only the app origin and does not access authentication or credentials',async()=>{
  const h=makeEdgeHandler({origin,url:endpoint,publishableKey:'fixture',serviceKey:'fixture-service',enabled:true,reuseGemini:false},()=>{throw Error('no network')})
  const preflight=host=>h(new Request(endpoint+'/functions/v1/neko-ai/connection',{
    method:'OPTIONS',headers:{origin:host,'access-control-request-method':'GET','access-control-request-headers':'apikey,authorization'},
  }))
  const accepted=await preflight(origin)
  assert.equal(accepted.status,204)
  assert.equal(accepted.headers.get('access-control-allow-origin'),origin)
  const blocked=await preflight('https://foreign.invalid')
  assert.equal(blocked.status,403)
  assert.equal(blocked.headers.get('access-control-allow-origin'),null)
})

test('signed-in browser receives the configured admin model without a provider request',async()=>{
 const paths=[]
 const handler=makeEdgeHandler({origin,url:endpoint,publishableKey:'fixture-public',serviceKey:'fixture-service',enabled:true,reuseGemini:true},async url=>{
   const path=new URL(url).pathname
   paths.push(path)
   if(path==='/auth/v1/user')return Response.json(identity)
   if(path==='/rest/v1/rpc/neko_ai_edge_envelope')return Response.json(envelope)
   if(path==='/rest/v1/rpc/neko_ai_get')return Response.json(null)
   if(path==='/rest/v1/omniflow_llm_default')return Response.json([{provider:'gemini',api_key:'fixture-key',model:'models/gemini-admin',updated_at:'2026-12-21T02:00:00Z'}])
   throw Error('no AI call permitted')
 })
 const r=await handler(new Request(endpoint+'/functions/v1/neko-ai/connection',{
   headers:{origin,'sec-fetch-site':'cross-site',authorization:'Bearer fixture-account'},
 }))
 assert.equal(r.status,200)
 assert.equal(r.headers.get('access-control-allow-origin'),origin)
 assert.deepEqual(await r.json(),{source:'default',provider:null,model:'nekopocket-default',ref:'admin-existing-1797818400000'})
 assert.equal(paths.length,4)
})

test('admin test traverses same-origin proxy and exact edge CORS without returning keys',async()=>{
 const paths=[]
 const handler=makeEdgeHandler({origin,url:endpoint,publishableKey:'fixture-public',serviceKey:'fixture-service',enabled:true,reuseGemini:true},async(url,init)=>{
  const u=new URL(url);paths.push(u.pathname)
  if(u.pathname==='/auth/v1/user')return Response.json(identity)
  if(u.pathname==='/rest/v1/omniflow_admins')return Response.json([{user_id:identity.id}])
  if(u.pathname==='/rest/v1/omniflow_llm_default')return Response.json([{provider:'adacode',api_key:'fixture-key',base_url:'https://api.mistral.ai/v1',model:'deepseek-v4.1-flash',updated_at:'2026-12-21T02:00:00Z'}])
  if(u.pathname==='/rest/v1/rpc/neko_ai_charge')return Response.json(true)
  if(u.href==='https://api.adacode.ai/v1/chat/completions'){
   assert.equal(init.headers.Authorization,'Bearer fixture-key')
   assert.equal(JSON.parse(init.body).model,'deepseek-v4.1-flash')
   return Response.json({choices:[{message:{content:'NEKO_FINANCE\nA budget plans spending.'}}]})
  }
  throw Error('Unexpected network request')
 })
 const input={provider:'openai-compat',baseUrl:'https://api.adacode.ai/v1',model:'deepseek-v4.1-flash',key:null,expectedRef:'admin-existing-1797818400000'}
 const req=new Request(origin+'/api/neko-ai/admin-test',{method:'POST',headers:{origin,authorization:'Bearer fixture-account','content-type':'application/json'},body:JSON.stringify(input)})
 const r=await proxyNekoAi(req,base,(url,init)=>handler(new Request(url,init)))
 assert.equal(r.status,200)
 assert.deepEqual(await r.json(),{ok:true})
 assert.deepEqual(paths,['/auth/v1/user','/rest/v1/omniflow_admins','/rest/v1/omniflow_llm_default','/rest/v1/rpc/neko_ai_charge','/v1/chat/completions'])
})

test('explicit staging opts into its own default row and never production origin',async()=>{
 const {edgeDeploymentConfig}=await import('./edge.mjs')
 const stage='https://xhrggxsbugsjglsyqngx.supabase.co'
 assert.deepEqual(edgeDeploymentConfig(endpoint,false,''),{enabled:true,origin,reuseGemini:true})
 assert.deepEqual(edgeDeploymentConfig(stage,true,'https://qa-1.nekopocket-staging.pages.dev'),{enabled:true,origin:'https://qa-1.nekopocket-staging.pages.dev',reuseGemini:true})
 for(const args of [[stage,false,'https://qa-1.nekopocket-staging.pages.dev'],[stage,true,origin],[stage,true,'https://evil.invalid'],['https://wrong.supabase.co',true,'https://qa-1.nekopocket-staging.pages.dev']]){
   assert.equal(edgeDeploymentConfig(...args).enabled,false)
 }
})
