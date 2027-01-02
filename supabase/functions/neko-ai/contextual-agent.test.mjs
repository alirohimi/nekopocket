import test from 'node:test';
import assert from 'node:assert/strict';
import {makeBroker} from './broker.mjs';
import {makeProviderAdapters} from './providers.mjs';
import {contextualRequestValid} from './contextualAgent.mjs';
const frame={v:1,task:'portfolio_overview',scope:'investments',period:'current'};
const decision={task:'portfolio_overview',scope:'combined',period:'current',transition:'revise',presentation:'brief',language:'en'};
const lookup={name:'plan_finance_turn',args:decision};
const body={ref:'revision',model:'nekopocket-default',text:'Include the emergency reserve',allowSend:true,policy:'text-only-v1',toolPolicy:'contextual-agent-v1',taskFrame:frame};
test('the private context is a bounded task descriptor and rejects vault payload/history before provider call',async()=>{
 const calls=[];
 const broker=makeBroker({store:{get:async()=>null},defaultConnection:{provider:'openai',model:'gpt-4o',key:'fixture-secret',ref:'revision'},adapters:{openai:{chat:async(...args)=>{calls.push(args);return lookup}}}});
 assert.equal(contextualRequestValid(body),true);
 for(const x of [{...body,taskFrame:{...frame,amount:1234}},{...body,history:[{role:'user',text:'private statement'}]},{...body,taskFrame:null,agentEvidence:{}}]){
  assert.equal(contextualRequestValid(x),false);await assert.rejects(()=>broker.chat('fixture',x),/invalid_message/);
 }
 assert.deepEqual(await broker.chat('fixture',body),lookup);
 assert.equal(calls.length,1);assert.deepEqual(calls[0][3].contextualPlan,frame);
 assert.doesNotMatch(JSON.stringify(calls[0][3]),/private statement|1234|vaultData/);
});
test('all adapters use only the bounded semantic planning tool and accept a validated response',async()=>{
 const cases=[
  ['openai-compat','fixture-model',b=>b.tools.map(t=>t.function.name),{choices:[{message:{tool_calls:[{type:'function',function:{name:lookup.name,arguments:JSON.stringify(decision)}}]}}]}],
  ['openai','gpt-4o',b=>b.tools.map(t=>t.name),{output:[{type:'function_call',name:lookup.name,arguments:JSON.stringify(decision)}]}],
  ['claude','claude-sonnet-4-6',b=>b.tools.map(t=>t.name),{content:[{type:'tool_use',name:lookup.name,input:decision}]}],
  ['gemini','gemini-2.5-flash',b=>b.tools[0].functionDeclarations.map(t=>t.name),{candidates:[{content:{parts:[{functionCall:{name:lookup.name,args:decision}}]}}]}],
 ];
 for(const [provider,model,toolNames,result] of cases){
  const api=makeProviderAdapters(async(_,req)=>{
   const payload=JSON.parse(req.body);assert.deepEqual(toolNames(payload),[lookup.name]);assert.match(JSON.stringify(payload),/portfolio_overview/);
   assert.doesNotMatch(JSON.stringify(payload),/private statement|40000.00/);
   return Response.json(result);
  })[provider];
  assert.deepEqual(await api.chat('fixture-key',model,body.text,{baseUrl:'https://api.adacode.ai/v1',contextualPlan:frame,vaultTools:true}),lookup);
 }
});
test('broker accepts exact JSON compatibility fallback; rejects prose or other tool',async()=>{
 let reply=JSON.stringify(decision);
 const broker=makeBroker({store:{get:async()=>null},defaultConnection:{provider:'openai',model:'gpt-4o',key:'fixture-secret',ref:'revision'},adapters:{openai:{chat:async()=>reply}}});
 assert.deepEqual(await broker.chat('fixture',body),lookup);
 for(const bad of ['NEKO_FINANCE\nYour reserve is USD 0',{name:'read_vault_fact',args:{metric:'total_spend',period:'all'}},JSON.stringify({...decision,amount:42})]){
  reply=bad;await assert.rejects(()=>broker.chat('fixture',body),/provider_response_invalid/);
 }
});
