import {describe,it,expect} from 'vitest';
import type {VaultBlob,InvestmentHolding,InvestmentAccount,Contribution,QuoteSnapshot} from '../src/domain/types';
import {buildPortfolio} from '../src/ai/portfolio';
import {portfolioPnl} from '../src/insights/autoinvest';
import {selectInvestmentValuation} from '../src/insights/portfolioStatementValue';
import {guidedSnapshotKey,prepareGuidedReconciliation,type GuidedRequest,type GuidedEvidence} from '../src/insights/guidedReconciliation';
const now=Date.UTC(2027,0,2,3), before=now-86_400_000;
const a=(over:Partial<InvestmentAccount>={}):InvestmentAccount=>({id:'a',platformName:'Example exchange',accountType:'crypto',baseCurrencyValue:0,lastUpdated:before,initialDepositBase:12000,...over});
const h=(over:Partial<InvestmentHolding>={}):InvestmentHolding=>({id:'btc',accountId:'a',symbol:'BTCMYR',assetClass:'crypto',holdingCurrency:'MYR',units:.04,averageEntryPrice:250000,currentPriceLocal:200000,currentPriceBase:200000,...over});
const c=(over:Partial<Contribution>={}):Contribution=>({id:'c1',accountId:'a',amount:2000,amountBase:2000,currency:'MYR',fxRate:1,date:before,...over});
const q:QuoteSnapshot={symbol:'BTCMYR',assetClass:'crypto',price:200000,currency:'MYR',source:'coingecko',asOf:now};
const evidence:GuidedEvidence={base:'MYR',quotes:{BTCMYR:q},rates:{MYR:1,USD:4},allowCalibration:true};
function v(over:Partial<VaultBlob>={}):VaultBlob{return {schema:1,createdAt:before,updatedAt:before,expenses:[],categories:[],accounts:[a()],holdings:[h()],contributions:[c()],prefs:{baseCurrency:'MYR'} as VaultBlob['prefs'],llmKey:'',...over};}
const input=(vault:VaultBlob,over:Partial<GuidedRequest>={}):GuidedRequest=>({accountId:'a',commandId:'cmd-1',expectedKey:guidedSnapshotKey(vault,'a'),mode:'holdings',positions:[{id:'btc',units:.04,averageEntryPrice:250000}],newCash:{currency:'MYR',amount:2000},confirmed:true,...over} as GuidedRequest);
function calc(vault:VaultBlob,e:GuidedEvidence=evidence){const p=buildPortfolio(vault.accounts,vault.holdings,e.quotes,e.base,c=>e.rates[c]??NaN,now,vault.contributions);return selectInvestmentValuation(portfolioPnl(p,vault.accounts,vault.contributions??[],{now,rateToBase:c=>e.rates[c]??NaN}).accounts,p,e.base,vault.contributions??[],null,now);}
describe('atomic guided contribution reconciliation',()=>{
 it('credits reserved order cash, never adds a contribution or changes capital, and computes P&L',()=>{
   const original=v(),req=input(original);const r=prepareGuidedReconciliation(original,req,evidence,now);
   expect(r.ok,r.ok?'':r.error).toBe(true);if(!r.ok)return;
   expect(r.vault.accounts[0].initialDepositBase).toBe(12000);
   expect(r.vault.contributions).toHaveLength(1);expect(r.vault.contributions![0].valuationIncluded).toBe(true);
   expect(r.vault.holdings.map(p=>p.units)).toEqual([.04,2000]);
   expect(calc(r.vault).totalValueBase).toBe(10000);expect(calc(r.vault).accounts[0].pnlBase).toBe(-2000);
   expect(original.holdings).toHaveLength(1);expect(original.contributions![0].valuationIncluded).toBeUndefined();
   const replay=prepareGuidedReconciliation(r.vault,req,evidence,now+1);expect(replay.ok&&replay.vault).toBe(r.vault);
 });
 it('after a fill updates total BTC and average cost and reduces recorded cash, no new deposit',()=>{
   const initial=v({holdings:[h(),h({id:'cash',symbol:'CASH',assetClass:'cash',units:2000,averageEntryPrice:1,currentPriceLocal:1,currentPriceBase:1})],contributions:[c({valuationIncluded:true})]});
   const req=input(initial,{commandId:'filled',positions:[{id:'btc',units:.045,averageEntryPrice:244444.44},{id:'cash',units:990}],newCash:undefined,confirmed:false});
   const r=prepareGuidedReconciliation(initial,req,evidence,now);expect(r.ok,r.ok?'':r.error).toBe(true);if(!r.ok)return;
   expect(r.vault.holdings[0]).toMatchObject({units:.045,averageEntryPrice:244444.44,currentPriceLocal:200000});expect(r.vault.holdings[1].units).toBe(990);
   expect(r.vault.accounts[0].initialDepositBase).toBe(12000);expect(r.vault.contributions).toHaveLength(1);
   expect(calc(r.vault).totalValueBase).toBe(9990);
 });
 it('allows a fully spent cash balance without blocking later allocation analysis',async()=>{
  const {eligibleDeploymentHoldings}=await import('../src/insights/capitalDeployment');
  const original=v({holdings:[h(),h({id:'cash',symbol:'CASH',assetClass:'cash',units:2000,averageEntryPrice:1,currentPriceLocal:1,currentPriceBase:1})]});
  const r=prepareGuidedReconciliation(original,input(original,{positions:[{id:'btc',units:.05,averageEntryPrice:240000},{id:'cash',units:0}],newCash:undefined}),evidence,now);
  expect(r.ok).toBe(true);if(!r.ok)return;
  const p=buildPortfolio(r.vault.accounts,r.vault.holdings,evidence.quotes,'MYR',()=>1,now,r.vault.contributions);
  expect(eligibleDeploymentHoldings({portfolio:p,valuation:calc(r.vault),accounts:r.vault.accounts,holdings:r.vault.holdings,prefs:r.vault.prefs})).not.toBeNull();
 });
 it('blocks a direct snapshot if an owned position has no trustworthy price or FX',()=>{
  const original=v({holdings:[h({currentPriceLocal:0,currentPriceBase:0})]});
  expect(prepareGuidedReconciliation(original,input(original),{...evidence,quotes:{}},now).ok).toBe(false);
 });
 it('rejects missing credit confirmation, mismatched holdings, duplicate ids, negative or invalid inputs, and stale draft',()=>{
   const original=v();
   for(const patch of [{confirmed:false},{positions:[]},{positions:[{id:'foreign',units:1,averageEntryPrice:1}]},{positions:[{id:'btc',units:-1,averageEntryPrice:100}]},{newCash:{currency:'MYR',amount:NaN}},{positions:[{id:'btc',units:.04,averageEntryPrice:0}]},{expectedKey:'stale'}])expect(prepareGuidedReconciliation(original,input(original,patch as Partial<GuidedRequest>),evidence,now).ok).toBe(false);
 });
 it('includes all explicitly confirmed pending rows, retains other account data and preserves source records',()=>{
   const other=a({id:'b'}),otherC=c({id:'other',accountId:'b'});
   const original=v({accounts:[a(),other],holdings:[h(),h({id:'unrelated',accountId:'b'})],contributions:[c(),c({id:'c2',amount:500,amountBase:500}),otherC]});
   const r=prepareGuidedReconciliation(original,input(original),evidence,now);
   expect(r.ok,r.ok?'':r.error).toBe(true); if(r.ok){expect(r.vault.accounts[1]).toBe(other);expect(r.vault.contributions![2]).toBe(otherC);expect(r.vault.contributions!.slice(0,2).every(c=>c.valuationIncluded)).toBe(true);}
 });
 it('managed balance matches broker total now and preserves market-linked tracking',()=>{
   const account=a({accountType:'robo',platformName:'Example managed fund',initialDepositBase:12000,navFactor:1.1});
   const asset=h({symbol:'CSPX',assetClass:'etf',holdingCurrency:'USD',units:3,averageEntryPrice:800,currentPriceLocal:790,currentPriceBase:3160,marketPriceSymbol:'CSPX.L'});
   const e:GuidedEvidence={...evidence,quotes:{CSPX:{symbol:'CSPX',instrumentSymbol:'CSPX.L',assetClass:'etf',source:'yahoo',currency:'USD',price:790,asOf:now}}};
   const original=v({accounts:[account],holdings:[asset]});
   const r=prepareGuidedReconciliation(original,input(original,{mode:'broker-value',brokerValueBase:11500}),e,now);expect(r.ok,r.ok?'':r.error).toBe(true);if(!r.ok)return;
   expect(r.vault.accounts[0].brokerValueBase).toBeUndefined();expect(calc(r.vault,e).totalValueBase).toBeCloseTo(11500,2);expect(calc(r.vault,e).accounts[0].pnlBase).toBe(-500);
   const tomorrow={...e,quotes:{CSPX:{...e.quotes.CSPX,price:800}}};expect(calc(r.vault,tomorrow).totalValueBase).toBeGreaterThan(11500);
 });
 it('offline managed value is a dated broker balance, not fake live calibration',()=>{
   const original=v({accounts:[a({accountType:'robo'})],holdings:[h({symbol:'CSPX',assetClass:'etf',holdingCurrency:'USD',currentPriceLocal:7200,averageEntryPrice:790})]});
   const e={...evidence,allowCalibration:false,quotes:{}};
   const r=prepareGuidedReconciliation(original,input(original,{mode:'broker-value',brokerValueBase:11500}),e,now);expect(r.ok,r.ok?'':r.error).toBe(true);if(r.ok){expect(r.vault.accounts[0].brokerValueBase).toBe(11500);expect(calc(r.vault,e).totalValueBase).toBe(11500);}
 });
});
