import test from 'node:test'
import assert from 'node:assert/strict'
import { makeProviderAdapters } from './providers.mjs'
test('OpenAI strips unsupported models, uses Responses, and sends no stored data or traces',async()=>{
 const calls=[]
 const a=makeProviderAdapters(async(url,init)=>{
  calls.push([url,init])
  return url.endsWith('/models') ? Response.json({data:[{id:'gpt-4o'},{id:'text-embedding-3-small'},{id:'future-unknown'},{id:'gpt-4o'}]}) : Response.json({status:'completed',output:[{type:'reasoning',content:[{type:'output_text',text:'ignore'}]},{type:'message',role:'assistant',content:[{type:'output_text',text:'reply'}]}]})
 }).openai
 assert.deepEqual(await a.models('fixture-token'),[{id:'gpt-4o'}])
 assert.equal(await a.chat('fixture-token','gpt-4o','typed only'),'reply')
 assert.equal(calls[1][0],'https://api.openai.com/v1/responses')
 assert.equal(new Headers(calls[1][1].headers).get('authorization'),'Bearer fixture-token')
 assert.equal(calls[1][1].redirect,'error')
 assert.deepEqual(JSON.parse(calls[1][1].body),{model:'gpt-4o',input:'typed only',max_output_tokens:600,store:false})
})
test('Anthropic follows cursor on fixed host then parses only text Messages blocks',async()=>{
 let n=0
 const a=makeProviderAdapters(async(u,init)=>{
  const url=new URL(u)
  assert.equal(url.origin,'https://api.anthropic.com')
  assert.equal(new Headers(init.headers).get('x-api-key'),'fixture-token')
  if(++n===1)return Response.json({data:[{id:'claude-sonnet-4-6'},{id:'claude-retired',lifecycle:'retired'}],has_more:true,last_id:'https://evil.invalid/'})
  if(n===2){assert.equal(url.searchParams.get('after_id'),'https://evil.invalid/');return Response.json({data:[{id:'claude-opus-4-6'}],has_more:false})}
  assert.equal(url.pathname,'/v1/messages');return Response.json({content:[{type:'thinking',thinking:'sensitive'},{type:'text',text:'reply'}]})
 }).claude
 assert.deepEqual(await a.models('fixture-token'),[{id:'claude-sonnet-4-6'},{id:'claude-opus-4-6'}])
 assert.equal(await a.chat('fixture-token','claude-sonnet-4-6','hi'),'reply')
})
test('Gemini keeps API key out of URL, filters image-only and follows nextPageToken',async()=>{
 let n=0
 const a=makeProviderAdapters(async(u,init)=>{
  const url=new URL(u)
  assert.equal(url.origin,'https://generativelanguage.googleapis.com')
  assert.equal(new Headers(init.headers).get('x-goog-api-key'),'fixture-token')
  assert.ok(!u.includes('fixture-token'))
  if(++n===1)return Response.json({models:[{name:'models/gemini-2.5-flash',supportedGenerationMethods:['generateContent']},{name:'models/gemini-2.5-flash-image',supportedGenerationMethods:['generateContent']},{name:'models/gemini-embedding-001',supportedGenerationMethods:['embedContent']}],nextPageToken:'opaque'})
  if(n===2){assert.equal(url.searchParams.get('pageToken'),'opaque');return Response.json({models:[{name:'models/gemini-2.5-pro',supportedGenerationMethods:['generateContent']}]})}
  assert.equal(url.pathname,'/v1beta/models/gemini-2.5-flash:generateContent')
  return Response.json({candidates:[{content:{parts:[{thought:true,text:'ignore'},{text:'reply'}]}}]})
 }).gemini
 assert.deepEqual(await a.models('fixture-token'),[{id:'gemini-2.5-flash'},{id:'gemini-2.5-pro'}])
 assert.equal(await a.chat('fixture-token','gemini-2.5-flash','hi'),'reply')
 await assert.rejects(()=>a.chat('fixture-token','../evil','hi'),{message:'provider_unavailable'})
})
test('pagination loops and provider error payloads fail closed without leaking key',async()=>{
 let hits=0
 const a=makeProviderAdapters(async()=>{hits++;return Response.json({data:[],has_more:true,last_id:'stuck'})}).claude
 await assert.rejects(()=>a.models('fixture-token'),{message:'provider_unavailable'})
 assert.equal(hits,2)
 const g=makeProviderAdapters(async()=>new Response('fixture-token',{status:401})).gemini
 await assert.rejects(()=>g.models('fixture-token'),{message:'provider_unavailable'})
})
