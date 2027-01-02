import type {MarketProfile} from './marketProfiles';
import type {PublicMarketSnapshot} from './marketEvidence';
import {computeMarketIndicators} from './marketIndicators';
type ShockClass='equity'|'bitcoin'|'gold'|'cash';
export type ScenarioShocks=Readonly<Record<ShockClass,number>>;
export const SCENARIOS={severe:{equity:-30,bitcoin:-60,gold:-10,cash:0},moderate:{equity:-15,bitcoin:-30,gold:-5,cash:0}} as const;
type ScenarioRow={profile:MarketProfile;valueBase:number|null;weightPct:number|null};
export type ScenarioResult={impactBase:number;impactPct:number;remainingBase:number;parts:{key:string;label:string;impactBase:number;impactPct:number}[]};
export function scenarioClass(profile:MarketProfile):ShockClass|null{
 switch(profile.kind){case 'equity-index':case 'equity-stock':return 'equity';case 'bitcoin':return 'bitcoin';case 'gold':return 'gold';case 'cash':return 'cash';default:return null;}
}
export function calculateScenario(total:number|null,rows:readonly ScenarioRow[],shocks:ScenarioShocks=SCENARIOS.severe):ScenarioResult|null{
 if(total===null||!Number.isFinite(total)||total<=0||!rows.length||Object.values(shocks).some(v=>!Number.isFinite(v)||v>0||v< -100)||shocks.cash!==0)return null;
 const parts:ScenarioResult['parts']=[];let sum=0,impactBase=0;const seen=new Set<string>();
 for(const r of rows){
  const k=scenarioClass(r.profile),v=r.valueBase,w=r.weightPct;
  if(!k||seen.has(r.profile.key)||v===null||w===null||!Number.isFinite(v)||v<0||!Number.isFinite(w)||Math.abs(w-v/total*100)>1e-6||!Number.isFinite(shocks[k]))return null;
  seen.add(r.profile.key);sum+=v;
  const loss=v*shocks[k]/100;impactBase+=loss;
  parts.push({key:r.profile.key,label:r.profile.label,impactBase:loss,impactPct:100*loss/total});
 }
 if(Math.abs(sum-total)>Math.max(1e-7,total*1e-9))return null;
 return {impactBase,impactPct:100*impactBase/total,remainingBase:total+impactBase,parts};
}
const DAY=86400000;
export type ChartPoint={at:number;close:number};
export type ObservedPriceChart={symbol:string;currency:string;source:string;url:string;observedAt:number;points:readonly ChartPoint[];stale:boolean};
export type ChartRange='7D'|'1M'|'1Y'|'All';
export function observedPriceChart(input:ObservedPriceChart,now:number):ObservedPriceChart|null{
 const p=input?.points;
 if(!input||!input.symbol||!input.source||!/^https:\/\//.test(input.url)||!(/^[A-Za-z]{3}$/.test(input.currency))||!Number.isFinite(now)||!Number.isFinite(input.observedAt)||input.observedAt<=0||input.observedAt>now||!Array.isArray(p)||p.length<3||p.length>2000)return null;
 const maxGap=(input.symbol==='BTC'?2:5)*DAY;
 if(p.some((x,i)=>!Number.isFinite(x.at)||x.at<=0||x.at>input.observedAt||!Number.isFinite(x.close)||x.close<=0||(i>0&&(x.at<=p[i-1].at||x.at-p[i-1].at>maxGap))))return null;
 if(input.observedAt-p[p.length-1].at>maxGap)return null;
 return input;
}
export function chartForProfile(profile:MarketProfile,snapshot:PublicMarketSnapshot,now:number):ObservedPriceChart|null{
 const symbol=profile.key==='sp500'?'^GSPC':profile.key==='gold'?'GLDM':profile.key==='bitcoin'?'BTC':'';
 if(!symbol)return null;
 const series=snapshot.series[profile.key];
 if(symbol==='BTC'&&series){
  const indicators=computeMarketIndicators(series,profile,now);
  if(indicators.state==='fresh'||indicators.state==='stale'){
   const p=series.points;
   const c=observedPriceChart({symbol,currency:series.currency,source:series.source,url:series.url,observedAt:p[p.length-1].at,points:p,stale:indicators.state==='stale'},now);
   if(c)return c;
  }
 }
 const e=snapshot.short.find(x=>x.asset.symbol===symbol),q=e?.quote,c=e?.history?.observed;
 if(!e||!q||!c||c.symbol!==symbol||c.currency!==q.currency||c.currency!==profile.currency||c.source!==q.source||c.url!==q.url||c.observedAt!==q.asOf)return null;
 return observedPriceChart({...c,stale:c.stale||q.status==='stale'||q.status==='reference'||now-q.asOf>(symbol==='BTC'?5*60000:4*DAY)},now);
}
export function chartWindow(chart:ObservedPriceChart,range:ChartRange):readonly ChartPoint[]|null{
 const p=chart.points,last=p[p.length-1]?.at;
 if(p.length<3||!last)return null;
 if(range==='All')return p;
 const days=range==='7D'?7:range==='1M'?30:365;
 const start=last-days*DAY,tolerance=(chart.symbol==='BTC'?1:3)*DAY;
 if(p[0].at>start+tolerance)return null;
 // Include the last observation at or before the window start when available.
 const index=p.findIndex(x=>x.at>=start);
 if(index<0)return null;
 const result=p.slice(index>0&&p[index].at>start?index-1:index);
 return result.length>=3?result:null;
}
