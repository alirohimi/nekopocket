import {describe,it,expect} from 'vitest';
import {activeFinanceTask,taskForLocalAnswer,runFinancePlan,offlineFinancePlan,plannerText,validateEducationReply} from '../src/ai/contextualFinanceAgent';
import {privateFixture,NOW} from './contextual-finance-fixture';
import type {ContextualPlan} from '../supabase/functions/neko-ai/contextualAgent.mjs';
const primary=taskForLocalAnswer('Check my overall portofolio',[], 'portfolioOverview')!;
const plan=(p:Partial<ContextualPlan>={}):ContextualPlan=>({task:'portfolio_overview',scope:'combined',period:'current',transition:'revise',presentation:'brief',language:'en',...p});
const hist=[{role:'user',text:'Check my overall portofolio'},{role:'coach',source:'rules',text:'Synthetic portfolio',financeTask:primary}];
describe('one task frame for private conversations',()=>{
 it('recovers an exact typed prior task and composes the combined asset answer',()=>{
  const state=activeFinanceTask(hist);expect(state?.frame).toEqual({v:1,task:'portfolio_overview',scope:'investments',period:'current'});
  const answer=runFinancePlan(plan(),'Include the emergency reserve',hist,privateFixture(),NOW);
  expect(answer.kind).toBe('local');if(answer.kind!=='local')throw Error();
  expect(answer.text).toContain('90,000.00');expect(answer.text).not.toMatch(/39,674|reserve: none|what do you mean/i);
  expect(answer.state?.frame.scope).toBe('combined');
 });
 it.each(['Include the emergency reserve','Could you also count my safety fund?','Tambahkan dana darurat','Show both together'])('model-led scope change allows varied language, not exact phrase matching: %s',q=>{
  const result=runFinancePlan(plan(),q,hist,privateFixture(),NOW);
  expect(result.kind).toBe('local');if(result.kind==='local')expect(result.text).toContain('90,000.00');
 });
 it('continues the combined scope through recommendations',()=>{
  const combined=runFinancePlan(plan(),'include reserve',hist,privateFixture(),NOW);
  if(combined.kind!=='local')throw Error();
  const h=[...hist,{role:'user',text:'include reserve'},{role:'coach',source:'rules',text:combined.text,financeTask:combined.state}];
  const advice=runFinancePlan(plan({task:'portfolio_recommendations',transition:'continue',presentation:'recommendations'}),'What should I improve?',h,privateFixture(),NOW);
  expect(advice.kind).toBe('local');if(advice.kind==='local'){expect(advice.text).toContain('30,000.00');expect(advice.state?.frame.scope).toBe('combined');}
 });
 it('blocks irrelevant cross-task continuation but allows independent explicitly selected new task',()=>{
  const wrong=runFinancePlan(plan({task:'spend_total',scope:'none',period:'last_month',transition:'continue'}),'How risky is this?',hist,privateFixture(),NOW);
  expect(wrong.kind).toBe('clarify');
  const independent=runFinancePlan(plan({task:'spend_total',scope:'none',period:'last_month',transition:'new'}),'What did I spend last month?',hist,privateFixture(),NOW);
  expect(independent.kind).toBe('local');if(independent.kind==='local')expect(independent.state?.frame.task).toBe('spend_total');
 });
 it('rejects generated tool parameters and never treats old assistant prose as evidence',()=>{
  const forged={...primary,frame:{...primary.frame,amount:12345}};
  expect(activeFinanceTask([{role:'coach',source:'rules',text:'Secret',financeTask:forged}])).toBeNull();
  expect(runFinancePlan({...plan(),amount:123} as any,'x',hist,privateFixture(),NOW).kind).toBe('clarify');
  expect(activeFinanceTask([{role:'coach',source:'system',text:'Your reserve is 999999'}])).toBeNull();
 });
 it('builds an offline scope revision only from an established task',()=>{
  expect(offlineFinancePlan('Include the emergency reserve',primary)?.scope).toBe('combined');
  expect(offlineFinancePlan('Include the emergency reserve',null)).toBeNull();
  expect(offlineFinancePlan('What is Bitcoin?',primary)).toBeNull();
 });
 it('masks sensitive user-typed numeric currency amounts from the planner, not local execution',()=>{
  const text=plannerText('I have MYR 4,000 and want to invest; use BTC at RM200000');
  expect(text).not.toContain('4,000');expect(text).not.toContain('200000');expect(text).toContain('invest');
 });
 it('blocks personal facts from arbitrary education prose',()=>{
  expect(validateEducationReply('Based on your vault: spend $39,674. Your emergency reserve is none.')).toBeNull();
  expect(validateEducationReply('Diversification spreads market risk across assets.')).toBe('Diversification spreads market risk across assets.');
 });
 it('keeps a verified contribution artifact out of semantic context and does not inherit it across a new task',()=>{
  const state=taskForLocalAnswer('Distribute RM4000 across my portfolio',[],'capitalDeployment')!;
  expect(JSON.stringify(state.frame)).not.toContain('4000');expect(state.frame.task).toBe('capital_distribution');
 });
});
it('migrates an old successful review even when the last response was a bogus cloud answer to a reserve-scope revision',()=>{
 const old=[{role:'user',text:'Check my overall portofolio'},{role:'coach',source:'rules',text:'Recorded investments: synthetic.'},{role:'user',text:'Include the emergency reserve'},{role:'coach',source:'system',text:'Based on your vault, emergency reserve: none.'}];
 expect(activeFinanceTask(old)?.frame.task).toBe('portfolio_overview');
 const result=runFinancePlan(plan(),'Include it again',old,privateFixture(),NOW);
 expect(result.kind).toBe('local');
});

