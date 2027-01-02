import {describe,it,expect} from 'vitest';
import {privateFixture,NOW} from './contextual-finance-fixture';
import {buildNaturalFinanceEvidence,renderNaturalFinanceReply,naturalConsentMatches,naturalDecisionFor,transportNaturalEvidence} from '../src/ai/naturalFinance';
const state={frame:{v:1 as const,task:'portfolio_recommendations' as const,scope:'combined' as const,period:'current' as const},goal:'retirement' as const,years:15};
describe('Natural Finance AI',()=>{
 it('shares only portfolio aggregates and verified goal, including pending investments precisely once',()=>{
  const e=buildNaturalFinanceEvidence(state,privateFixture(),NOW);
  expect(e?.facts.investment_total).toBe(60000);
  expect(e?.facts.reserve_total).toBe(30000);
  expect(e?.facts.combined_total).toBe(90000);
  expect(e?.facts.pending_contributions).toBe(2000);
  expect(e?.facts.investment_pnl).toBeUndefined();
  expect(e?.goal).toBe('retirement');
  expect(e?.facts.years_to_goal).toBe(15);
  expect(JSON.stringify(transportNaturalEvidence(e!))).not.toMatch(/Example|reserve-account|createdAt|holdings|accountId|timestamp/);
 });
 it('renders arbitrary model-authored prose using verified references, rejecting invented figures and unknown references',()=>{
  const e=buildNaturalFinanceEvidence(state,privateFixture(),NOW)!;
  expect(renderNaturalFinanceReply('For retirement, your combined assets are [[combined_total]]. Your [[years_to_goal]]-year horizon changes the decision.',e)).toContain('MYR 90,000.00');
  expect(renderNaturalFinanceReply('You have MYR 123,456.',e)).toBeNull();
  expect(renderNaturalFinanceReply('You have [[not_a_fact]].',e)).toBeNull();
  expect(renderNaturalFinanceReply('I bought BTC for you.',e)).toBeNull();
 });
 it('does not disclose reserve totals for explicitly investment-only question',()=>{
  const e=buildNaturalFinanceEvidence({...state,frame:{...state.frame,task:'portfolio_value',scope:'investments'}},privateFixture(),NOW)!;
  expect(e.facts.reserve_total).toBeUndefined();
  expect(e.facts.combined_total).toBeUndefined();
 });
 it('never treats absent or invalid reserve as zero',()=>{
  const fixture=privateFixture();fixture.emergency=undefined;
  const e=buildNaturalFinanceEvidence(state,fixture,NOW)!;
  expect(e.facts.reserve_total).toBeUndefined();
  expect(e.facts.combined_total).toBeUndefined();
  expect(e.reserveStatus).toBe('not-recorded');
 });
 it('requires consent bound to account, connection model and unlocked chat',()=>{
  const c={subject:'a',scope:'r:m',thread:'chat',epoch:2};
  expect(naturalConsentMatches(c,c)).toBe(true);
  for(const change of [{subject:'b'},{scope:'r:new'},{thread:'other'},{epoch:3}])expect(naturalConsentMatches(c,{...c,...change})).toBe(false);
  expect(naturalConsentMatches(null,c)).toBe(false);
 });
});
it('spending natural evidence uses the same filtered totals; no merchant or transaction row can leave the device',()=>{
 const ctx=privateFixture();
 ctx.expenses=[{timestamp:NOW-3600000,category:'Food',baseCurrency:'MYR',baseAmount:15,merchant:'Private merchant'},{timestamp:NOW-7200000,category:'Transfer',baseCurrency:'MYR',baseAmount:5000,merchant:'Private bank'},{timestamp:NOW-7200000,category:'Food',baseCurrency:'USD',baseAmount:100,originalCurrency:'USD',originalAmount:100,merchant:'Foreign record'}] as any;
 const e=buildNaturalFinanceEvidence({frame:{v:1,task:'spend_total',scope:'none',period:'all'}},ctx,NOW)!;
 expect(e.facts.spend_total).toBe(15);
 expect(e.facts.spend_count).toBe(1);
 expect(e.facts.spend_excluded).toBe(1);
 expect(JSON.stringify(transportNaturalEvidence(e))).not.toMatch(/Private merchant|Private bank|Foreign record|5000|USD/);
});
it('cashflow and retirement tools expose verified aggregates, not raw records',()=>{
 const ctx=privateFixture();ctx.expenses=[{timestamp:NOW-3600000,category:'Income',baseCurrency:'MYR',baseAmount:4000},{timestamp:NOW-7200000,category:'Food',baseCurrency:'MYR',baseAmount:1000}] as any;
 const cf=buildNaturalFinanceEvidence({frame:{v:1,task:'cashflow',scope:'none',period:'current'}},ctx,NOW)!;
 expect(cf.facts.cashflow_surplus).toBe(3000);expect(cf.facts.cashflow_savings_pct).toBe(75);
 const ret=buildNaturalFinanceEvidence({frame:{v:1,task:'retirement',scope:'none',period:'current'}},ctx,NOW)!;
 expect(ret.facts.retirement_target_4).toBe(300000);
});
it('accepts natural model prose quoting rounded verified money and percentages, without duplicate currency/percent labels',()=>{
 const e=buildNaturalFinanceEvidence(state,privateFixture(),NOW)!;
 const text='Your MYR 90,000 combined assets include 33% in the reserve. Equity is 70%. The reserve is MYR [[reserve_total]], and its share is [[reserve_share_pct]]%.';
 const rendered=renderNaturalFinanceReply(text,e);
 expect(rendered).toContain('33.33%');
 expect(rendered).not.toMatch(/%%|MYR MYR/);
 expect(renderNaturalFinanceReply('Your reserve is MYR 99,999.',e)).toBeNull();
 expect(renderNaturalFinanceReply('Your allocation is 99%.',e)).toBeNull();
});
it('does not share a zero emergency target or suggest monthly contribution when there is no supporting data',()=>{
 const e=buildNaturalFinanceEvidence(state,privateFixture(),NOW)!;
 expect(e.facts.reserve_target).toBeUndefined();
 expect(e.facts.month_contributions).toBeUndefined();
});
it('rejects a retirement reply that asks the user to restate holdings the tool already supplied',()=>{
 const e=buildNaturalFinanceEvidence(state,privateFixture(),NOW)!;
 expect(renderNaturalFinanceReply('Having a retirement goal is great! Could you share a bit more about your current portfolio, including the main asset types you hold?',e)).toBeNull();
 expect(renderNaturalFinanceReply('With [[exposure_equity_pct]] in stocks, the retirement horizon matters. The reserve is [[reserve_total]], so check how much is available immediately.',e)).not.toBeNull();
});
it('supports verified derived figures a natural analyst uses',()=>{
 const ctx=privateFixture();ctx.emergency!.targetOverrideBase=12000;ctx.portfolio!.byAccount.find(x=>x.account.id==='d')!.lines[0].holding.assetClass='etf';
 const e=buildNaturalFinanceEvidence(state,ctx,NOW)!;
 expect(e.facts.reserve_invested).toBe(28000);
 expect(e.facts.growth_exposure_pct).toBe(85);
 expect(renderNaturalFinanceReply('Your equities and crypto combined are 85%. Of the reserve, MYR 28,000 is invested.',e)).not.toBeNull();
});
it('restores locally held platform names and verifies otherwise unlabelled numeric table values',()=>{
 const e=buildNaturalFinanceEvidence(state,privateFixture(),NOW)!;
 const reply=renderNaturalFinanceReply('Your portfolio has MYR 60,000.\n\n| Platform | Value (MYR) |\n| --- | ---: |\n| Platform 1 | 44,000 |',e);
 expect(reply).toContain('Example fund');expect(reply).not.toContain('Platform 1');
 expect(renderNaturalFinanceReply('| Platform | Value (MYR) |\n| --- | ---: |\n| Platform 1 | 99,999 |',e)).toBeNull();
});
it('does not push a stress-test script into ordinary investment feedback or goal refinement',()=>{
 const review=buildNaturalFinanceEvidence(state,privateFixture(),NOW)!;
 expect(review.facts.scenario_loss).toBeUndefined();
 expect(review.facts.combined_scenario_loss_pct).toBeUndefined();
 const shock=buildNaturalFinanceEvidence({...state,frame:{...state.frame,task:'portfolio_resilience'}},privateFixture(),NOW)!;
 expect(shock.facts.scenario_loss).toBe(18600);
 expect(shock.facts.combined_scenario_loss_pct).toBe(20.67);
});

