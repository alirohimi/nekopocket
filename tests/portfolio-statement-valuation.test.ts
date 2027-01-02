import { describe, expect, it } from 'vitest';
import { withStatementAccountValues, selectInvestmentValuation } from '../src/insights/portfolioStatementValue';
import type { PnlAccount } from '../src/insights/autoinvest';
import type { InvestmentAccount, Contribution } from '../src/domain/types';
import type { PublicStashAwayMarket } from '../src/services/stashawayMarket';

const now=Date.parse('2026-12-17T05:00:00Z');
const fixtureAccount: InvestmentAccount={id:'fund',platformName:'Synthetic USD portfolio',accountType:'robo',
  baseCurrencyValue:2100,lastUpdated:0,initialDepositBase:2500,stashAwayStatement:{portfolioName:'Example',
    statementUsdMyr:4.1,anchor:{asOf:'2026-11-30',verifiedMyr:2400,
      holdings:[{securityId:'GLDM',currency:'USD',units:8}],cash:[{currency:'USD',amount:20}]}}};
const row=(account:InvestmentAccount,valueBase:number):PnlAccount=>({
  account,valueBase,capitalBase:2500,costBase:2350,pnlBase:valueBase-2500,returnPct:(valueBase-2500)/25,
  costPnlBase:valueBase-2350,costReturnPct:(valueBase-2350)/23.5,
});
const market:PublicStashAwayMarket = {prices:[{securityId:'GLDM',currency:'USD',close:70,asOf:'2026-12-16',kind:'closing-price'}],
  rates:[{currency:'USD',myrPerUnit:4.1,asOf:'2026-12-16'}]};
const fund=row(fixtureAccount,2100);
const alternatives = (['cash','crypto','broker','robo'] as const).map((type,i)=>row({
  id:type,accountType:type,platformName:type,baseCurrencyValue:100+i,lastUpdated:0,
},100+i));
describe('Portfolio account values from saved statements',()=>{
  it('uses the same statement estimate for account value, cost and P&L, without editing data',()=>{
    const rows=[fund,...alternatives], snapshot=JSON.stringify(rows);
    const result=withStatementAccountValues(rows,'MYR',[],market,now);
    expect(result[0]).toMatchObject({valueBase:2378,capitalBase:2500,costBase:2350,
      pnlBase:-122,returnPct:-4.88,costPnlBase:28,statementValuationDate:'2026-12-16'});
    for(let i=0;i<alternatives.length;i++)expect(result[i+1]).toBe(alternatives[i]);
    expect(result.reduce((sum,x)=>sum+x.valueBase,0)).toBe(2784);
    expect(JSON.stringify(rows)).toBe(snapshot);
  });
  it('does not overwrite a newer guided calibration with pre-update statement positions',()=>{
    const newer=row({...fixtureAccount,lastBalanceUpdateId:'guided-1',calibHistory:[{at:now-1000,brokerValueBase:2600,predictedValueBase:2378,depositBase:2500}]},2600);
    expect(withStatementAccountValues([newer],'MYR',[],market,now)[0]).toBe(newer);
    expect(selectInvestmentValuation([newer],null,'MYR',[],null,now).accounts[0].valueBase).toBe(2600);
  });
  it('keeps the existing value when prices/rate are missing or the vault currency is unsupported',()=>{
    expect(withStatementAccountValues([fund],'MYR',[],{...market,rates:[]},now)[0]).toBe(fund);
    expect(withStatementAccountValues([fund],'IDR',[],market,now)[0]).toBe(fund);
    expect(withStatementAccountValues([fund],'USD',[],market,now)[0]).toMatchObject({valueBase:580});
  });
  it('does not replace a newer manual broker value or overwrite after known new contributions',()=>{
    const newer=row({...fixtureAccount,brokerValueBase:2300,brokerValueAt:Date.parse('2026-12-17T01:00:00Z')},2300);
    expect(withStatementAccountValues([newer],'MYR',[],market,now)[0]).toBe(newer);
    const old=row({...fixtureAccount,brokerValueBase:2300,brokerValueAt:Date.parse('2026-12-15T01:00:00Z')},2300);
    expect(withStatementAccountValues([old],'MYR',[],market,now)[0]).toMatchObject({valueBase:2378});
    const deposit:Contribution={id:'deposit',accountId:'fund',amount:100,amountBase:100,currency:'MYR',fxRate:1,date:Date.parse('2026-12-10T02:00:00Z')};
    expect(withStatementAccountValues([fund],'MYR',[deposit],market,now)[0]).toBe(fund);
    expect(withStatementAccountValues([fund],'MYR',[{...deposit,accountId:'crypto'}],market,now)[0]).toMatchObject({valueBase:2378});
  });
});


