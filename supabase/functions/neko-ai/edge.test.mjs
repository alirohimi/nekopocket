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
