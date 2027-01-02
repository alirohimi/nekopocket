// Fixed public basket only; no vault or dynamic private identifiers accepted.
import {marketTools,type MarketEvidence} from '../ai/marketIntelligence';
import type {MarketPlan} from '../ai/marketConversation';
import type {EvidenceSeries} from './marketIndicators';
const DAY=86400000;
export const publicMarketBasket:MarketPlan={assets:[{kind:'listed',symbol:'^GSPC'},{kind:'listed',symbol:'GLDM'},{kind:'crypto',symbol:'BTC',id:'bitcoin',currency:'USD'}],history:true,timing:false,id:false,limited:false};
const macroIds=['T10Y3M','DFII10','DTWEXBGS','SAHMREALTIME'] as const;
export type MacroObservation={key:typeof macroIds[number];value:number;asOf:number;url:string};
export type PublicMarketSnapshot={checkedAt:number;series:Readonly<Record<string,EvidenceSeries|undefined>>;short:readonly MarketEvidence[];macro:readonly MacroObservation[];unavailable:readonly string[]};
const initial:PublicMarketSnapshot={checkedAt:0,series:{},short:[],macro:[],unavailable:[]};
let snapshot=initial, inFlight:Promise<PublicMarketSnapshot>|null=null;
export function getMarketInsightsEvidence():PublicMarketSnapshot{return snapshot;}
export function shouldRefreshPublicEvidence(enabled:boolean,visible:boolean,checkedAt:number,now:number):boolean{return enabled&&visible&&(!checkedAt||now-checkedAt>=15*60000);}
export function parseBitcoinDaily(raw:unknown,now:number):EvidenceSeries|null{
 const prices=(raw as {prices?:unknown[]}|null)?.prices;
 if(!Array.isArray(prices)||prices.length>370||prices.length<2)return null;
 const today=Math.floor(now/DAY)*DAY, points:EvidenceSeries['points']=[];
 let prior=0;
 for(const row of prices){
  if(!Array.isArray(row)||row.length!==2||typeof row[0]!=='number'||typeof row[1]!=='number'||!Number.isFinite(row[0])||!Number.isFinite(row[1])||row[1]<=0||row[0]<=prior||row[0]>now)return null;
  prior=row[0];
  if(row[0]>=today)continue;
  if(row[0]%DAY!==0)return null;
  points.push({at:row[0],close:row[1]});
 }
 return points.length?{key:'bitcoin',currency:'USD',source:'CoinGecko · completed UTC daily samples',url:'https://www.coingecko.com/en/coins/bitcoin',cadence:'daily-utc',fetchedAt:now,points}:null;
}
export function parseFredMacro(csv:string,now:number):MacroObservation[]{
 const lines=csv.trim().split(/\r?\n/);
 if(lines.length<2||lines.length>400)return [];
 const headers=lines[0].split(',');
 if(!['DATE','observation_date'].includes(headers[0]))return [];
 const out=new Map<MacroObservation['key'],MacroObservation>();
 for(const line of lines.slice(1)){
  const fields=line.split(',');if(fields.length!==headers.length||!/^\d{4}-\d{2}-\d{2}$/.test(fields[0]))continue;
  const at=Date.parse(fields[0]+'T00:00:00Z');if(!Number.isFinite(at)||at>now||new Date(at).toISOString().slice(0,10)!==fields[0])continue;
  for(const key of macroIds){
   const raw=fields[headers.indexOf(key)];if(!raw||raw==='.'||!raw.trim())continue;
   const value=Number(raw),expectedDays=key==='SAHMREALTIME'?65:10;
   if(!Number.isFinite(value)||now-at>expectedDays*DAY||key==='DTWEXBGS'&&value<=0)continue;
   const existing=out.get(key);if(!existing||at>existing.asOf)out.set(key,{key,value,asOf:at,url:'https://fred.stlouisfed.org/series/'+key});
  }
 }
 return [...out.values()];
}
async function boundedText(url:string,fetcher:typeof fetch):Promise<string>{
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),9000);
 try{
  const r=await fetcher(url,{signal:controller.signal,credentials:'omit',redirect:'error'});
  if(!r.ok||!r.body)throw new Error('public feed unavailable');
  const reader=r.body.getReader(),decoder=new TextDecoder();let text='',size=0;
  try{while(true){const v=await reader.read();if(v.done)break;size+=v.value.byteLength;if(size>400000){await reader.cancel();throw new Error('large response');}text+=decoder.decode(v.value,{stream:true});}text+=decoder.decode();return text;}finally{reader.releaseLock();}
 }finally{clearTimeout(timer);}
}
export function refreshMarketInsightsEvidence(fetcher:typeof fetch=fetch,clock=Date.now):Promise<PublicMarketSnapshot>{
 const now=clock();
 if(snapshot.checkedAt&&now-snapshot.checkedAt<15*60000)return Promise.resolve(snapshot);
 if(inFlight)return inFlight;
 const from=new Date(now-90*DAY).toISOString().slice(0,10);
 inFlight=Promise.all([
  marketTools.run(publicMarketBasket).catch(()=>[]),
  boundedText('https://api.coingecko.com/api/v3/coins/bitcoin/market_chart?vs_currency=usd&days=365&interval=daily',fetcher).then(s=>parseBitcoinDaily(JSON.parse(s),clock())).catch(()=>null),
  boundedText('https://fred.stlouisfed.org/graph/fredgraph.csv?id='+macroIds.join(',')+'&cosd='+from,fetcher).then(s=>parseFredMacro(s,clock())).catch(()=>[]),
 ]).then(([short,btc,macro])=>{
  const unavailable:string[]=[];
  for(const asset of publicMarketBasket.assets){
   if(!short.some(x=>x.asset.symbol===asset.symbol&&x.quote))unavailable.push(asset.symbol==='^GSPC'?'S&P 500 reference':asset.symbol==='GLDM'?'Gold reference':'Bitcoin reference');
  }
  if(!btc)unavailable.push('Bitcoin long history');
  if(macro.length<macroIds.length)unavailable.push('Some US macro data');
  // Keep previous observations as explicitly dated stale evidence; never present
  // cached results as new. The consumer re-evaluates freshness against now.
  snapshot={checkedAt:clock(),series:btc?{bitcoin:btc}:snapshot.series,short:short.length?short:snapshot.short,macro:macro.length?macro:snapshot.macro,unavailable};
  return snapshot;
 }).finally(()=>{inFlight=null;});
 return inFlight;
}

