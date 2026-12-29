import test from 'node:test'
import assert from 'node:assert/strict'
import { makeBroker } from './broker.mjs'
const fixtures=()=>{
 const rows=new Map(), calls=[]
 const broker=makeBroker({
  store:{get:async id=>rows.get(id)??null,put:async(id,row)=>rows.set(id,row),remove:async(id)=>rows.delete(id)},
  defaultConnection:{provider:'openai',key:'admin-secret',ref:'rev1'},
  adapters:{openai:{models:async()=>[{id:'A'}],chat:async(key,model,text)=>{calls.push({key,model,text});return 'NEKO_FINANCE\nok'}},claude:{models:async()=>{throw Error('credential rejected')}}}
 })
 return {broker,calls}
}
test('default redacted and no expense payload or chat without current disclosure',async()=>{
 const {broker,calls}=fixtures()
 const m=await broker.metadata('a');assert.deepEqual(m,{source:'default',provider:null,model:'nekopocket-default',ref:'rev1'})
 await assert.rejects(()=>broker.chat('a',{ref:m.ref,model:'A',text:'hi'}),{message:'consent_required'})
 await assert.rejects(()=>broker.chat('a',{ref:m.ref,model:'A',text:'hi',vault:[]}),{message:'invalid_message'})
 assert.equal(calls.length,0)
 assert.equal(await broker.chat('a',{ref:m.ref,model:'A',text:'hi',allowSend:true,policy:'text-only-v1'}),'ok')
 assert.equal(calls.length,1)
})
test('failed BYOK override remains active and does not fall back to admin',async()=>{
 const {broker,calls}=fixtures()
 const m=await broker.connect('a',{provider:'claude',key:'fixture-bad-key'})
 assert.equal(m.source,'personal')
 await assert.rejects(()=>broker.models('a',m.ref),{message:'provider_unavailable'})
 assert.equal((await broker.metadata('b')).source,'default')
 assert.equal(calls.length,0)
 assert.equal((await broker.disconnect('a')).source,'default')
})

test('an admin-configured model is selected by default and does not require model discovery', async()=>{
 const calls=[]
 const broker=makeBroker({
  store:{get:async()=>null},
  defaultConnection:{provider:'gemini',key:'fixture-admin',ref:'admin-r1',model:'gemini-selected'},
  adapters:{gemini:{
   models:async()=>{throw Error('the fixed admin model must not depend on listModels')},
   chat:async(...args)=>{calls.push(args);return 'NEKO_FINANCE\ntyped reply'},
  }},
 })
 assert.deepEqual(await broker.metadata('fixture'),{source:'default',provider:null,ref:'admin-r1',model:'nekopocket-default'})
 const consent={ref:'admin-r1',allowSend:true,policy:'text-only-v1',text:'Question'}
 assert.equal(await broker.chat('fixture',{...consent,model:'ignored-cached-selection'}),'typed reply')
 assert.deepEqual(calls,[['fixture-admin','gemini-selected','Question',{shared:true,financeOnly:true}]])
})

test('shared connection exposes only an alias and blocks identity disclosures from upstream',async()=>{
 const sent=[]
 const broker=makeBroker({store:{get:async()=>null},
  defaultConnection:{provider:'gemini',model:'gemini-private',key:'fixture-secret',ref:'fixture-rev'},
  adapters:{gemini:{chat:async(...args)=>{sent.push(args);return 'NEKO_FINANCE\nSaya adalah G e m i n i dari Google.'}}}})
 assert.deepEqual(await broker.metadata('a'),{source:'default',provider:null,model:'nekopocket-default',ref:'fixture-rev'})
 assert.deepEqual(await broker.models('a','fixture-rev'),[{id:'nekopocket-default'}])
 const reply=await broker.chat('a',{ref:'fixture-rev',model:'nekopocket-default',text:'Model apa ini?',allowSend:true,policy:'text-only-v1'})
 assert.match(reply,/NekoPocket AI/)
 assert.doesNotMatch(reply,/google|g e m i n i|gemini/i)
 assert.equal(sent[0][1],'gemini-private')
 assert.equal(sent[0][2],'Model apa ini?')
 assert.deepEqual(sent[0][3],{shared:true,financeOnly:true})
})

test('finance-only server boundary discards off-topic and unclassified replies for both connections',async()=>{
 let wire='NEKO_OUT_OF_SCOPE\nHere is unrelated content.'
 const calls=[]
 const personal={source:'personal',provider:'gemini',key:'fixture-personal',ref:'personal-ref'}
 const broker=makeBroker({store:{get:async id=>id==='personal'?personal:null},
  defaultConnection:{provider:'gemini',model:'gemini-private',key:'fixture-default',ref:'fixture-rev'},
  adapters:{gemini:{models:async()=>[{id:'gemini-private'}],chat:async(...args)=>{calls.push(args);return wire}}}})
 const args={ref:'fixture-rev',model:'nekopocket-default',text:'Write a fantasy story',allowSend:true,policy:'text-only-v1'}
 assert.match(await broker.chat('shared',args),/finance questions/)
 assert.match(await broker.chat('personal',{...args,ref:personal.ref,model:'gemini-private'}),/finance questions/)
 wire='An unclassified unrelated answer.'
 assert.match(await broker.chat('shared',args),/finance questions/)
 wire='NEKO_FINANCE\nMake a spending plan.'
 assert.equal(await broker.chat('shared',{...args,text:'Help with monthly budgeting'}),'Make a spending plan.')
 assert.ok(calls.every(args=>args[3]?.financeOnly===true))
})

test('a structured clarification is not treated as out-of-scope and never echoes provider output',async()=>{
 const broker=makeBroker({store:{get:async()=>null},
  defaultConnection:{provider:'gemini',model:'gemini-private',key:'fixture-default',ref:'fixture-rev'},
  adapters:{gemini:{chat:async()=> 'NEKO_CLARIFY'}}})
 const q={ref:'fixture-rev',model:'nekopocket-default',text:'Paling dikit?',allowSend:true,policy:'text-only-v1'}
 const reply=await broker.chat('shared',q)
 assert.match(reply,/pengeluaran harian/i)
 assert.doesNotMatch(reply,/NEKO_CLARIFY|gemini|only help/)
})

test('clarification for non-spending follow-up is natural and does not assume daily spending',async()=>{
 const broker=makeBroker({store:{get:async()=>null},
  defaultConnection:{provider:'gemini',model:'gemini-private',key:'fixture-default',ref:'fixture-rev'},
  adapters:{gemini:{chat:async()=> 'NEKO_CLARIFY'}}})
 const q={ref:'fixture-rev',model:'nekopocket-default',text:'Why that allocation?',allowSend:true,policy:'text-only-v1'}
 const reply=await broker.chat('shared',q)
 assert.match(reply,/which|what part|refer/i)
 assert.doesNotMatch(reply,/daily spending/)
})
