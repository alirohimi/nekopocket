import type {MarketProfile} from './marketProfiles';
export interface EvidenceSeries {
 key:string;currency:string;source:string;url:string;cadence:'listed-session'|'daily-utc';fetchedAt:number;
 points:{at:number;close:number}[];
 /** Exact completed exchange-session timestamps from an independently verified calendar. */
 expectedSessions?:readonly number[];
}
export interface MarketIndicators {state:'fresh'|'stale'|'invalid'|'missing';asOf:number|null;observations:number;drawdownPct:number|null;trend200Pct:number|null;vol30Pct:number|null;source:string|null;url:string|null;rangeDays:number|null}
const DAY=86400000;
const empty=(state:MarketIndicators['state'],asOf:number|null=null,observations=0):MarketIndicators=>({state,asOf,observations,drawdownPct:null,trend200Pct:null,vol30Pct:null,source:null,url:null,rangeDays:null});
const positive=(x:number)=>Number.isFinite(x)&&x>0;
export function computeMarketIndicators(s:EvidenceSeries|undefined,p:MarketProfile,now:number):MarketIndicators{
 if(!s||!p.cadence)return empty('missing');
 if(!positive(now)||s.key!==p.key||s.currency!==p.currency||s.cadence!==p.cadence||!positive(s.fetchedAt)||s.fetchedAt>now||!s.source||!/^https:\/\//.test(s.url)||!Array.isArray(s.points)||s.points.length>10000)return empty('invalid');
 if(!s.points.length)return empty('missing');
 const points=s.points;
 if(points.some((v,i)=>!positive(v.at)||v.at>now||v.at>s.fetchedAt||!positive(v.close)||(i>0&&v.at<=points[i-1].at)))return empty('invalid');
 const last=points[points.length-1]!;
 if(s.cadence==='daily-utc'){
  if(points.some((v,i)=>v.at%DAY!==0||(i>0&&v.at-points[i-1].at!==DAY)))return empty('invalid');
  // UTC date labels denote *completed* daily observations, never intraday candles.
  if(last.at>=Math.floor(now/DAY)*DAY)return empty('invalid');
  if(now-last.at>2*DAY)return empty('stale',last.at,points.length);
 }else{
  const calendar=s.expectedSessions;
  if(!calendar?.length||calendar.length!==points.length||calendar.some((v,i)=>v!==points[i].at||(i>0&&v<=calendar[i-1])))return empty('invalid');
  if(now-last.at>7*DAY)return empty('stale',last.at,points.length);
 }
 const n=points.length, prices=points.map(v=>v.close), close=last.close;
 const window=s.cadence==='daily-utc'?365:252;
 const mean=n>=200?prices.slice(-200).reduce((a,b)=>a+b,0)/200:null;
 const returns=n>=31?prices.slice(-31).slice(1).map((v,i)=>Math.log(v/prices[n-31+i])):null;
 const avg=returns?.reduce((a,b)=>a+b,0)!/30;
 const vol=returns?Math.sqrt(returns.reduce((a,b)=>a+(b-avg)**2,0)/29)*Math.sqrt(window)*100:null;
 const dd=n>=window?(close/Math.max(...prices.slice(-window))-1)*100:null;
 return {state:'fresh',asOf:last.at,observations:n,source:s.source,url:s.url,drawdownPct:dd!==null&&Number.isFinite(dd)?dd:null,trend200Pct:mean&&Number.isFinite(mean)?(close/mean-1)*100:null,vol30Pct:vol!==null&&Number.isFinite(vol)?vol:null,rangeDays:window};
}
