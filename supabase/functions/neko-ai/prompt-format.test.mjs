import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FINANCE_PROMPT_VERSION,financePrompt } from './prompt.mjs';
test('cloud prompt never invents personal allocation and describes Markdown rows',()=>{
 assert.equal(FINANCE_PROMPT_VERSION,'finance-v4.1');
 assert.match(financePrompt,/never invent holdings/);
 assert.match(financePrompt,/one data row per newline/);
 assert.match(financePrompt,/right-align numeric columns/);
 assert.match(financePrompt,/direct answer first/i);
 assert.match(financePrompt,/never invent.*citations/i);
 assert.match(financePrompt,/different perspectives/i);
 assert.match(financePrompt,/EVERY reply, including follow-ups/);
 assert.match(financePrompt,/verified calculation values/);
});
