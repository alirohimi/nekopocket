// @vitest-environment happy-dom
import {describe,it,expect,vi} from 'vitest';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {InvestmentsView} from '../src/views/InvestmentsView';
const mocks=vi.hoisted(()=>({vault:null as any,live:null as any,capture:vi.fn()}));
vi.mock('../src/store/store',()=>({useVaultStore:()=>({vault:mocks.vault,captureAccountValues:mocks.capture})}));
vi.mock('../src/hooks/useLiveData',()=>({useLiveData:()=>mocks.live}));
import {computeAccountAwareDeployment, eligibleDeploymentHoldings} from '../src/insights/capitalDeployment';
import {answerVaultQuestion} from '../src/ai/localVaultAnswers';
import type {CoachContext} from '../src/ai/coach';
const make=():CoachContext=>{
 const accounts=[{id:'r',platformName:'Flexible portfolio',accountType:'robo'},{id:'c',platformName:'Crypto exchange',accountType:'crypto'},{id:'e',platformName:'Reserve',accountType:'cash'}];
 const holdings=[{id:'s',accountId:'r',symbol:'ETF',assetClass:'etf',isAllocation:true,allocationPct:90},{id:'g',accountId:'r',symbol:'GLDM',assetClass:'gold',isAllocation:true,allocationPct:10},{id:'b',accountId:'c',symbol:'BTCMYR',assetClass:'crypto'},{id:'e',accountId:'e',symbol:'CASH',assetClass:'cash'}];
 const ctx={accounts,holdings,prefs:{baseCurrency:'MYR',coachStrategy:'custom',targetAllocation:{equity:80,gold:5,crypto:15}},portfolio:{baseCurrency:'MYR',staleQuoteCount:0,byAccount:accounts.map((account,i)=>({account,valueBase:[47000,7400,20000][i],lines:holdings.filter(h=>h.accountId===account.id).map(holding=>({holding,ok:true,valueBase:{s:44000,g:3000,b:7400,e:20000}[holding.id as 's'|'g'|'b'|'e']}))}))},valuation:{accounts:accounts.map((account,i)=>({account,valueBase:[51000,7400,20000][i],provenance:{source:i===0?'broker-statement':'manual',stale:false,asOf:'2027-01-01'}}))},baselinePnl:{accounts:accounts.map((account,i)=>({account,valueBase:[47000,7400,20000][i]}))}};
 return ctx as unknown as CoachContext;
};
describe('account-aware capital deployment',()=>{
 it('uses authoritative selected valuation and combined platform target; estimates the internal deposit mix',()=>{
  const ctx=make(), eligible=eligibleDeploymentHoldings(ctx)!;
  const p=computeAccountAwareDeployment(eligible.inputs,ctx.prefs.targetAllocation!,4000)!;
  expect(p.mode).toBe('account');
  expect(p.totalCurrentBase).toBeCloseTo(58400,2);
  expect(p.addByAccount.r).toBeCloseTo(2040,2);
  expect(p.addByAccount.c).toBeCloseTo(1960,2);
  expect(p.addByHolding.g).toBeCloseTo(204,2);
  expect(p.addByHolding.s).toBeCloseTo(1836,2);
  expect(p.byAccount.find(a=>a.accountId==='c')!.postPct).toBeCloseTo(15,6);
  expect(p.byAccount.find(a=>a.accountId==='r')!.targetPct).toBeCloseTo(85,6);
  expect(p.byAccount.reduce((s,a)=>s+a.addBase,0)).toBeCloseTo(4000,2);
 });
 it('chat agrees with the account calculator',()=>{
  const reply=answerVaultQuestion('I want to invest RM4000 in my portfolio, how should I distribute it?',make(),Date.UTC(2027,0,1))!;
  expect(reply).toContain('2,040.00');expect(reply).toContain('1,960.00');expect(reply).toContain('58,400.00');expect(reply).toContain('15.0%');
  expect(reply).toMatch(/estimate/i);expect(reply).not.toContain('20,000.00');
 });
 it('does not assume ownership of a class when multiple accounts hold it',()=>{
  const ctx=make(), eligible=eligibleDeploymentHoldings(ctx)!;
  eligible.inputs.push({id:'x',accountId:'x',accountName:'Other broker',symbol:'ETF',assetClass:'etf',valueBase:1000});
  expect(computeAccountAwareDeployment(eligible.inputs,ctx.prefs.targetAllocation!,4000)?.mode).toBe('class');
 });
 it('missing or invalid account value cannot silently substitute an old balance',()=>{
  const ctx=make();ctx.valuation!.accounts[0].valueBase=NaN;
  expect(eligibleDeploymentHoldings(ctx)).toBeNull();
 });
});
it('preserves a cash sleeve and rounds account deposits and holding amounts consistently',()=>{
 const ctx=make(),eligible=eligibleDeploymentHoldings(ctx)!;
 eligible.inputs[0].allocationPct=87.5;eligible.inputs[1].allocationPct=7.5;
 eligible.inputs[0].valueBase-=500;
 eligible.inputs.push({id:'cash',accountId:'r',accountName:'Flexible portfolio',accountType:'robo',assetClass:'cash',symbol:'CASH',valueBase:500,allocationPct:5});
 const p=computeAccountAwareDeployment(eligible.inputs,ctx.prefs.targetAllocation!,4000.01)!;
 expect(p.mode).toBe('account');
 expect(Object.values(p.addByAccount).reduce((s,v)=>s+Math.round(v*100),0)).toBe(400001);
 expect(Object.values(p.addByHolding).reduce((s,v)=>s+Math.round(v*100),0)).toBe(400001);
 expect(p.addByHolding.cash).toBeGreaterThan(0);
 expect(p.buckets.find(b=>b.key==='cash')!.targetPct).toBe(0);
 expect(p.buckets.reduce((s,b)=>s+b.postPct,0)).toBeCloseTo(100,7);
});
it('fails closed on unsupported amounts and permits zero deposit',()=>{
 const ctx=make(),eligible=eligibleDeploymentHoldings(ctx)!;
 expect(computeAccountAwareDeployment(eligible.inputs,ctx.prefs.targetAllocation!,Infinity)).toBeNull();
 expect(computeAccountAwareDeployment(eligible.inputs,ctx.prefs.targetAllocation!,1e20)).toBeNull();
 expect(computeAccountAwareDeployment(eligible.inputs,ctx.prefs.targetAllocation!,0)?.totalAddBase).toBe(0);
});