export interface PublicFact{label:string;value:string;url:string;asOf:number;stale:boolean}
export function publicFacts(key:string,s:PublicMarketSnapshot,now:number):PublicFact[]{
 const out:PublicFact[]=[];
 const symbol=key==='sp500'?'^GSPC':key==='gold'?'GLDM':key==='bitcoin'?'BTC':'';
 const e=s.short.find(x=>x.asset.symbol===symbol),q=e?.quote,h=e?.history;
 if(q&&Number.isFinite(q.asOf)&&q.asOf<=now&&q.price>0&&Number.isFinite(q.price)){
  const stale=q.status==='stale'||q.status==='reference'||now-q.asOf>(key==='bitcoin'?5*60000:4*DAY);
  const url=q.url;
  out.push({label:key==='sp500'?'S&P 500 reference':key==='gold'?'GLDM reference':'BTC USD reference',value:q.currency+' '+q.price.toLocaleString('en-US',{maximumFractionDigits:2}),url,asOf:q.asOf,stale});
  if(h&&h.asOf<=now){for(const [label,value] of [['7-day observed change',h.change7d],['30-day observed change',h.change30d],['30-day sampled drawdown',h.drawdown]] as const)
   if(typeof value==='number'&&Number.isFinite(value))out.push({label,value:value.toFixed(2)+'%',url,asOf:h.asOf,stale:stale||now-h.asOf>4*DAY});}
 }
 const relevant=key==='sp500'?['T10Y3M','SAHMREALTIME']:key==='gold'?['DFII10','DTWEXBGS']:[];
 const labels:Record<string,string>={T10Y3M:'US 10Y–3M yield spread',SAHMREALTIME:'US Sahm recession indicator',DFII10:'US 10Y real yield',DTWEXBGS:'Broad US dollar index'};
 for(const m of s.macro)if(relevant.includes(m.key)&&m.asOf<=now)
  out.push({label:labels[m.key],value:m.value.toFixed(2)+(m.key==='DTWEXBGS'?'':m.key==='T10Y3M'||m.key==='SAHMREALTIME'?' pp':'%'),url:m.url,asOf:m.asOf,stale:now-m.asOf>(m.key==='SAHMREALTIME'?65:10)*DAY});
 return out;
}
