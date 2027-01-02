import {describe,it,expect,vi} from 'vitest';
import {contextualPlanSchema,validateContextualPlan,validateTaskFrame,parseContextualPlan,contextualPlannerPrompt} from '../supabase/functions/neko-ai/contextualAgent.mjs';
import {makeNekoAiClient} from '../src/services/nekoAiClient';
const frame={v:1,task:'portfolio_overview',scope:'investments',period:'current'} as const;
const plan={task:'portfolio_overview',scope:'combined',period:'current',transition:'revise',presentation:'brief',language:'en'} as const;
describe('context contract',()=>{
 it('accepts only a bounded structured plan and scope; no financial values, arbitrary output or identifiers',()=>{
  expect(validateContextualPlan(plan)).toEqual(plan);expect(validateTaskFrame(frame)).toEqual(frame);
  for(const bad of [{...plan,amount:98451},{...plan,task:'write_ledger'},{...plan,scope:'bank_account'},{...plan,language:'fr'},{...plan,task:'spend_total',scope:'combined'}])expect(validateContextualPlan(bad)).toBeNull();
  for(const bad of [{...frame,accountId:'secret'},{...frame,history:['secret']},{...frame,task:'other'},{...frame,scope:'combined',period:'last_month'}])expect(validateTaskFrame(bad)).toBeNull();
  expect(contextualPlanSchema.additionalProperties).toBe(false);
 });
 it('accepts exactly JSON fallback, never freeform output claiming vault knowledge',()=>{
  expect(parseContextualPlan(JSON.stringify(plan))).toEqual(plan);
  expect(parseContextualPlan('Based on your vault: Total USD 39,674')).toBeNull();
  expect(parseContextualPlan(JSON.stringify({...plan,amount:500}))).toBeNull();
  expect(contextualPlannerPrompt(frame)).toContain('portfolio_overview');
 });
 it('client sends enum frame only, rejects arbitrary local data before fetch',async()=>{
  const sent=vi.fn(async()=>Response.json({lookup:{name:'plan_finance_turn',args:plan}}));
  const client=makeNekoAiClient(async()=> 'synthetic-token',sent as unknown as typeof fetch);
  await client.contextualPlan('test-ref','test-model','Include the emergency reserve',frame);
  const body=JSON.parse((sent.mock.calls[0] as any)[1].body);
  expect(body).toEqual({ref:'test-ref',model:'test-model',text:'Include the emergency reserve',allowSend:true,policy:'text-only-v1',toolPolicy:'contextual-agent-v1',taskFrame:frame});
  await expect(client.contextualPlan('test-ref','test-model','Include reserve',{...frame,privateValue:123} as any)).rejects.toThrow();
  expect(sent).toHaveBeenCalledTimes(1);
 });
});
