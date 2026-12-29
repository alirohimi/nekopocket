import test from 'node:test'
import assert from 'node:assert/strict'
import { validMarketTool } from './marketTool.mjs'
import { makeProviderAdapters } from './providers.mjs'
const call={name:'read_public_market',args:{symbol:'CRWD',currency:'USD',detail:'history'}}
test('market tool only accepts a ticker explicitly present in typed message',()=>{
 assert.deepEqual(validMarketTool(call,'How has CRWD performed?'),call)
 assert.equal(validMarketTool(call,'How is my portfolio?'),null)
 assert.equal(validMarketTool({...call,args:{...call.args,accountId:'private'}},'CRWD'),null)
 assert.equal(validMarketTool({...call,args:{...call.args,symbol:'https://evil.test'}},'https://evil.test'),null)
 assert.equal(validMarketTool({...call,args:{...call.args,symbol:'USD'}},'USD'),null)
})
test('OpenAI compatible native tool selection returns a market lookup only under v3 opt-in',async()=>{
 const provider=makeProviderAdapters(async(_url,request)=>{
  const body=JSON.parse(request.body)
  assert.ok(body.tools.some(t=>t.function.name==='read_public_market'))
  assert.equal(body.messages.at(-1).content,'How has CRWD performed?')
  return Response.json({choices:[{message:{tool_calls:[{type:'function',function:{name:call.name,arguments:JSON.stringify(call.args)}}]}}]})
 })['openai-compat']
 assert.deepEqual(await provider.chat('fixture-key','fixture-model','How has CRWD performed?',{baseUrl:'https://api.adacode.ai/v1',vaultTools:true,marketTools:true}),call)
})
