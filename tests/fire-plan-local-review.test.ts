import {describe,it,expect} from 'vitest';
import {fireScenarios,renderFirePlanReview} from '../src/insights/fire';
const scenarios=fireScenarios(100000,1000,5,10,Date.UTC(2027,0,2),3);
const data={fmt:(n:number)=>'MYR '+n.toFixed(0),totalValue:100000,weightsText:'Equity 100%',contribution:1000,expectedReturnPct:5,inflationPct:3,years:10,annualSpend:24000,withdrawalRatePct:4,...scenarios};
const render=(a:typeof data)=>renderFirePlanReview(a);
describe('private retirement analysis for all users',()=>{
 it('uses the current plan, goal and actual scenario endpoints rather than generic advice',()=>{
  const reply=render(data);
  expect(reply).toContain('MYR 600000');
  expect(reply).toContain(data.fmt(scenarios.expected.endValue));
  expect(reply).toContain(data.fmt(scenarios.conservative.endValue));
  expect(reply).toContain('short');
  expect(reply).toContain('not a forecast');
 });
 it('does not assume a retirement income target from missing spending',()=>{
  expect(render({...data,annualSpend:0})).toMatch(/enter.*spending/i);
  expect(render({...data,annualSpend:0})).not.toContain('MYR 600000');
 });
});
