// Read-only public market intelligence. The dispatcher accepts instruments and
// currencies, not a user message or vault. Provider evidence is kept on-device.
import type { EntryBudget } from './localCapitalDeployment';
import { calculateOrderArtifact } from './orderArtifact';
import { validMarketIntentTool } from '../../supabase/functions/neko-ai/marketIntentTool.mjs';
import { validMarketTool } from '../../supabase/functions/neko-ai/marketTool.mjs';
import { yahooChartUrl } from '../services/marketData';
import { observedPriceChart, type ObservedPriceChart } from '../insights/marketBriefing';
import { routeMarketConversation, type MarketAsset as Asset, type MarketPlan, type MarketTurn as Turn, type MarketDecision, type MarketSubject, type MarketOperation, type MarketReference } from './marketConversation';
export type { MarketPlan,MarketSubject,MarketReference } from './marketConversation';

type Quote = {price:number;currency:string;source:string;url:string;asOf:number;status:'recent'|'last-trade'|'stale'|'reference';change24h?:number;comparison?:'24h'|'previous close'};
type ObservedRange={low:number;high:number;observations:number;from:number;to:number};
type History = {change7d?:number;change30d?:number;drawdown?:number;range7d?:ObservedRange;range30d?:ObservedRange;asOf:number;source:string;observed?:ObservedPriceChart};
export type MarketEvidence = {asset:Asset;quote?:Quote;history?:History};
type Fetcher = (url:string,init?:RequestInit)=>Promise<Response>;
const DAY=86_400_000;
const cryptos:Record<string,string>={BTC:'bitcoin',ETH:'ethereum',SOL:'solana',BNB:'binancecoin',XRP:'ripple',ADA:'cardano',DOGE:'dogecoin',USDT:'tether',USDC:'usd-coin',AVAX:'avalanche-2',LINK:'chainlink'};
const cryptoAlias:Record<string,string>={bitcoin:'BTC',ethereum:'ETH',solana:'SOL',dogecoin:'DOGE',cardano:'ADA'};
const knownListed:Record<string,string>={CSPX:'CSPX.L',VWRA:'VWRA.L',VUAA:'VUAA.L',VUSA:'VUSA.L',SWDA:'SWDA.L',IWDA:'IWDA.L',GLD:'GLD',GLDM:'GLDM',SPY:'SPY',VOO:'VOO',VTI:'VTI',QQQ:'QQQ',AAPL:'AAPL',MSFT:'MSFT',NVDA:'NVDA',TSLA:'TSLA',AMZN:'AMZN',GOOGL:'GOOGL',META:'META',MSTR:'MSTR',BND:'BND',AGG:'AGG',VT:'VT',BB3M:'BB3M.L'};
const historyListed=new Set([...Object.values(knownListed),'GC=F','^GSPC']);
const currencySet=new Set(['USD','MYR','IDR','SGD','EUR','GBP','JPY','AUD','CAD','CHF','HKD','CNY','THB','PHP','INR','VND','KRW']);
const names:Record<string,string>={'tesla':'TSLA','apple stock':'AAPL','apple shares':'AAPL','microsoft':'MSFT','nvidia':'NVDA','amazon stock':'AMZN','alphabet stock':'GOOGL','microstrategy':'MSTR','ishares core s&p 500':'CSPX.L'};
const isId=(q:string)=>/\b(?:aku|saya|tolong|berapa|harga|gimana|bagaimana|sekarang|puncak|beli|rupiah|kurs)\b/i.test(q)&&!(/\b(?:what|how|should|my|i|price|buy)\b/i.test(q)&&!/\b(?:aku|saya|tolong|berapa|bagaimana|gimana)\b/i.test(q));
const currencyFor=(q:string,base:string)=>{
 const explicit=/\b(?:in|to|dalam|ke|denominated in)\s+(MYR|IDR|USD|EUR|SGD|GBP|JPY|AUD|CAD|CHF|HKD|CNY|THB|PHP|INR|VND|KRW)\b/i.exec(q);
 return explicit?.[1].toUpperCase()??(currencySet.has(base)?base:'USD');
};
function assetsIn(q:string,base:string):Asset[]{
 const matches:{at:number;asset:Asset}[]=[];
 const currency=currencyFor(q,base);
 const fx=/\b(USD|MYR|IDR|SGD|EUR|GBP|JPY|AUD|CAD|CHF|HKD|CNY|THB|PHP|INR|VND|KRW)\s*(?:\/|to|ke|vs\.?|→|against)\s*(USD|MYR|IDR|SGD|EUR|GBP|JPY|AUD|CAD|CHF|HKD|CNY|THB|PHP|INR|VND|KRW)\b/gi;
 for(const m of q.matchAll(fx)){
  const from=m[1].toUpperCase(),to=m[2].toUpperCase();
  if(from!==to)matches.push({at:m.index!,asset:{kind:'fx',symbol:from+'/'+to,from,to}});
 }
 for(const m of q.matchAll(/\b(?:bitcoin|ethereum|solana|dogecoin|cardano|BTC|ETH|SOL|BNB|XRP|ADA|DOGE|USDT|USDC|AVAX|LINK)(?:(?:[-/])?(?:MYR|USD|IDR|SGD|EUR|GBP))?\b/gi)){
  // ADA and LINK also ordinary language tokens; require uppercase or full asset name.
  if(['ada','link','sol'].includes(m[0])&&m[0]===m[0].toLowerCase())continue;
  const pair=/^([A-Za-z]+?)[-/]?(MYR|USD|IDR|SGD|EUR|GBP)$/i.exec(m[0]);
  const token=(pair&&cryptos[pair[1].toUpperCase()]?pair[1]:m[0]);
  const symbol=cryptoAlias[token.toLowerCase()]??token.toUpperCase();
  if(cryptos[symbol])matches.push({at:m.index!,asset:{kind:'crypto',symbol,id:cryptos[symbol],currency:pair&&cryptos[pair[1].toUpperCase()]?pair[2].toUpperCase():currency}});
 }
 for(const m of q.matchAll(/\b(?:[A-Z][A-Z0-9]{0,11}\.(?:L|KL|SI|HK|TO|AX|DE|PA)|CSPX|VWRA|VUAA|VUSA|SWDA|IWDA|GLD|GLDM|SPY|VOO|VTI|QQQ|AAPL|MSFT|NVDA|TSLA|AMZN|GOOGL|META|MSTR|BND|AGG|VT|BB3M)\b/g)){
  const symbol=knownListed[m[0]]??m[0];
  matches.push({at:m.index!,asset:{kind:'listed',symbol}});
 }
 // Explicit ticker syntax supports other unambiguous listed instruments.
 for(const m of q.matchAll(/(?:\bticker\s+|\$)([A-Z][A-Z0-9.=-]{0,17})\b/g)){
  if(!currencySet.has(m[1])&&!cryptos[m[1]])matches.push({at:m.index!,asset:{kind:'listed',symbol:knownListed[m[1]]??m[1]}});
 }
 for(const m of q.matchAll(/\b(?:tesla|apple stock|apple shares|microsoft|nvidia|amazon stock|alphabet stock|microstrategy|ishares core s&p 500)\b/gi)){
  matches.push({at:m.index!,asset:{kind:'listed',symbol:names[m[0].toLowerCase()]}});
 }
 for(const m of q.matchAll(/\b(?:gold|emas|gold futures|GC=F|s&p\s*500|sp500|\^GSPC)\b/gi)){
  const symbol=/gold|emas|GC=F/i.test(m[0])?'GC=F':'^GSPC';
  matches.push({at:m.index!,asset:{kind:'listed',symbol}});
 }
 // A typed ticker not in the curated registry can be safely queried
 // only when the current text clearly identifies it as a market instrument.
 // The feed must still return the exact same symbol. Never infer from holdings.
 const unknown=[...q.matchAll(/\b[A-Z][A-Z0-9]{1,5}(?:\.(?:L|KL|SI|HK|TO|AX|DE|PA))?\b/g)]
  .filter(m=>!matches.some(existing=>existing.at===m.index)&&!['US','UK','EU','MY','ID','GDP','CPI','PPI','PE','EPS','ROI','APR','APY','AI','API','DCA','ATH','ETF','ETFS','NASDAQ','NYSE','BUY','SELL','PRICE','MYR','USD','IDR','RM','RP','BTCMYR','BTCUSD'].includes(m[0])
   &&!!validMarketTool({name:'read_public_market',args:{symbol:m[0],currency:'default',detail:'quote'}},q));
 if(unknown.length===1&&/\b(?:stock|shares|ticker|saham|equity|etf|market price|quote|price|performance|performed|return)\b/i.test(q)){
  const m=unknown[0];matches.push({at:m.index!,asset:{kind:'listed',symbol:m[0]}});
 }
 // Prefer expressly named gold ETF over reference futures for same request.
 const hasNamedFund=matches.some(m=>m.asset.symbol==='CSPX.L');
 const hasMetalEtf=matches.some(m=>['GLD','GLDM'].includes(m.asset.symbol));
 const seen=new Set<string>();
 return matches.sort((a,b)=>a.at-b.at).filter(({asset})=>{
  if(asset.symbol==='^GSPC'&&hasNamedFund&&!/\^GSPC|index/i.test(q))return false;
  if(asset.symbol==='GC=F'&&hasMetalEtf&&!/GC=F|gold futures/i.test(q))return false;
  const key=asset.kind==='crypto'?asset.symbol+':'+asset.currency:asset.symbol;
  if(seen.has(key))return false;seen.add(key);return true;
 }).map(m=>m.asset);
}
function subjectFromValidatedTool(subject:unknown,question:string,base:string):Asset|null {
 const call=validMarketTool({name:'read_public_market',args:subject},question);
 if(!call)return null;
 const {symbol,currency}=call.args;
 const cur=currency==='default'?base:currency;
 return cryptos[symbol]?{kind:'crypto',symbol,id:cryptos[symbol],currency:currencySet.has(cur)?cur:'USD'}:{kind:'listed',symbol:knownListed[symbol]??symbol};
}
export function resolveMarketDecision(question:string,history:readonly Turn[]=[],base='USD',semantic?:MarketOperation):MarketDecision{
 return routeMarketConversation(question,history,base,assetsIn,isId,subjectFromValidatedTool,semantic);
}
export function resolveMarketReferenceLookup(lookup:unknown,question:string,history:readonly Turn[],base='USD'):MarketDecision|null{
 const intent=validMarketIntentTool(lookup);
 if(!intent)return null;
 return resolveMarketDecision(question,history,base,intent.args.operation);
}
export function marketReferenceFromLookup(lookup:unknown):MarketReference|undefined{
 return validMarketIntentTool(lookup)?.args;
}
export function marketSubjectFromLookup(lookup:unknown,question:string):MarketSubject|undefined{
 return validMarketTool(lookup,question)?.args;
}
export function resolveMarketPlan(question:string,history:readonly Turn[]=[],base='USD'):MarketPlan|null{
 const result=resolveMarketDecision(question,history,base);
 return result.kind==='market'?result.plan:null;
}
/** Validate the selected model tool locally too: only a public ticker taken
 * from the typed question is eligible; no model-chosen URL or private query. */
