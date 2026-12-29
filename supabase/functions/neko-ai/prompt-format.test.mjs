import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FINANCE_PROMPT_VERSION,financePrompt } from './prompt.mjs';
test('cloud prompt never invents personal allocation and describes Markdown rows',()=>{
 assert.equal(FINANCE_PROMPT_VERSION,'finance-v3');
 assert.match(financePrompt,/never invent holdings/);
 assert.match(financePrompt,/one data row per newline/);
 assert.match(financePrompt,/right-align numeric columns/);
});
