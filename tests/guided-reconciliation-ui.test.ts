// @vitest-environment happy-dom
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {describe,it,expect,vi} from 'vitest';
import {PendingContributionCard,InvestmentReconcileDialog} from '../src/components/InvestmentReconcilePanel';
import {prepareGuidedReconciliation,type GuidedEvidence,type GuidedRequest} from '../src/insights/guidedReconciliation';
import type {VaultBlob} from '../src/domain/types';
const now=Date.now(),ago=now-86_400_000;
const vault={schema:1,createdAt:ago,updatedAt:ago,prefs:{baseCurrency:'MYR'},llmKey:'',expenses:[],categories:[],accounts:[{id:'a',platformName:'Example exchange',accountType:'crypto',baseCurrencyValue:0,lastUpdated:ago,initialDepositBase:12000},{id:'b',platformName:'Managed fund',accountType:'robo',baseCurrencyValue:0,lastUpdated:ago,initialDepositBase:9000}],holdings:[{id:'btc',accountId:'a',symbol:'BTCMYR',assetClass:'crypto',holdingCurrency:'MYR',units:.04,averageEntryPrice:250000,currentPriceLocal:200000,currentPriceBase:200000},{id:'fund',accountId:'b',symbol:'CSPX',assetClass:'etf',holdingCurrency:'USD',units:2,averageEntryPrice:800,currentPriceLocal:790,currentPriceBase:3160,marketPriceSymbol:'CSPX.L'}],contributions:[{id:'c',accountId:'a',amount:2000,amountBase:2000,currency:'MYR',fxRate:1,date:ago}]} as unknown as VaultBlob;
const evidence:GuidedEvidence={base:'MYR',allowCalibration:true,rates:{MYR:1,USD:4},quotes:{BTCMYR:{symbol:'BTCMYR',assetClass:'crypto',source:'coingecko',currency:'MYR',price:200000,asOf:now},CSPX:{symbol:'CSPX',assetClass:'etf',source:'yahoo',instrumentSymbol:'CSPX.L',currency:'USD',price:790,asOf:now}}};
async function run(fn:(host:HTMLElement,render:(view:any)=>Promise<void>)=>Promise<void>){
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);const host=document.body.appendChild(document.createElement('div'));const root=createRoot(host);
 try{await fn(host,view=>act(async()=>root.render(view)));}finally{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();}
}
const button=(host:HTMLElement,label:string)=>[...host.querySelectorAll('button')].find(x=>x.textContent?.includes(label))!;
async function type(host:HTMLElement,label:string,v:string){const el=host.querySelector<HTMLInputElement>('input[aria-label="'+label+'"]')!;expect(el).not.toBeNull();await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(el,v);el.dispatchEvent(new Event('input',{bubbles:true}));});}
describe('one-step investment updates',()=>{
 it('shows pending contribution at the top and opens the selected account',()=>run(async(host,render)=>{
  const open=vi.fn();await render(createElement(PendingContributionCard,{vault,onOpen:open}));expect(host.textContent).toMatch(/Pending contributions/);expect(host.textContent).toMatch(/2,000\.00/);expect(host.textContent).toContain('Example exchange');
  await act(async()=>button(host,'Update & reconcile').click());expect(open).toHaveBeenCalledWith('a');
 }));
 it('uses explicit confirmation, total BTC/cash and preview before saving, and displays success after applied state',()=>run(async(host,render)=>{
  const close=vi.fn(),commit=vi.fn((req:GuidedRequest,ev:GuidedEvidence)=>undefined as string|undefined);let state=vault;
  const view=()=>createElement(InvestmentReconcileDialog,{vault:state,accountId:'a',evidence,onCommit:commit,onClose:close,syncState:'synced'});
  await render(view());expect(host.textContent).toContain('reserved for open orders');expect(host.textContent).toContain('BTCMYR');
  await type(host,'Total MYR cash','2000');
  await act(async()=>button(host,'Preview update').click());expect(host.textContent).toContain('Confirm');expect(commit).not.toHaveBeenCalled();
  await act(async()=>host.querySelector<HTMLInputElement>('input[type=checkbox]')!.click());
  await act(async()=>button(host,'Preview update').click());expect(host.textContent).toMatch(/10,000\.00/);expect(host.textContent).toMatch(/12,000\.00/);expect(commit).not.toHaveBeenCalled();
  await act(async()=>button(host,'Save & reconcile').click());expect(commit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({accountId:'a',confirmed:true,newCash:{currency:'MYR',amount:2000}}),expect.any(Object));
  const [req,e]=commit.mock.calls[0];const r=prepareGuidedReconciliation(state,req,e,Date.now());expect(r.ok).toBe(true);if(r.ok)state=r.vault;
  await render(view());expect(host.textContent).toContain('Balance updated');expect(button(host,'Save & reconcile')).toBeUndefined();
 }));
 it('uses one broker total for a managed account, no external calls or Save until preview',()=>run(async(host,render)=>{
  const commit=vi.fn(),close=vi.fn();
  await render(createElement(InvestmentReconcileDialog,{vault,accountId:'b',evidence,onCommit:commit,onClose:close,syncState:'synced'}));
  expect(host.textContent).toContain('Current broker balance');expect(host.textContent).not.toContain('Total CSPX units');
  await type(host,'Current broker balance','8800');
  await act(async()=>button(host,'Preview update').click());expect(host.textContent).toMatch(/8,800\.00/);expect(commit).not.toHaveBeenCalled();
  await act(async()=>button(host,'Save balance').click());expect(commit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({accountId:'b',mode:'broker-value',brokerValueBase:8800}),expect.any(Object));
 }));
});