it('renders matching account deposit cards in the actual portfolio view',async()=>{
 const ctx=make();
 mocks.vault={accounts:ctx.accounts,holdings:ctx.holdings,prefs:ctx.prefs,expenses:[],contributions:[]};
 mocks.live={portfolio:ctx.portfolio,valuation:ctx.valuation,baselinePnl:ctx.baselinePnl,quotes:{},fx:null,loading:false};
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('fetch',async()=>new Response('',{status:503}));
 window.history.replaceState({},'','/?section=rebalancer');
 const host=document.body.appendChild(document.createElement('div')),root=createRoot(host);
 try{
   await act(async()=>root.render(createElement(InvestmentsView,{onSectionChange:()=>{}})));
   const input=host.querySelector<HTMLInputElement>('[aria-label="New capital to deploy"]')!;
   expect(input).not.toBeNull();
   await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'4000');input.dispatchEvent(new Event('input',{bubbles:true}));});
   const panel=host.querySelector('[aria-label="New Investment Rebalancer"]')!;
   expect(panel.textContent).toContain('Flexible portfolio');expect(panel.textContent).toContain('2,040.00');expect(panel.textContent).toContain('1,960.00');expect(panel.textContent).toContain('Target 15.0%');
   expect(panel.querySelector('details')?.open).toBe(false);
 }finally{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();}
});