describe('contributions outside the verified valuation anchor',()=>{
 const logged:Contribution={id:'new-funds',accountId:'fund',amount:200,amountBase:200,currency:'MYR',fxRate:1,date:Date.parse('2026-12-16T02:00:00Z')};
 const account={...fixtureAccount,initialDepositBase:2700,calibHistory:[{at:Date.parse('2026-12-15T01:00:00Z'),brokerValueBase:2300,predictedValueBase:2300,depositBase:2500}]};
 const baseline={...row(account,2300),capitalBase:2700,pnlBase:-400,returnPct:-400/2700*100};
 it('counts a new logged contribution as estimated unallocated cash, not market loss, after last broker calibration',()=>{
  const result=selectInvestmentValuation([baseline],null,'MYR',[logged],market,now);
  const a=result.accounts[0];
  expect(a.valueBase).toBe(2500);expect(a.pnlBase).toBe(-200);
  expect(a.contributionReconciliation?.pendingBase).toBe(200);expect(a.contributionReconciliation?.reviewBase).toBe(0);
  expect(a.provenance.stale).toBe(true);expect(result.totalValueBase).toBe(2500);
  expect(baseline.valueBase).toBe(2300);
 });
 it('does not add it again after a later authenticated broker valuation',()=>{
  const updated={...account,calibHistory:[...account.calibHistory,{at:Date.parse('2026-12-17T01:00:00Z'),brokerValueBase:2500,predictedValueBase:2300,depositBase:2700}]};
  const a=selectInvestmentValuation([{...baseline,account:updated,valueBase:2500}],null,'MYR',[logged],market,now).accounts[0];
  expect(a.valueBase).toBe(2500);expect(a.pnlBase).toBeCloseTo(-200,2);
  expect(a.contributionReconciliation?.pendingBase).toBe(0);
 });
 it('does not add a flow after a newer statement that covers it',()=>{
  const record={...fixtureAccount.stashAwayStatement!,anchor:{...fixtureAccount.stashAwayStatement!.anchor,asOf:'2026-12-16',verifiedMyr:2550}};
  const a=selectInvestmentValuation([{...baseline,account:{...account,stashAwayStatement:record}}],null,'MYR',[logged],null,now).accounts[0];
  expect(a.valueBase).toBe(2550);expect(a.pnlBase).toBe(-150);expect(a.contributionReconciliation?.pendingBase).toBe(0);
 });
 it('does not add when a same-day manual snapshot is ambiguous or timestamp missing',()=>{
  const sameDay={...account,calibHistory:[],stashAwayStatement:undefined,brokerValueBase:2500,brokerValueAt:Date.parse('2026-12-16T07:00:00Z')};
  const a=selectInvestmentValuation([{...baseline,account:sameDay,valueBase:2500}],null,'MYR',[logged],null,now).accounts[0];
  expect(a.valueBase).toBe(2500);expect(a.contributionReconciliation?.reviewBase).toBe(200);expect(a.contributionReconciliation?.pendingBase).toBe(0);expect(a.pnlBase).toBeNull();
  const noDate=selectInvestmentValuation([{...baseline,account:{...sameDay,brokerValueAt:undefined}}],null,'MYR',[logged],null,now).accounts[0];
  expect(noDate.valueBase).toBe(2300);expect(noDate.contributionReconciliation?.reviewBase).toBe(200);
 });
 it('supports a manually confirmed included contribution without adding fictitious cash',()=>{
  const a=selectInvestmentValuation([baseline],null,'MYR',[{...logged,valuationIncluded:true}],market,now).accounts[0];
  expect(a.valueBase).toBe(2300);expect(a.contributionReconciliation?.pendingBase).toBe(0);
 });
 it('never adds a direct exchange contribution without an independent dated anchor',()=>{
  const direct={...account,accountType:'crypto' as const,stashAwayStatement:undefined,calibHistory:[]};
  const a=selectInvestmentValuation([{...baseline,account:direct}],null,'MYR',[logged],null,now).accounts[0];
  expect(a.valueBase).toBe(2300);expect(a.contributionReconciliation?.reviewBase).toBe(200);
 });
 it('does not overwrite a newer calibration with an older statement when flows were logged',()=>{
  const a=selectInvestmentValuation([baseline],null,'MYR',[logged],market,now).accounts[0];
  expect(a.valueBase).not.toBe(2378+200);
 });
});

it('does not apply historical gains or losses to a new contribution in an allocation-sleeve portfolio',async()=>{
 const {buildPortfolio}=await import('../src/ai/portfolio');
 const {portfolioPnl}=await import('../src/insights/autoinvest');
 const a:InvestmentAccount={id:'sleeves',platformName:'Synthetic',accountType:'robo',baseCurrencyValue:0,lastUpdated:0,initialDepositBase:12000,calibHistory:[{at:Date.parse('2026-12-15T01:00:00Z'),brokerValueBase:8000,predictedValueBase:8000,depositBase:10000}]};
 const holdings=[{id:'h',accountId:'sleeves',symbol:'ETF',assetClass:'etf' as const,holdingCurrency:'MYR',units:10000,averageEntryPrice:1,currentPriceLocal:1,currentPriceBase:1,isAllocation:true,allocationPct:100,refPrice:100,refFxRate:1}];
 const flow:Contribution={id:'flow',accountId:a.id,amount:2000,amountBase:2000,currency:'MYR',fxRate:1,date:Date.parse('2026-12-16T02:00:00Z')};
 const quotes={ETF:{symbol:'ETF',assetClass:'etf' as const,price:80,currency:'MYR',source:'yahoo' as const,asOf:now}};
 const p=buildPortfolio([a],holdings,quotes,'MYR',()=>1,now,[flow]);
 expect(p.totalValueBase).toBe(8000);
 const v=selectInvestmentValuation(portfolioPnl(p,[a],[flow],{now}).accounts,p,'MYR',[flow],null,now);
 expect(v.totalValueBase).toBe(10000);expect(v.accounts[0].pnlBase).toBe(-2000);
 const {eligibleDeploymentHoldings}=await import('../src/insights/capitalDeployment');
 const input=eligibleDeploymentHoldings({portfolio:p,valuation:v,accounts:[a],holdings,prefs:{baseCurrency:'MYR'},emergency:undefined} as any);
 expect(input?.inputs.find(h=>h.symbol==='Unreconciled contribution')?.valueBase).toBe(2000);
 expect(input?.inputs.find(h=>h.symbol==='ETF')?.valueBase).toBe(8000);
});
