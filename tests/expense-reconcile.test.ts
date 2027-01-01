import { describe, expect, it } from 'vitest';
import { parseCaptureFile, mergeCaptureEvents } from '../src/domain/expenseCapture';
import { uniqueStatementMatches, commitReviewedStatement, type ReviewedStatementRow } from '../src/domain/expenseReconcile';
const docId='a'.repeat(64);
const tap={source:'apple-pay',sourceEventId:'e66f78e5-f3f9-41ec-9e29-e55e5a11a201',accountAlias:'Maybank',amountMinor:1500,currency:'MYR',capturedAt:'2027-01-01T03:30:00.000Z',merchant:'SYNTHETIC COFFEE'};
const entries=(...events:unknown[])=>mergeCaptureEvents([],parseCaptureFile(JSON.stringify({version:1,events}))).entries;
const input:ReviewedStatementRow={rowIndex:0,matchEligible:true,expense:{originalAmount:15,originalCurrency:'MYR',fxRate:1,category:'Food & Dining',aiTier:'dictionary',merchant:'Synthetic coffee',paymentMethod:'bank',source:'import',timestamp:Date.parse('2027-01-01T00:00:00Z')}};
describe('statement reconciliation',()=>{
  it('requires the statement account and confident unique same-currency candidate',()=>{
    const e=entries(tap);
    expect(uniqueStatementMatches(e,[input],'Maybank').size).toBe(1);
    expect(uniqueStatementMatches(e,[input],'other bank').size).toBe(0);
    expect(uniqueStatementMatches(e,[{...input,expense:{...input.expense,originalCurrency:'USD'}}],'Maybank').size).toBe(0);
    expect(uniqueStatementMatches(e,[{...input,expense:{...input.expense,timestamp:undefined}}],'Maybank').size).toBe(0);
  });
  it('never arbitrarily matches separate equal-value purchases or two possible statement lines',()=>{
    const e=entries(tap,{...tap,sourceEventId:'e66f78e5-f3f9-41ec-9e29-e55e5a11a202'});
    expect(uniqueStatementMatches(e,[input],'Maybank').size).toBe(0);
    expect(uniqueStatementMatches(entries(tap),[input,{...input,rowIndex:1}],'Maybank').size).toBe(0);
  });
  it('excludes movement, missing date, differing amount/currency and uncertain sources from an automatic link',()=>{
    expect(uniqueStatementMatches(entries(tap),[{...input,matchEligible:false}],'Maybank').size).toBe(0);
    expect(uniqueStatementMatches(entries(tap),[{...input,expense:{...input.expense,originalAmount:14.99}}],'Maybank').size).toBe(0);
  });
  it('creates one confirmed spending record and links the pending capture; repeated imports do not count it twice',()=>{
    const first=commitReviewedStatement([],entries(tap),docId,[input],'MYR','Maybank',Date.now());
    expect(first.expenses).toHaveLength(1);expect(first.expenses[0].baseAmount).toBe(15);
    expect(first.inbox[0].state).toBe('matched');expect(first.inbox[0].expenseId).toBe(first.expenses[0].id);
    const replay=commitReviewedStatement(first.expenses,first.inbox,docId,[input],'MYR','Maybank',Date.now());
    expect(replay.expenses).toEqual(first.expenses);expect(replay.inbox).toEqual(first.inbox);
  });
  it('can link a capture observed after the original statement was imported, without a second spending record',()=>{
    const first=commitReviewedStatement([],[],docId,[input],'MYR','',Date.now());
    const replay=commitReviewedStatement(first.expenses,entries(tap),docId,[input],'MYR','Maybank',Date.now());
    expect(replay.expenses).toHaveLength(1);expect(replay.inbox[0].state).toBe('matched');
  });
  it('never mutates existing history if a changed row collides with an already imported document row',()=>{
    const first=commitReviewedStatement([],[],docId,[input],'MYR','',Date.now());
    const changed={...input,expense:{...input.expense,originalAmount:20}};
    const replay=commitReviewedStatement(first.expenses,entries(tap),docId,[changed],'MYR','Maybank',Date.now());
    expect(replay.expenses[0].baseAmount).toBe(15);expect(replay.inbox[0].state).toBe('pending');
  });
  it('rejects invalid amounts and duplicate row indices rather than committing a partial statement',()=>{
    expect(()=>commitReviewedStatement([],[],docId,[input,input],'MYR','',Date.now())).toThrow();
    expect(()=>commitReviewedStatement([],[],docId,[{...input,expense:{...input.expense,fxRate:0}}],'MYR','',Date.now())).toThrow();
  });
});

it('a one-row bank statement uses signed transaction amount, not ending balance',async()=>{
  const { parseStatementText }=await import('../src/services/statement');
  const result=await parseStatementText('01/01/27 SYNTHETIC COFFEE 15.00- 985.00',{});
  expect(result.lines).toHaveLength(1);
  expect(result.lines[0]).toMatchObject({merchant:'SYNTHETIC COFFEE',amount:15,balance:985,direction:'out'});
});

it('excludes explicit Malaysian stored-value reloads and investment funding, not the actual fares or merchant purchases',async()=>{
  const {parseStatementText,statementDefaultExclusions}=await import('../src/services/statement');
  const text=[
    '01/01/27 TNG EWALLET TOP UP 100.00- 900.00',
    '01/01/27 TOUCH N GO LRT FARE 3.50- 896.50',
    '01/01/27 STASHAWAY INVESTMENT CONTRIBUTION 400.00- 496.50',
    '01/01/27 GRABPAY WALLET RELOAD 50.00- 446.50',
    '01/01/27 GRAB RIDE 12.00- 434.50',
    '01/01/27 TNG EWALLET TOP UP FEE 1.00- 433.50',
    '01/01/27 ATM CASH WITHDRAWAL 30.00- 403.50',
  ].join('\n');
  const {lines}=await parseStatementText(text,{});
  expect(lines).toHaveLength(7);
  expect(statementDefaultExclusions(lines)).toEqual([0,2,3,6]);
  expect(lines.filter((_,i)=>!statementDefaultExclusions(lines).includes(i)).reduce((n,l)=>n+l.amount,0)).toBe(16.5);
});