export function mayNeedMarketTool(question:string):boolean{
 const candidates=question.match(/(?<![A-Za-z0-9])[A-Z][A-Z0-9]{0,11}(?:\.(?:L|KL|SI|HK|TO|AX|DE|PA))?(?![A-Za-z0-9])/g)??[];
 return candidates.some(symbol=>!!validMarketTool({name:'read_public_market',args:{symbol,currency:'default',detail:'quote'}},question));
}
export function marketPlanFromLookup(lookup:unknown,question:string,base:string):MarketPlan|null{
 const call=validMarketTool(lookup,question);
 if(!call)return null;
 const {symbol,currency,detail}=call.args;
 const cur=currency==='default'?base:currency;
 const asset:Asset=cryptos[symbol]?{kind:'crypto',symbol,id:cryptos[symbol],currency:currencySet.has(cur)?cur:'USD'}:{kind:'listed',symbol:knownListed[symbol]??symbol};
 return {assets:[asset],timing:detail==='timing',history:detail!=='quote',id:isId(question),limited:false};
}
const positive=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x)&&x>0;
const finite=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x);
const timestamp=(value:unknown,now:number)=>positive(value)&&value*1000<=now+60_000?value*1000:undefined;
const statusFor=(asOf:number,now:number,kind:Asset['kind']):Quote['status']=>kind==='fx'?(now-asOf>3*DAY?'stale':'reference'):kind==='listed'?(now-asOf>7*DAY?'stale':'last-trade'):now-asOf>5*60_000?'stale':'recent';
function priceHistory(value:unknown,q:Quote,now:number,symbol:string):History|undefined{
 const raw=(value as {prices?:unknown})?.prices;
 if(!Array.isArray(raw)||raw.length>2000||!raw.every((x,i)=>Array.isArray(x)&&positive(x[0])&&x[0]<=now&&(x[1]===null||positive(x[1]))&&(i===0||x[0]>raw[i-1]?.[0])))return;
 const points=raw.filter((x):x is [number,number]=>positive(x[1])&&x[0]<=q.asOf);
 if(points.length<2||q.status==='stale')return;
 // Compare same source/currency price against observed points, not interpolate. 
 const at=q.asOf, nearest=(target:number)=>points.filter(p=>p[0]<=at).reduce<[number,number]|undefined>((best,p)=>!best||Math.abs(p[0]-target)<Math.abs(best[0]-target)?p:best,undefined);
 const change=(days:number)=>{const p=nearest(at-days*DAY);return p&&Math.abs(p[0]-(at-days*DAY))<=(q.source==='Yahoo Finance'?3*DAY:DAY)?100*(q.price/p[1]-1):undefined;};
 const span=points.filter(p=>p[0]>=at-30*DAY&&p[0]<=at);
 const peak=span.length?Math.max(q.price,...span.map(p=>p[1])):undefined;
 const coverage=span.length>1&&span[0][0]<=at-(q.source==='Yahoo Finance'?27:29)*DAY;
 const last=points[points.length-1]!;
 if(last[0]<at-(q.source==='Yahoo Finance'?3*DAY:DAY))return;
 const observed=(days:number):ObservedRange|undefined=>{
    const window=points.filter(p=>p[0]>=at-days*DAY&&p[0]<=at);
    const tolerance=q.source==='Yahoo Finance'?3*DAY:DAY;
    if(window.length<3||window[0][0]>at-days*DAY+tolerance||window[window.length-1][0]<at-tolerance)return undefined;
    const values=window.map(p=>p[1]);
    return {low:Math.min(q.price,...values),high:Math.max(q.price,...values),observations:window.length,from:window[0][0],to:at};
  };
  // Preserve only verified actual observations from the same request; never
 // interpolate, convert currencies, or treat a reference as a tradable share.
 const chart=observedPriceChart({symbol,currency:q.currency,source:q.source,url:q.url,observedAt:at,
   points:points.map(([at,close])=>({at,close})),
   stale:q.status==='reference'},now);
 return {change7d:change(7),change30d:change(30),drawdown:coverage&&peak?100*(q.price/peak-1):undefined,range7d:observed(7),range30d:observed(30),asOf:at,source:q.source,...(chart?{observed:chart}:{})};
}
export function createMarketTools(fetcher:Fetcher=(u,i)=>fetch(u,i),clock=Date.now){
 const cache=new Map<string,{result:MarketEvidence;checked:number}>();
 const inflight=new Map<string,Promise<MarketEvidence>>();
 const json=async(url:string)=>{
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),8000);
  try{const res=await fetcher(url,{signal:controller.signal,credentials:'omit',redirect:'error',headers:{Accept:'application/json'}});
   if(!res.ok)throw new Error('market feed unavailable');
   const length=Number(res.headers.get('content-length'));
   if(length>1_000_000||!res.body)throw new Error('invalid market response');
   const reader=res.body.getReader(), decoder=new TextDecoder();
   let size=0,body='';
   try{for(;;){const next=await reader.read();if(next.done)break;size+=next.value.byteLength;
    if(size>1_000_000){await reader.cancel();throw new Error('invalid market response');}
    body+=decoder.decode(next.value,{stream:true});
   }return JSON.parse(body+decoder.decode());}finally{reader.releaseLock();}
  }finally{clearTimeout(timer);}
 };
 const yahoo=async(symbol:string,now:number,history=false):Promise<{quote?:Quote;history?:History}>=>{
  const url=new URL(yahooChartUrl(symbol));if(history&&historyListed.has(symbol))url.searchParams.set('range','1mo');
  const j=await json(url.href);const chart=j?.chart?.result?.[0];const meta=chart?.meta;
  const at=timestamp(meta?.regularMarketTime,now);
  if(!positive(meta?.regularMarketPrice)||!at||meta?.symbol?.toUpperCase()!==symbol.toUpperCase()||typeof meta.currency!=='string'||!/^[A-Za-z]{3}$/.test(meta.currency))return {};
  const cur=meta.currency; // GBp remains pence, never silently treated as GBP.
  const daily=Array.isArray(chart?.timestamp)&&Array.isArray(chart?.indicators?.quote?.[0]?.close)?chart.timestamp.map((t:unknown,i:number)=>({at:positive(t)?t*1000:0,close:chart.indicators.quote[0].close[i]})).filter((row:{at:number;close:unknown})=>row.at<at-DAY/2&&positive(row.close)).sort((a:{at:number},b:{at:number})=>b.at-a.at):[];
  const prev=history?daily[0]?.close:meta.chartPreviousClose??meta.previousClose;
  const quote:Quote={price:meta.regularMarketPrice,currency:cur,asOf:at,source:'Yahoo Finance',url:'https://finance.yahoo.com/quote/'+encodeURIComponent(symbol)+'/',status:statusFor(at,now,'listed'),...(positive(prev)?{change24h:(meta.regularMarketPrice/prev-1)*100,comparison:'previous close' as const}:{})};
  const dates=chart?.timestamp,close=chart?.indicators?.quote?.[0]?.close;
  const prices=history&&Array.isArray(dates)&&Array.isArray(close)?dates.map((t:unknown,i:number)=>[positive(t)?t*1000:null,close[i]]):null;
  return {quote,history:prices?priceHistory({prices},quote,now,symbol):undefined};
 };
 const load=async(a:Asset,history:boolean):Promise<MarketEvidence>=>{
  const now=clock();
  if(a.kind==='fx'){
   try{const raw=await json('https://open.er-api.com/v6/latest/'+a.from);const at=timestamp(raw?.time_last_update_unix,now),price=raw?.rates?.[a.to];
    if(raw?.result==='success'&&raw?.base_code===a.from&&at&&positive(price))return {asset:a,quote:{price,currency:a.to,source:'ExchangeRate-API',url:'https://www.exchangerate-api.com/',asOf:at,status:statusFor(at,now,'fx')}};
   }catch{/* unavailable */}
   return {asset:a};
  }
  if(a.kind==='listed'){
   try{return {asset:a,...await yahoo(a.symbol,now,history)};}catch{if(history)try{return {asset:a,...await yahoo(a.symbol,now,false)};}catch{/* unavailable */}return {asset:a};}
  }
  const currency=a.currency.toLowerCase(),id=encodeURIComponent(a.id);
  const quoteTask=json('https://api.coingecko.com/api/v3/simple/price?ids='+id+'&vs_currencies='+currency+'&include_24hr_change=true&include_last_updated_at=true').catch(()=>null);
  const historyTask=history?json('https://api.coingecko.com/api/v3/coins/'+id+'/market_chart?vs_currency='+currency+'&days=31').catch(()=>null):Promise.resolve(null);
  const [raw,chart]=await Promise.all([quoteTask,historyTask]);
  const cell=raw?.[a.id],at=timestamp(cell?.last_updated_at,now),price=cell?.[currency];
  if(at&&positive(price)){
   const change=cell[currency+'_24h_change'];
   const quote:Quote={price,currency:a.currency,asOf:at,status:statusFor(at,now,'crypto'),source:'CoinGecko',url:'https://www.coingecko.com/en/coins/'+id,...(finite(change)?{change24h:change,comparison:'24h' as const}:{})};
   return {asset:a,quote,history:priceHistory(chart,quote,now,a.symbol)};
  }
  // Existing Yahoo relay is a bounded alternative for supported coin pairs;
  // never silently convert another currency or call it an exchange fill.
  try{
   const {quote}=await yahoo(a.symbol+'-'+a.currency,now);
   if(quote?.currency===a.currency)return {asset:a,quote:{...quote,status:statusFor(quote.asOf,now,'crypto')}};
  }catch{/* no alternative */}
  return {asset:a};
 };
 const execute=(a:Asset,history:boolean)=>{
  const key=JSON.stringify([a,history]),now=clock(),hit=cache.get(key);
  if(hit&&now-hit.checked<30_000){const q=hit.result.quote;return Promise.resolve({...hit.result,quote:q?{...q,status:statusFor(q.asOf,now,a.kind)}:undefined});}
  const active=inflight.get(key);if(active)return active;
  const promise=load(a,history).then(result=>{
   if(cache.size>=64)cache.delete(cache.keys().next().value!);
   if(result.quote)cache.set(key,{result,checked:clock()});
   return result;
  }).finally(()=>inflight.delete(key));
  inflight.set(key,promise);return promise;
 };
 return {run:async(plan:MarketPlan):Promise<MarketEvidence[]>=>Promise.all(plan.assets.slice(0,4).map(a=>execute(a,plan.history)))};
}
export const marketTools=createMarketTools();
const percent=(n:number)=>new Intl.NumberFormat('en-US',{signDisplay:'exceptZero',maximumFractionDigits:2,minimumFractionDigits:2}).format(n)+'%';
const money=(n:number,currency:string,id:boolean)=>currency+' '+new Intl.NumberFormat(id?'id-ID':'en-US',{maximumFractionDigits:n<1?6:2,minimumFractionDigits:n<1?0:2}).format(n);
const time=(ms:number)=>new Date(ms).toISOString().replace('T',' ').slice(0,16)+' UTC';
function heading(a:Asset){
 if(a.symbol==='GC=F')return 'GC=F (COMEX gold futures, not spot gold)';
 if(a.symbol==='^GSPC')return 'S&P 500 index (^GSPC)';
 return a.symbol;
}
export function renderMarketEvidence(plan:MarketPlan,results:readonly MarketEvidence[]):string {
 const id=plan.id;
 const lines=results.map(r=>{
  const q=r.quote;
  if(!q)return '- **'+heading(r.asset)+':** '+(id?'Data harga terverifikasi tidak tersedia saat ini.':'Verified market price unavailable right now.');
  const status=q.status==='recent'?(id?'harga indikatif terkini':'recent indicative quote'):q.status==='last-trade'?(id?'harga perdagangan terakhir (mungkin tertunda atau pasar tutup)':'last reported trade (may be delayed or market closed)'):q.status==='reference'?(id?'kurs referensi harian':'daily reference rate'):(id?'data lama, bukan harga live':'stale, not a live price');
  let s='- **'+heading(r.asset)+': '+money(q.price,q.currency,id)+'**'+(q.status!=='stale'&&q.change24h!==undefined?' · '+percent(q.change24h)+' ('+(q.comparison==='24h'?'24h':id?'vs penutupan sebelumnya':'vs previous close')+')':'')+'\n  '+status+' · '+time(q.asOf)+' · ['+q.source+']('+q.url+')';
  if(r.asset.kind==='crypto')s+='; '+(id?'referensi pasar, bukan harga eksekusi broker.':'market reference, not your exchange fill.');
  if(r.history&&q.status!=='stale'){
   const h=r.history;const parts=[h.change7d===undefined?'':'7d '+percent(h.change7d),h.change30d===undefined?'':'30d '+percent(h.change30d),h.drawdown===undefined?'':(id?'dari puncak 30 hari ':'from observed 30d high ')+percent(h.drawdown)].filter(Boolean);
   if(parts.length)s+='\n  '+parts.join(' · ')+'.';
   for(const [days,range] of [[7,h.range7d],[30,h.range30d]] as const){
    if(range)s+='\n  '+(id?'Rentang harga teramati ':'Observed sampled '+days+'-day range: ')+(id?days+' hari: ':'')+money(range.low,q.currency,id)+' – '+money(range.high,q.currency,id)+' ('+range.observations+' '+(id?'sampel':'samples')+').';
   }
  }
  if(plan.history&&(!r.history||r.history.change30d===undefined))s+='\n  '+(id?'Riwayat 30 hari belum terverifikasi.':'30-day history not verified.');
  return s;
 });
 if(plan.limited)lines.push(id?'Maksimum empat instrumen per permintaan.':'Showing up to four instruments per request.');
 return lines.join('\n\n');
}
function entryAnalysis(plan:MarketPlan,results:readonly MarketEvidence[],budget?:EntryBudget){
 const id=plan.id,selected=plan.entrySymbol?results.find(r=>r.asset.symbol===plan.entrySymbol):results.length===1?results[0]:undefined,q=selected?.quote;
 if(!plan.timing)return '';
 if(!q||q.status!=='recent')return id?'Tanpa harga terkini yang terverifikasi, aku tidak akan menghitung level limit.':'Without a verified recent quote, I would not calculate limit levels.';
 const artifact=calculateOrderArtifact(plan,results,budget);
 if(!artifact)return id?'Level limit tidak tersedia untuk harga ini.':'Limit levels are unavailable for this quote.';
 const levels=artifact.rows.map(r=>r.price),useObservedLow=artifact.observedLow;
 const cash=artifact.rows.every(r=>r.budget!==null)?artifact.rows.map(r=>r.budget!):null;
 const total=cash?cash.reduce((s,n)=>s+n,0):null;
 const currency=q.currency;
 const title=id?'### Contoh tiga harga buy limit':'### Example limit order prices';
 const header=cash?(id?'| Order | Harga limit | Dana |':'| Order | Limit price | Budget |'):(id?'| Order | Harga limit |':'| Order | Limit price |');
 const labels=id?['Dekat (−1%)',useObservedLow?'Terendah 7 hari':'Turun (−2%)','Lebih dalam (−5%)']:['Near (−1%)',useObservedLow?'7-day observed low':'Dip (−2%)','Deeper (−5%)'];
 const rows=levels.map((level,i)=>'| '+labels[i]+' | '+money(level,currency,id)+(cash?' | '+money(cash[i],currency,id):'')+' |');
 const table=[header,cash?'| --- | ---: | ---: |':'| --- | ---: |',...rows].join('\n');
 const h=selected?.history;
 const observed=h?.range7d?(id?'Rentang 7 hari teramati: ':'Observed 7-day range: ')+money(h.range7d.low,currency,id)+' – '+money(h.range7d.high,currency,id)+'.':'';
 const quote=(id?'Referensi: ':'Reference: ')+money(q.price,currency,id)+' · '+time(q.asOf)+' · ['+q.source+']('+q.url+').';
 const size=total===null?'':(id?'Total: ':'Total: ')+'**'+money(total,currency,id)+'**'+(selected?.asset.symbol==='BTC'?' (~'+new Intl.NumberFormat(id?'id-ID':'en-US',{maximumFractionDigits:8}).format(total/q.price)+' BTC '+(id?'pada harga referensi':'at reference price')+')':'')+'.';
 return [title,table,size,quote,observed,id?'Simulasi, bukan prediksi atau jaminan harga terisi. Periksa order book dan biaya bursa; harga bisa naik tanpa menyentuh limit.':'Illustrative, not a forecast; fills are not guaranteed. Check the exchange order book and fees; price may rise without hitting the limits.'].filter(Boolean).join('\n\n');
}
export function composeMarketAnswer(local:string|null,plan:MarketPlan,results:readonly MarketEvidence[],budget?:EntryBudget):string{
 const evidence=renderMarketEvidence(plan,results);
 const genericEntry=/\*\*(?:Entry strategy: buy now or use a limit order\?|Strategi masuk: beli sekarang atau limit order\?)\*\*/i;
 const retained=plan.timing?local?.split(genericEntry)[0]:local;
 const analysis=entryAnalysis(plan,results,budget);
 // Omit the obsolete "I do not have a live quote" line from the prior
 // deterministic timing renderer only when actual tool evidence replaces it.
 const base=retained?.replace(/(?:Aku tidak punya harga pasar|I do not have a live)[^\n]*$/gm,'').trim()??'';
 if(plan.timing&&results.some(r=>r.quote?.status==='recent')&&analysis.includes('###'))return [base,analysis,results.length>1?renderMarketEvidence(plan,results.filter(r=>r.asset.symbol!==plan.entrySymbol)):null].filter(Boolean).join('\n\n');
 return [base,plan.id?'**Data pasar**':'**Market data**',evidence,analysis].filter(Boolean).join('\n\n');
}
