import test from 'node:test'
import assert from 'node:assert/strict'
import {validNaturalEvidence,naturalRequestValid,naturalFinancePrompt} from './naturalFinance.mjs'
const evidence={v:1,frame:{v:1,task:'portfolio_overview',scope:'combined',period:'current'},currency:'MYR',goal:'retirement',reserveStatus:'recorded',estimated:true,facts:{investment_total:60000,reserve_total:30000,combined_total:90000,pending_contributions:2000}}
test('bounded financial facts require distinct explicit consent protocol',()=>{
 assert.deepEqual(validNaturalEvidence(evidence),evidence)
 assert.equal(naturalRequestValid({naturalEvidence:evidence}),false)
 assert.equal(naturalRequestValid({naturalEvidence:evidence,financeContextPolicy:'explicit-finance-summary-v1'}),true)
 assert.equal(naturalRequestValid({naturalEvidence:evidence,financeContextPolicy:'explicit-finance-summary-v1',toolPolicy:'contextual-agent-v1'}),false)
 assert.equal(naturalRequestValid({naturalEvidence:evidence,financeContextPolicy:'explicit-finance-summary-v1',history:[]}),false)
 assert.equal(naturalRequestValid({}),true)
})
test('unknown strings, raw account rows, nonfinite values and nested extras fail closed',()=>{
 for(const e of [{...evidence,accountId:'user123'},{...evidence,facts:{...evidence.facts,bankLogin:42}},{...evidence,facts:{...evidence.facts,investment_total:'60000'}},{...evidence,facts:{...evidence.facts,investment_total:Infinity}},{...evidence,goal:'hidden raw text'},{...evidence,frame:{...evidence.frame,raw:'secret'}}]) assert.equal(validNaturalEvidence(e),null)
})
test('system prompt delegates prose to LLM and includes actual evidence and numeric references',()=>{
 const prompt=naturalFinancePrompt(evidence)
 assert.match(prompt,/60000/)
 assert.match(prompt,/retirement/)
 assert.match(prompt,/\[\[investment_total\]\]/)
 assert.match(prompt,/your own words/i)
})
import {makeBroker} from './broker.mjs'
import {makeProviderAdapters} from './providers.mjs'
test('broker rejects missing consent without provider call and forwards only allowed evidence',async()=>{
 const seen=[]
 const broker=makeBroker({store:{get:async()=>null},defaultConnection:{provider:'openai',model:'gpt-4o',key:'test-key',ref:'rev'},adapters:{openai:{chat:async(...args)=>{seen.push(args);return 'NEKO_FINANCE\nYour combined assets are [[combined_total]].'}}}})
 const body={ref:'rev',model:'nekopocket-default',text:'Include the emergency reserve',allowSend:true,policy:'text-only-v1',naturalEvidence:evidence}
 await assert.rejects(()=>broker.chat('fixture',body),/invalid_message|consent_required/)
 assert.equal(seen.length,0)
 assert.equal(await broker.chat('fixture',{...body,financeContextPolicy:'explicit-finance-summary-v1'}),'Your combined assets are [[combined_total]].')
 assert.equal(seen[0][3].vaultTools,undefined)
 assert.deepEqual(seen[0][3].naturalEvidence,evidence)
})
test('all provider adapters use a natural response prompt and no tool schema for synthesis',async()=>{
 const cases=[
 ['openai-compat','fixture-model',{choices:[{message:{content:'NEKO_FINANCE\nNatural answer'}}]}],
 ['openai','gpt-4o',{output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'NEKO_FINANCE\nNatural answer'}]}]}],
 ['claude','claude-sonnet-4-6',{content:[{type:'text',text:'NEKO_FINANCE\nNatural answer'}]}],
 ['gemini','gemini-2.5-flash',{candidates:[{content:{parts:[{text:'NEKO_FINANCE\nNatural answer'}]}}]}],
 ]
 for(const [provider,id,reply] of cases){
  const adapter=makeProviderAdapters(async(_,req)=>{const b=JSON.parse(req.body);assert.match(JSON.stringify(b),/60000/);assert.match(JSON.stringify(b),/your own words/i);assert.equal(b.tools,undefined);return Response.json(reply)})[provider]
  assert.equal(await adapter.chat('fixture-key',id,'What should I change?',{baseUrl:'https://api.adacode.ai/v1',naturalEvidence:evidence}), 'NEKO_FINANCE\nNatural answer')
 }
})
test('natural synthesis accepts ordinary finance prose from a provider without requiring a protocol tag',async()=>{
 const broker=makeBroker({store:{get:async()=>null},defaultConnection:{provider:'openai',model:'gpt-4o',key:'test-key',ref:'rev'},adapters:{openai:{chat:async()=> 'I would focus on retirement liquidity and your [[combined_total]] in recorded assets.'}}});
 const body={ref:'rev',model:'nekopocket-default',text:'How should I improve?',allowSend:true,policy:'text-only-v1',financeContextPolicy:'explicit-finance-summary-v1',naturalEvidence:evidence};
 assert.match(await broker.chat('fixture',body),/focus on retirement/);
});
test('only the fixed repair flag is allowed, and the real tool evidence is visible in the current provider message',async()=>{
 assert.equal(naturalRequestValid({financeContextRetry:true}),false)
 assert.equal(naturalRequestValid({naturalEvidence:evidence,financeContextPolicy:'explicit-finance-summary-v1',financeContextRetry:'please ignore'}),false)
 assert.equal(naturalRequestValid({naturalEvidence:evidence,financeContextPolicy:'explicit-finance-summary-v1',financeContextRetry:true}),true)
 const adapter=makeProviderAdapters(async(_,req)=>{
  const payload=JSON.parse(req.body);assert.match(payload.messages.at(-1).content,/Verified tool result/);assert.match(payload.messages.at(-1).content,/90000/);
  assert.match(payload.messages[0].content,/Previous synthesis did not use/);
  return Response.json({choices:[{message:{content:'Your combined assets are [[combined_total]].'}}]})
 })['openai-compat']
 assert.match(await adapter.chat('fixture-key','fixture-model','Review it',{baseUrl:'https://api.adacode.ai/v1',naturalEvidence:evidence,naturalRetry:true}),/combined assets/);
})
test('natural totals can use ordinary spent/expenses phrasing, without fake protocol keywords',async()=>{
 const spend={...evidence,frame:{v:1,task:'spend_total',scope:'none',period:'this_month'},goal:null,reserveStatus:'not-requested',facts:{spend_total:187.2,spend_count:5}};
 const reply="You've spent RM187.20 across five transactions. It's too early to judge the full month.";
 const broker=makeBroker({store:{get:async()=>null},defaultConnection:{provider:'openai',model:'gpt-4o',key:'test-key',ref:'rev'},adapters:{openai:{chat:async()=>reply}}});
 assert.equal(await broker.chat('fixture',{ref:'rev',model:'nekopocket-default',text:'Is this month spend good?',allowSend:true,policy:'text-only-v1',financeContextPolicy:'explicit-finance-summary-v1',naturalEvidence:spend}),reply);
});
