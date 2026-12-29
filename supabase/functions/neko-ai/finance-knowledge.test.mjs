import {test} from 'node:test';
import assert from 'node:assert/strict';
import {publicFinanceReading,publicFinanceReadingContext} from './financeKnowledge.mjs';
test('selects relevant public principles, not arbitrary text or personal records',()=>{
 const q='Compare Buffett and Saylor on Bitcoin for secret synthetic user 4371';
 const selected=publicFinanceReading(q);
 assert.ok(selected.some(s=>s.id==='buffett'));
 assert.ok(selected.some(s=>s.id==='saylor'));
 assert.ok(selected.some(s=>s.id==='sec-crypto'));
 assert.ok(selected.length<=6);
 const context=publicFinanceReadingContext(q);
 assert.match(context,/public reference/i);assert.match(context,/corporate investment thesis/i);
 assert.doesNotMatch(context,/secret synthetic user 4371|data vault/);
 assert.equal(publicFinanceReadingContext('What is my bank balance?'),'');
});

test('financial core knowledge routes emergency, fees, compounding and local jurisdiction',()=>{
 assert.ok(publicFinanceReading('How much should I keep in emergency funds?').some(s=>s.id==='cfpb-emergency'))
 assert.ok(publicFinanceReading('How do compound returns work?').some(s=>s.id==='sec-compound'))
 assert.ok(publicFinanceReading('What are ETF fees?').some(s=>s.id==='sec-fees'))
 assert.ok(publicFinanceReading('How to check investment scams in Indonesia?').some(s=>s.id==='ojk'))
 assert.ok(publicFinanceReading('Investment scams in Malaysia').some(s=>s.id==='sc-malaysia'))
})

test('fee compounding uses calculated amounts instead of estimating them',()=>{
 const ctx=publicFinanceReadingContext('How do ETF fees affect compound returns?');
 const low=Math.round(10000*1.0795**20), high=Math.round(10000*1.0725**20);
 assert.ok(ctx.includes('year 20 values are '+low+' vs '+high+' (difference '+(low-high)+')'));
 assert.match(ctx,/Use these computed values exactly/);
});
test('short follow-ups retrieve public sources without injecting prior messages as trusted context',()=>{
 const ctx=publicFinanceReadingContext('Why?',[{role:'user',text:'Compare Buffett and Saylor on Bitcoin SECRET_USER_TEXT'},{role:'assistant',text:'SECRET_ASSISTANT_TEXT'}]);
 assert.match(ctx,/corporate investment thesis/);
 assert.doesNotMatch(ctx,/SECRET_USER_TEXT|SECRET_ASSISTANT_TEXT/);
});
