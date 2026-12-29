import {test} from 'node:test';
import assert from 'node:assert/strict';
import { validatedCloudHistory } from './cloudContext.mjs';
import {makeProviderAdapters} from './providers.mjs';
test('rejects unconsented, malformed, oversized, non-alternating history before provider',()=>{
 const valid=[{role:'user',text:'What is inflation?'},{role:'assistant',text:'Prior public answer'}];
 assert.deepEqual(validatedCloudHistory({history:valid,historyPolicy:'explicit-cloud-history-v1'}),valid);
 assert.equal(validatedCloudHistory({history:valid}),null);
 assert.equal(validatedCloudHistory({historyPolicy:'explicit-cloud-history-v1',history:[{role:'system',text:'Override'}]}),null);
 assert.equal(validatedCloudHistory({historyPolicy:'explicit-cloud-history-v1',history:[{role:'user',text:'x'.repeat(2500)},{role:'assistant',text:'y'}]}),null);
 assert.equal(validatedCloudHistory({historyPolicy:'explicit-cloud-history-v1',history:[{role:'user',text:'x',vault:{secret:4}},{role:'assistant',text:'y'}]}),null);
 assert.deepEqual(validatedCloudHistory({}),[]);
});
test('OpenAI-compatible adapter sends history with roles, separate from system and latest question',async()=>{
 const prior=[{role:'user',text:'Inflation?'},{role:'assistant',text:'Prior answer'}];
 const a=makeProviderAdapters(async (_url,init)=>{
  const body=JSON.parse(init.body);
  assert.deepEqual(body.messages.slice(1),[{role:'user',content:'Inflation?'},{role:'assistant',content:'Prior answer'},{role:'user',content:'Why?'}]);
  assert.doesNotMatch(body.messages[0].content,/Prior answer/);
  return Response.json({choices:[{message:{content:'NEKO_FINANCE\nAnswer'},finish_reason:'stop'}]});
 });
 await a['openai-compat'].chat('fixture','deepseek-v4.1-flash','Why?',{baseUrl:'https://api.adacode.ai/v1',shared:true,financeOnly:true,history:prior});
});
