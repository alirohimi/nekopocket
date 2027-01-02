import {describe,it,expect} from 'vitest';
import {calculateScenario,SCENARIOS,observedPriceChart,chartForProfile,chartWindow} from '../src/insights/marketBriefing';
import {resolveMarketProfile} from '../src/insights/marketProfiles';
import type {PublicMarketSnapshot} from '../src/insights/marketEvidence';
import {createMarketTools} from '../src/ai/marketIntelligence';
const DAY=86400000, now=Date.UTC(2027,0,2,12), at=now-12*3600000;
const points=Array.from({length:31},(_,i)=>({at:at-(30-i)*DAY,close:100+i}));
const rows=[{profile:resolveMarketProfile('CSPX','etf'),valueBase:8000,weightPct:80},{profile:resolveMarketProfile('BTCMYR','crypto'),valueBase:1500,weightPct:15},{profile:resolveMarketProfile('GLDM','gold'),valueBase:500,weightPct:5}];
describe('shared hypothetical scenario',()=>{
 it('attributes exact MYR loss and remaining value for the existing stress case',()=>{
  const r=calculateScenario(10000,rows,SCENARIOS.severe)!;
  expect(r.impactPct).toBeCloseTo(-33.5);expect(r.remainingBase).toBe(6650);expect(r.impactBase).toBe(-3350);
  expect(r.parts.map(p=>p.impactBase)).toEqual([-2400,-900,-50]);
 });
 it('responds to moderate and custom assumptions without editing inputs',()=>{
  const r=calculateScenario(10000,rows,{...SCENARIOS.moderate,bitcoin:-100})!;
  expect(r.impactBase).toBe(-2725);expect(rows[1].valueBase).toBe(1500);
 });
 it('withholds a full scenario for unknown, missing, invalid or inconsistent exposure',()=>{
  expect(calculateScenario(null,rows,SCENARIOS.severe)).toBeNull();
  expect(calculateScenario(11000,rows,SCENARIOS.severe)).toBeNull();
  expect(calculateScenario(10000,[{...rows[0],profile:resolveMarketProfile('GDX','etf')},...rows.slice(1)],SCENARIOS.severe)).toBeNull();
  expect(calculateScenario(10000,rows,{...SCENARIOS.severe,bitcoin:-101})).toBeNull();
  expect(calculateScenario(10000,rows.map((r,i)=>i===0?{...r,weightPct:null}:r),SCENARIOS.severe)).toBeNull();
 });
});
describe('observed-price chart contract',()=>{
 const input={symbol:'GLDM',currency:'USD',source:'Yahoo Finance',url:'https://finance.yahoo.com/quote/GLDM/',observedAt:at,points,stale:false};
 it('uses actual timestamps and never invents a year from a month',()=>{
  const c=observedPriceChart(input,now)!;
  expect(chartWindow(c,'1M')?.map(p=>p.at)).toEqual(points.map(p=>p.at));
  expect(chartWindow(c,'7D')?.length).toBe(8);expect(chartWindow(c,'1Y')).toBeNull();
 });
 it('rejects duplicate timestamps, invalid, future or extremely sparse history',()=>{
  for(const p of [[points[0],points[0],points[1]],[...points,{at:now+1,close:4}],points.map((p,i)=>i===5?{...p,close:NaN}:p),[points[0],points[30]]])expect(observedPriceChart({...input,points:p},now)).toBeNull();
 });
 it('rejects mismatching symbol/currency rather than drawing an index as an ETF',()=>{
  const e={asset:{kind:'listed',symbol:'GLDM'},quote:{price:130,currency:'USD',source:'Yahoo Finance',url:input.url,asOf:at,status:'last-trade'},history:{asOf:at,source:'Yahoo Finance',observed:input}};
  const snapshot={checkedAt:now,series:{},short:[e],macro:[],unavailable:[]} as unknown as PublicMarketSnapshot;
  expect(chartForProfile(resolveMarketProfile('GLDM','gold'),snapshot,now)?.symbol).toBe('GLDM');
  expect(chartForProfile(resolveMarketProfile('CSPX','etf'),snapshot,now)).toBeNull();
  expect(chartForProfile(resolveMarketProfile('GLDM','gold'),{...snapshot,short:[{...e,history:{...e.history,observed:{...input,currency:'MYR'}}}]} as unknown as PublicMarketSnapshot,now)).toBeNull();
 });
 it('does not publish a chart when an upstream history has corrupt or future observations',async()=>{
  const values=points.map(p=>p.close);values[10]=NaN;
  const market=createMarketTools(async()=>new Response(JSON.stringify({chart:{result:[{meta:{symbol:'GLDM',currency:'USD',regularMarketPrice:130,regularMarketTime:at/1000},timestamp:[...points.map(p=>p.at/1000),(now+DAY)/1000],indicators:{quote:[{close:[...values,999]}]}}]}})),()=>now);
  const [q]=await market.run({assets:[{kind:'listed',symbol:'GLDM'}],history:true,timing:false,id:false,limited:false});
  expect(q.history).toBeUndefined();
 });
 it('exposes observed points from the same bounded existing quote request',async()=>{
  let requests=0;
  const market=createMarketTools(async()=>{requests++;return new Response(JSON.stringify({chart:{result:[{meta:{symbol:'GLDM',currency:'USD',regularMarketPrice:130,regularMarketTime:at/1000},timestamp:points.map(p=>p.at/1000),indicators:{quote:[{close:points.map(p=>p.close)}]}}]}}));},()=>now);
  const [q]=await market.run({assets:[{kind:'listed',symbol:'GLDM'}],history:true,timing:false,id:false,limited:false});
  expect(requests).toBe(1);expect(q.history?.observed?.points).toEqual(points);
 });
});