it('persisted financial summary permission is explicit, versioned and scoped to account and provider',()=>{
 const p={v:1,subject:'account-a',scope:'connection-a',decision:'allow'};
 expect(naturalDecisionFor(p,'account-a','connection-a')).toBe('allow');
 expect(naturalDecisionFor({...p,decision:'private'},'account-a','connection-a')).toBe('private');
 for(const bad of [null,undefined,true,{...p,v:2},{...p,decision:true},{...p,extra:'invalid'}])expect(naturalDecisionFor(bad,'account-a','connection-a')).toBeNull();
 expect(naturalDecisionFor(p,'account-b','connection-a')).toBeNull();
 expect(naturalDecisionFor(p,'account-a','connection-b')).toBeNull();
});
it('legacy and new encrypted vaults never imply sharing consent; explicit settings survive normalization',async()=>{
 const {emptyVault,healVault}=await import('../src/domain/seed');
 const old=emptyVault();
 expect(naturalDecisionFor(healVault(old).blob.prefs.naturalAiContextConsent,'a','r')).toBeNull();
 const granted=emptyVault({naturalAiContextConsent:{v:1,subject:'a',scope:'r',decision:'allow'}});
 expect(naturalDecisionFor(healVault(JSON.parse(JSON.stringify(granted))).blob.prefs.naturalAiContextConsent,'a','r')).toBe('allow');
});
