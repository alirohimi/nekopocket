// @vitest-environment happy-dom
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {describe,it,expect,vi} from 'vitest';
import {MarketInsightsBody} from '../src/views/MarketInsightsPanel';
import {resolveMarketProfile} from '../src/insights/marketProfiles';
import {computeMarketIndicators} from '../src/insights/marketIndicators';
import type {MarketInsightsModel} from '../src/insights/marketInsights';
import type {PublicMarketSnapshot} from '../src/insights/marketEvidence';
const now=Date.now(),day=86400000,at=Math.floor(now/day)*day;
const btc=resolveMarketProfile('BTCMYR','crypto'),eq=resolveMarketProfile('CSPX','etf');
const series={key:'bitcoin',currency:'USD',source:'Synthetic BTC',url:'https://example.test/btc',cadence:'daily-utc' as const,fetchedAt:now,points:Array.from({length:31},(_,i)=>({at:at-(31-i)*day,close:200+i}))};
const snapshot:PublicMarketSnapshot={checkedAt:now,series:{bitcoin:series},short:[],macro:[],unavailable:['Gold reference']};
const model:MarketInsightsModel={base:'MYR',totalBase:10000,monthLoggedBase:4000,pendingBase:0,reviewBase:0,estimated:false,targets:[{key:'equity',actualPct:80,targetPct:85},{key:'crypto',actualPct:20,targetPct:15}],scenarioPct:-36,warnings:[],cards:[{profile:eq,valueBase:8000,weightPct:80,symbols:['CSPX'],accounts:['Managed example'],quotes:[],indicators:computeMarketIndicators(undefined,eq,now),scenarioImpactPct:-24,pending:false},{profile:btc,valueBase:2000,weightPct:20,symbols:['BTCMYR'],accounts:['Example exchange'],quotes:[],indicators:computeMarketIndicators(series,btc,now),scenarioImpactPct:-12,pending:false,capPct:20}]};
async function run(fn:(host:HTMLElement)=>Promise<void>,m=model,p=snapshot,review=vi.fn(),plan=vi.fn()){
 vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);const host=document.body.appendChild(document.createElement('div'));const root=createRoot(host);
 try{await act(async()=>root.render(createElement(MarketInsightsBody,{model:m,publicSnapshot:p,onRefresh:()=>{},refreshing:false,onReview:review,onPlan:plan,onCap:()=>{}})));await fn(host);}
 finally{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();}
}
const button=(host:HTMLElement,label:string)=>[...host.querySelectorAll('button')].find(x=>x.textContent?.trim()===label||x.getAttribute('aria-label')===label)!;
describe('Market Briefing interactive experience',()=>{
 it('selects actual holdings and shows an interactive date selector only with verified history',()=>run(async host=>{
  expect(host.textContent).toContain('What matters today');
  expect(host.textContent).toContain('Historical prices unavailable');
  await act(async()=>button(host,'Explore Bitcoin').click());
  expect(host.textContent).toContain('BTC USD reference');
  expect(host.querySelector('input[aria-label="Explore price history"]')).not.toBeNull();
  expect(button(host,'1Y').disabled).toBe(true);
  await act(async()=>button(host,'7D').click());
  expect(button(host,'7D').getAttribute('aria-pressed')).toBe('true');
 }));
 it('changes only the hypothetical loss on selecting presets',()=>run(async host=>{
  expect(host.textContent).toContain('3,600.00');
  await act(async()=>button(host,'Moderate').click());
  expect(host.textContent).toContain('1,800.00');expect(model.scenarioPct).toBe(-36);
  await act(async()=>button(host,'Custom').click());
  expect(host.querySelector('input[aria-label="Bitcoin assumed change"]')).not.toBeNull();
 }));
 it('does not make a trade recommendation and links a large target difference to the existing planner',()=>{
  const plan=vi.fn();
  return run(async host=>{
   expect(host.textContent).toContain('Review your allocation');
   expect(host.textContent).toContain('5.0 percentage points');
   await act(async()=>button(host,'Review allocation plan').click());expect(plan).toHaveBeenCalledOnce();
  },model,snapshot,vi.fn(),plan);
 });
 it('prioritizes resolving pending entries and blocks simulator when weights are unknown',()=>{
  const review=vi.fn();
  return run(async host=>{
   expect(host.textContent).toContain('Check your pending contributions');
   expect(host.textContent).toContain('Full scenario unavailable');
   await act(async()=>button(host,'Update balances').click());expect(review).toHaveBeenCalledOnce();
   expect(button(host,'Moderate')).toBeUndefined();
  },{...model,totalBase:null,reviewBase:2000,scenarioPct:null,targets:[],warnings:[{kind:'reconcile',text:'Review contribution'}],cards:model.cards.map(c=>({...c,weightPct:null,valueBase:null}))},snapshot,review);
 });
});
