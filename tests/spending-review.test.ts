import {it,expect} from 'vitest';
import {privateFixture} from './contextual-finance-fixture';
import {runFinancePlan,taskForLocalAnswer} from '../src/ai/contextualFinanceAgent';
import {localVaultIntent} from '../src/ai/localVaultAnswers';
import {buildNaturalFinanceEvidence,renderNaturalFinanceReply,transportNaturalEvidence} from '../src/ai/naturalFinance';
const now=new Date(2027,0,2,17).getTime();
const question='Is this month spend good?';
const plan={task:'spend_total',scope:'none',period:'this_month',transition:'new',presentation:'recommendations',language:'en'};
const fixture=()=>{
 const ctx=privateFixture();
 const row=(date:Date,amount:number,category='Food',currency='MYR')=>({timestamp:date.getTime(),baseAmount:amount,baseCurrency:currency,originalCurrency:currency,originalAmount:amount,category,merchant:'Private shop'});
 ctx.expenses=[row(new Date(2027,0,1,9),100),row(new Date(2027,0,2,10),87.2),row(new Date(2027,0,2,10),2000,'Transfer'),row(new Date(2027,0,2,9),5000,'Income'),row(new Date(2026,11,1,10),240),row(new Date(2026,11,2,10),60),row(new Date(2026,11,3,10),900)] as any;
 ctx.budgets=[{id:'private',category:'Food',cap:1000,period:'monthly'}] as any;
 return ctx;
};
it('routes a spending assessment to relevant monthly evidence even when an old planner returns only a total',()=>{
 const ctx=fixture();
 const r=runFinancePlan(plan,question,[],ctx,now);
 expect(r.kind).toBe('local');if(r.kind!=='local')return;
 expect(r.state.frame.task).toBe('spend_review');
 expect(r.text).toContain('187.20');
 expect(r.text).toContain('300.00');
 expect(r.text).toMatch(/early|day 2|2 of 31/i);
 const e=buildNaturalFinanceEvidence(r.state,ctx,now)!;
 expect(e.facts.spend_total).toBe(187.2);expect(e.facts.spend_count).toBe(2);
 expect(e.facts.spend_previous_comparable).toBe(300);
 expect(e.facts.spend_days_elapsed).toBe(2);expect(e.facts.spend_month_days).toBe(31);
 expect(e.facts.budget_1_cap).toBe(1000);expect(e.facts.budget_1_spent).toBe(187.2);
 expect(JSON.stringify(transportNaturalEvidence(e))).not.toMatch(/Private shop|private|Food|5000|2000/);
 expect(renderNaturalFinanceReply('You have spent RM187.20 so far, compared with RM300 during the same part of last month. Your recorded spend is lower, but it is too early to assess the full month.',e)).not.toBeNull();
 expect(renderNaturalFinanceReply('You spent RM500.',e)).toBeNull();
});
it('recognizes explicit review locally, without a model or dependent prior topic',()=>{
 expect(taskForLocalAnswer(question,[],localVaultIntent(question),null)?.frame.task).toBe('spend_review');
});
it('when no comparative history or budget exists, avoids declaring spending healthy',()=>{
 const ctx=fixture();ctx.budgets=[];ctx.expenses=ctx.expenses.filter(x=>x.timestamp>=new Date(2027,0,1).getTime());
 const r=runFinancePlan(plan,question,[],ctx,now);expect(r.kind).toBe('local');if(r.kind!=='local')return;
 expect(r.text).toMatch(/not enough|cannot|can’t|too early/i);
 const e=buildNaturalFinanceEvidence(r.state,ctx,now)!;
 expect(e.facts.spend_previous_comparable).toBeUndefined();
 expect(e.facts.budget_1_cap).toBeUndefined();
});
it('synthesis refuses invented totals and ungrounded advice while preserving useful analysis',()=>{
 const r=runFinancePlan(plan,question,[],fixture(),now);if(r.kind!=='local')throw Error('not local');
 const e=buildNaturalFinanceEvidence(r.state,fixture(),now)!;
 expect(renderNaturalFinanceReply('Everything looks good. Keep going.',e)).toBeNull();
 expect(renderNaturalFinanceReply('You spent [[spend_total]] over day [[spend_days_elapsed]] of [[spend_month_days]].',e)).toContain('day 2 of 31');
 expect(renderNaturalFinanceReply('You spent RM999.',e)).toBeNull();
});
it('excluded currencies and missing prior coverage cannot support a comparison',()=>{
 const ctx=fixture();
 ctx.expenses.push({timestamp:new Date(2026,11,2,10).getTime(),category:'Food',baseCurrency:'USD',baseAmount:900,originalCurrency:'USD',originalAmount:900} as any);
 const r=runFinancePlan(plan,question,[],ctx,now);if(r.kind!=='local')throw Error('not local');
 expect(buildNaturalFinanceEvidence(r.state,ctx,now)?.facts.spend_previous_comparable).toBeUndefined();
});
it('supplies derived percentages, so the provider can explain pace without inventing numbers',()=>{
 const r=runFinancePlan(plan,question,[],fixture(),now);if(r.kind!=='local')throw Error('not local');
 const e=buildNaturalFinanceEvidence(r.state,fixture(),now)!;
 expect(e.facts.spend_change_pct).toBe(-37.6);
 expect(e.facts.budget_1_pct).toBe(18.72);
 expect(renderNaturalFinanceReply('You have spent RM187.20, 38% less than the comparable period, and used about 19% of the budget.',e)).not.toBeNull();
});
it('retains a spending review across an explicit period-only follow-up rather than changing topic or asking totals',async()=>{
 const {offlineFinancePlan}=await import('../src/ai/contextualFinanceAgent');
 const state={frame:{v:1 as const,task:'spend_review' as const,scope:'none' as const,period:'this_month' as const}};
 expect(offlineFinancePlan('What about last month?',state)).toMatchObject({task:'spend_review',period:'last_month',transition:'revise'});
 expect(offlineFinancePlan('What about my portfolio?',state)).toBeNull();
});
it('rejects unsolicited mixed-script response from the real provider and wrong currency labels for a MYR review',()=>{
 const r=runFinancePlan(plan,question,[],fixture(),now);if(r.kind!=='local')throw Error('not local');
 const e=buildNaturalFinanceEvidence(r.state,fixture(),now)!;
 expect(renderNaturalFinanceReply('这个月的支出表现不错 compared to the same period last month 300元. Spending is RM187.20.',e,question)).toBeNull();
 expect(renderNaturalFinanceReply('Spending is [[spend_total]], or CNY 187.20.',e,question)).toBeNull();
 expect(renderNaturalFinanceReply('You spent [[spend_total]]. It is early in the month.',e,question)).not.toBeNull();
});
it('uses the prior calendar month and compares it with the full preceding calendar month',()=>{
 const ctx=fixture();ctx.expenses.push({timestamp:new Date(2026,10,3,10).getTime(),category:'Food',baseCurrency:'MYR',baseAmount:600} as any);
 const prior={frame:{v:1,task:'spend_review',scope:'none',period:'this_month'}};
 const r=runFinancePlan({...plan,period:'last_month',transition:'revise',presentation:'brief'},'What about last month?',[{role:'coach',text:'prior',financeTask:prior}],ctx,now);
 expect(r.kind).toBe('local');if(r.kind!=='local')return;
 expect(r.state.frame.period).toBe('last_month');
 expect(r.state.frame.task).toBe('spend_review');
 const e=buildNaturalFinanceEvidence(r.state,ctx,now)!;
 expect(e.facts.spend_total).toBe(1200);expect(e.facts.spend_previous_comparable).toBe(600);
 expect(e.facts.budget_1_cap).toBeUndefined(); // current budget is not historical evidence
});