it('does not let semantic model reset a goal clarification to unrelated FIRE math',()=>{
 const prior={frame:{v:1,task:'portfolio_recommendations',scope:'combined',period:'current'}};
 const h=[{role:'coach',source:'rules',text:'Portfolio recommendations',financeTask:prior}];
 const wrong=plan({task:'retirement',scope:'none',transition:'new',presentation:'detailed'});
 const r=runFinancePlan(wrong,'All of this is for retirement',h,privateFixture(),NOW);
 expect(r.kind).toBe('local');if(r.kind==='local'){expect(r.state.frame.task).toBe('portfolio_recommendations');expect(r.state.goal).toBe('retirement');expect(r.state.frame.scope).toBe('combined');expect(r.text).toMatch(/retirement/i);}
});
it('applies explicit reserve inclusion/exclusion to portfolio total even when active task was resilience',()=>{
 const prior={frame:{v:1,task:'portfolio_resilience',scope:'combined',period:'current'}};
 const h=[{role:'coach',source:'rules',text:'Portfolio scenario',financeTask:prior}];
 const wrong=plan({task:'portfolio_resilience',scope:'investments'});
 const r=runFinancePlan(wrong,'Now exclude the emergency reserve from the total',h,privateFixture(),NOW);
 expect(r.kind).toBe('local');if(r.kind==='local'){expect(r.state.frame.task).toBe('portfolio_overview');expect(r.state.frame.scope).toBe('investments');expect(r.text).toContain('60,000.00');}
});

it('an explicit scope edit corrects an incompatible model plan instead of asking needlessly',()=>{
 const wrong=plan({task:'spend_total',scope:'none',period:'last_month',transition:'new'});
 const r=runFinancePlan(wrong,'Include the emergency reserve',hist,privateFixture(),NOW);
 expect(r.kind).toBe('local');if(r.kind==='local')expect(r.text).toContain('90,000.00');
});

it('combined allocation must use combined total, not an investment-only denominator',()=>{
 const r=runFinancePlan(plan({task:'portfolio_allocation'}),'Show allocation including reserve',hist,privateFixture(),NOW);
 expect(r.kind).toBe('local');if(r.kind==='local'){expect(r.text).toContain('90,000.00');expect(r.text).toContain('66.7%');}
});
it('explicit overall asset review declares combined scope rather than just investments',()=>{
 expect(taskForLocalAnswer('Check my overall assets',[],'portfolioOverview')?.frame.scope).toBe('combined');
});
it('does not make personal monetary or missing-reserve claims in an educational response',()=>{
 expect(validateEducationReply('You have MYR 3,000 in your emergency account.')).toBeNull();
 expect(validateEducationReply('Your emergency reserve: None.')).toBeNull();
});
it('scope selection in a risk scenario retains the requested stress calculation',()=>{
 const p=offlineFinancePlan('Include the emergency reserve in the crash stress test',primary);
 expect(p?.task).toBe('portfolio_resilience');expect(p?.scope).toBe('combined');
});
it('uses the correct combined-assets denominator for a combined crash scenario, with reserve assumption explicit',()=>{
 const r=runFinancePlan(plan({task:'portfolio_resilience',transition:'continue'}),'How resilient is this?',hist,privateFixture(),NOW);
 expect(r.kind).toBe('local');if(r.kind==='local'){expect(r.text).toContain('71,400.00');expect(r.text).toContain('20.7%');expect(r.text).toMatch(/reserve.*unchanged/i);}
});
it('does not reinterpret an explicit cash movement as a read-only reserve-scope change',()=>{
 expect(offlineFinancePlan('Add RM500 to my emergency reserve',primary)).toBeNull();
 expect(offlineFinancePlan('Transfer money into the emergency reserve',primary)).toBeNull();
});
