import test from 'node:test'
import assert from 'node:assert/strict'
import { makeProviderAdapters } from './providers.mjs'
import { canonicalCompatBase, normalizePlatformRoute, sameCredentialRoute } from './compat.mjs'
const ada='https://api.adacode.ai/v1', model='deepseek-v4.1-flash'
test('migration binds legacy key to known origin and never stale saved URL',()=>{
 const live=normalizePlatformRoute('adacode','https://api.mistral.ai/v1')
 assert.deepEqual(live,{provider:'openai-compat',baseUrl:ada})
 assert.equal(sameCredentialRoute(live,normalizePlatformRoute('openai-compat',ada+'/')),true)
 assert.equal(sameCredentialRoute(live,normalizePlatformRoute('openai-compat','https://api.mistral.ai/v1')),false)
 for(const bad of ['http://api.adacode.ai/v1','https://api.adacode.ai@evil.invalid/v1','https://127.0.0.1/v1','https://api.adacode.ai:444/v1','https://api.adacode.ai/v1?x=1','https://api.adacode.ai/v1#x','https://api.adacode.ai/../v1','https://evil.invalid/v1','https://api.adacode.ai/v1/chat/completions'])assert.equal(canonicalCompatBase(bad),null,bad)
 assert.equal(canonicalCompatBase('https://api.adacode.ai/'),ada)
 assert.equal(canonicalCompatBase('https://openrouter.ai/api/v1/'),'https://openrouter.ai/api/v1')
})
test('compatible chat calls the selected Chat Completions endpoint with model and finance-only tools',async()=>{
 const hits=[]
 const adapter=makeProviderAdapters(async(url,opt)=>{
   hits.push({url,opt});return Response.json({choices:[{message:{content:'NEKO_FINANCE\nAn emergency fund covers unexpected costs.'},finish_reason:'stop'}]})
 })['openai-compat']
 const r=await adapter.chat('fixture-key',model,'What is an emergency fund?',{baseUrl:ada,shared:true,financeOnly:true,vaultTools:true})
 assert.match(r,/NEKO_FINANCE/)
 assert.equal(hits.length,1)
 assert.equal(hits[0].url,ada+'/chat/completions')
 assert.equal(hits[0].opt.redirect,'error')
 assert.equal(hits[0].opt.headers.Authorization,'Bearer fixture-key')
 const req=JSON.parse(hits[0].opt.body)
 assert.equal(req.model,model);assert.equal(req.messages[1].content,'What is an emergency fund?')
 assert.equal(req.tools.length,2);assert.equal(req.tool_choice,'auto')
 assert.doesNotMatch(JSON.stringify(req),/fixture-key|vaultData/)
})
test('compatible tools validate one read-only lookup and reject malformed responses',async()=>{
 const invoke=msg=>makeProviderAdapters(async()=>Response.json({choices:[{message:msg}]}))['openai-compat'].chat('fixture-key',model,'Which day had highest spending this month?',{baseUrl:ada,shared:true,financeOnly:true,vaultTools:true})
 const tool={type:'function',function:{name:'read_vault_fact',arguments:'{"metric":"highest_daily_spend","period":"this_month"}'}}
 assert.deepEqual(await invoke({tool_calls:[tool]}),{name:'read_vault_fact',args:{metric:'highest_daily_spend',period:'this_month'}})
 await assert.rejects(()=>invoke({tool_calls:[tool,tool]}))
 await assert.rejects(()=>invoke({tool_calls:[{function:{name:'delete_vault',arguments:'{}'}}]}))
 await assert.rejects(()=>invoke({content:''}))
})
test('bounded explicit transient retries; auth/config/unknown delivery never retried',async()=>{
 let hits=0;const sleeps=[]
 const response=()=>Response.json({choices:[{message:{content:'NEKO_FINANCE\nOK'}}]})
 const make=fn=>makeProviderAdapters(async(...a)=>{hits++;return fn(...a)},{sleep:async x=>sleeps.push(x)})['openai-compat']
 const run=a=>a.chat('fixture-key',model,'What is a budget?',{baseUrl:ada,financeOnly:true})
 assert.match(await run(make(()=>hits===1?new Response('do not echo fixture-key',{status:429,headers:{'Retry-After':'1'}}):response())),/NEKO_FINANCE/)
 assert.equal(hits,2);assert.deepEqual(sleeps,[1000])
 for(const status of [502,503]){hits=0;await run(make(()=>hits===1?new Response('',{status}):response()));assert.equal(hits,2)}
 hits=0;await assert.rejects(()=>run(make(()=>new Response('PRIVATE_UPSTREAM',{status:401}))),{message:'provider_auth_failed'});assert.equal(hits,1)
 hits=0;await assert.rejects(()=>run(make(()=>new Response('PRIVATE_UPSTREAM',{status:400}))),{message:'provider_bad_request'});assert.equal(hits,1)
 hits=0;await assert.rejects(()=>run(make(()=>{throw Error('unknown transmission')})),{message:'provider_unconfirmed'});assert.equal(hits,1)
 hits=0;await assert.rejects(()=>run(make(()=>new Response('',{status:429,headers:{'Retry-After':'60'}}))),{message:'provider_rate_limited'});assert.equal(hits,1)
 hits=0;await assert.rejects(()=>run(make(()=>new Response('',{status:503}))),{message:'provider_unavailable'});assert.equal(hits,2)
 hits=0;await assert.rejects(()=>make(()=>response()).chat('fixture-key',model,'budget',{baseUrl:'https://example.invalid/v1'}));assert.equal(hits,0)
})
