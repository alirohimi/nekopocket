// @vitest-environment happy-dom
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {describe,it,expect,vi} from 'vitest';
import {emptyVault} from '../src/domain/seed';
import type {VaultBlob} from '../src/domain/types';
import {InvestmentsView} from '../src/views/InvestmentsView';
import {makeEntitlements,FREE_FEATURES,PRO_FEATURES} from '../src/entitlements';

const fixture=vi.hoisted(()=>({vault:null as VaultBlob|null,isAdminUser:false,refresh:vi.fn()}));
vi.mock('../src/store/store',()=>({useVaultStore:()=>({vault:fixture.vault,isAdminUser:fixture.isAdminUser,scope:'synthetic',setPrefs:vi.fn(),captureAccountValues:vi.fn()})}));
vi.mock('../src/hooks/useLiveData',()=>({useLiveData:()=>({quotes:{},portfolio:null,valuation:null,baselinePnl:null,fx:null,loading:false})}));
vi.mock('../src/insights/marketEvidence',async importOriginal=>{
 const actual=await importOriginal<typeof import('../src/insights/marketEvidence')>();
 const snapshot={checkedAt:Date.now(),series:{},short:[],macro:[],unavailable:[]};
 return {...actual,getMarketInsightsEvidence:()=>snapshot,refreshMarketInsightsEvidence:fixture.refresh.mockResolvedValue(snapshot)};
});
describe('released feature parity',()=>{
 for(const isAdminUser of [false,true])for(const populated of [false,true]){
  it('opens actual market insights for '+(isAdminUser?'admin':'client')+' / '+(populated?'existing account':'new empty account'),async()=>{
   fixture.isAdminUser=isAdminUser;
   fixture.vault=emptyVault({baseCurrency:'MYR'});
   if(populated)fixture.vault.accounts.push({id:'a',platformName:'Example broker',accountType:'broker',baseCurrencyValue:1000,initialDepositBase:1000,lastUpdated:Date.now()});
   vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
   window.history.replaceState({},'','/?page=investments&section=accounts');
   const host=document.body.appendChild(document.createElement('div')),root=createRoot(host);
   try{
    await act(async()=>root.render(createElement(InvestmentsView,{onSectionChange:()=>{}})));
    const tools=host.querySelector<HTMLButtonElement>('button[aria-label="Portfolio tools"]');
    expect(tools).not.toBeNull();
    await act(async()=>tools!.click());
    const labels=[...document.body.querySelectorAll<HTMLElement>('[role=option]')].map(x=>x.textContent?.trim());
    for(const label of ['Market Insights','Portfolio breakdown','Target allocation','Contributions & auto-invest'])expect(labels.some(x=>x?.includes(label))).toBe(true);
    const option=[...document.body.querySelectorAll<HTMLElement>('[role=option]')].find(x=>x.textContent?.includes('Market Insights'));
    expect(option).toBeDefined();
    await act(async()=>option!.click());
    expect(host.querySelector('.market-insights')).not.toBeNull();
    expect(host.textContent).toContain('What matters today');
    expect(host.textContent).not.toMatch(/owner pilot/i);
    expect(window.location.search).toContain('section=market-insights');
    if(!populated)expect(host.textContent).toContain('Add or verify your holdings');
    const advanced=host.querySelector<HTMLButtonElement>('button[aria-label="Advanced portfolio tools"]');
    expect(advanced).not.toBeNull();
    await act(async()=>advanced!.click());
    const advancedLabels=[...document.body.querySelectorAll<HTMLElement>('[role=option]')].map(x=>x.textContent?.trim());
    for(const label of ['Statement history','Rebalance new money','Retirement projection'])expect(advancedLabels.some(x=>x?.includes(label))).toBe(true);
   }finally{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();}
  });
 }
 it('all released beta entitlements are available even for a persisted legacy Free plan',()=>{
  for(const tier of ['free','pro'] as const){
   const e=makeEntitlements(tier);
   expect(e.tier).toBe('pro');
   for(const feature of [...FREE_FEATURES,...PRO_FEATURES]) expect(e.has(feature),tier+' '+feature).toBe(true);
   expect(e.has('unknown-feature')).toBe(false);
  }
 });
});
