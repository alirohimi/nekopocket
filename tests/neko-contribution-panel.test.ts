// @vitest-environment happy-dom
import {describe,it,expect,vi} from 'vitest';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {ContributionPanel} from '../src/views/AutoInvestPanel';
import type {InvestmentValuation} from '../src/insights/portfolioStatementValue';
const calls=vi.hoisted(()=>({openUpdate:vi.fn(),deleteContribution:vi.fn(),updateAccount:vi.fn(),setContributionValuationIncluded:vi.fn(),addContribution:vi.fn(),vault:null as any}));
vi.mock('../src/store/store',()=>({useVaultStore:()=>calls}));
describe('contribution ledger presentation',()=>{
 it('shows pending amount accurately, reconciles only on user action and deletes in a single command',async()=>{
  const account={id:'synthetic',platformName:'Example fund',accountType:'robo',initialDepositBase:12000,lastUpdated:0,baseCurrencyValue:0};
  calls.vault={prefs:{baseCurrency:'MYR'},accounts:[account],contributions:[{id:'synthetic-ci',accountId:account.id,amount:2000,amountBase:2000,currency:'MYR',fxRate:1,date:Date.UTC(2026,11,16),note:'Contribution'}]};
  const valuation:InvestmentValuation={totalValueBase:10000,accounts:[{account:account as any,valueBase:10000,capitalBase:12000,pnlBase:-2000,returnPct:-16.67,costBase:12000,costPnlBase:-2000,costReturnPct:-16.67,provenance:{source:'market-estimate',asOf:'2026-12-17',stale:true,provisional:true},contributionReconciliation:{pendingBase:2000,reviewBase:0,statuses:{'synthetic-ci':'pending-estimate'}}}]};
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  sessionStorage.clear();
  const host=document.body.appendChild(document.createElement('div')),root=createRoot(host);
  try{
   await act(async()=>root.render(createElement(ContributionPanel,{fx:null,valuation,onUpdateBalance:calls.openUpdate})));
   const expand=[...host.querySelectorAll('button')].find(b=>b.textContent?.includes('Contribution history'))!;
   await act(async()=>expand.click());
   expect(host.textContent).toContain('Unreconciled · included as estimated cash');
   expect(calls.setContributionValuationIncluded).not.toHaveBeenCalled();
   await act(async()=>[...host.querySelectorAll('button')].find(b=>b.textContent?.includes('Update & reconcile'))!.click());
   expect(calls.openUpdate).toHaveBeenCalledWith('synthetic');
   expect(calls.setContributionValuationIncluded).not.toHaveBeenCalled();
   await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Remove contribution synthetic-ci"]')!.click());
   expect(calls.deleteContribution).not.toHaveBeenCalled();
   await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Confirm: Remove contribution synthetic-ci"]')!.click());
   expect(calls.deleteContribution).toHaveBeenCalledExactlyOnceWith('synthetic-ci');
   expect(calls.updateAccount).not.toHaveBeenCalled();
  }finally{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();}
 });
});
