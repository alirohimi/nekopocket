import type {CoachContext} from '../ai/coach';
import {eligibleDeploymentHoldings} from './capitalDeployment';
import {resolveTargetBucketKey} from './rebalance';
import {FAMED_STRATEGIES, type QuoteSnapshot} from '../domain/types';
import {formatMoney} from '../domain/enums';
import {resolveMarketProfile,type MarketProfile} from './marketProfiles';
import {computeMarketIndicators,type EvidenceSeries,type MarketIndicators} from './marketIndicators';
import {publicFacts,type PublicMarketSnapshot,type PublicFact} from './marketEvidence';
type Context=Pick<CoachContext,'portfolio'|'valuation'|'prefs'|'accounts'|'holdings'|'emergency'|'contributions'|'quotes'>;
type Evidence=Readonly<Record<string,EvidenceSeries|undefined>>;
type Card={profile:MarketProfile;valueBase:number|null;weightPct:number|null;symbols:string[];accounts:string[];quotes:QuoteSnapshot[];indicators:MarketIndicators;scenarioImpactPct:number|null;pending:boolean;facts?:PublicFact[];capPct?:number};
export type MarketInsightsModel={base:string;totalBase:number|null;monthLoggedBase:number;pendingBase:number;reviewBase:number;estimated:boolean;cards:Card[];targets:{key:string;actualPct:number;targetPct:number}[];scenarioPct:number|null;warnings:{kind:'reconcile'|'data'|'cap'|'target'|'logged';text:string}[]};
const day=86400000, myOffset=8*3600000;
const valid=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x)&&x>=0;
function ownWeights(p:Context['prefs']):Record<string,number>{
 const k=p.coachStrategy;
 const weights:Record<string,number>=k&&k!=='custom'&&Object.prototype.hasOwnProperty.call(FAMED_STRATEGIES,k)?FAMED_STRATEGIES[k as keyof typeof FAMED_STRATEGIES].allocation:k&&k!=='custom'?{}:p.targetAllocation??{};
 const entries=Object.entries(weights);
 if(entries.some(([_,v])=>!valid(v)))return {};
 const sum=entries.reduce((n,[_,v])=>n+v,0);
 return sum>0&&Number.isFinite(sum)?Object.fromEntries(entries.filter(([,v])=>v>0).map(([k,v])=>[k,100*v/sum])):{};
}
function shock(profile:MarketProfile):number|null{
 switch(profile.kind){case 'equity-index':case 'equity-stock':return -30;case 'bitcoin':return -60;case 'gold':return -10;case 'cash':return 0;default:return null;}
}
const clean=(s:string)=>s.replace(/[\r\n<>*#|]/g,' ').slice(0,80);
export function buildMarketInsights(ctx:Context,now:number,evidence:Evidence={},publicSnapshot?:PublicMarketSnapshot):MarketInsightsModel{
 const base=ctx.prefs.baseCurrency, out:MarketInsightsModel={base,totalBase:null,monthLoggedBase:0,pendingBase:0,reviewBase:0,estimated:false,cards:[],targets:[],scenarioPct:null,warnings:[]};
 const excluded=new Set((ctx.emergency?.items??[]).filter(i=>i.kind==='account').map(i=>i.accountId));
 const accounts=ctx.accounts.filter(a=>!a.isSubView&&a.accountType!=='cash'&&!excluded.has(a.id));
 const ids=new Set(accounts.map(a=>a.id));
 const activeMonth=new Date(now+myOffset).toISOString().slice(0,7), seen=new Set<string>();
 for(const c of ctx.contributions??[]){
  if(!ids.has(c.accountId)||seen.has(c.id)||!valid(c.amountBase)||!valid(c.date)||c.date>now||new Date(c.date+myOffset).toISOString().slice(0,7)!==activeMonth)continue;
  seen.add(c.id);out.monthLoggedBase+=c.amountBase;
 }
 out.monthLoggedBase=Math.round(out.monthLoggedBase*100)/100;
 for(const a of ctx.valuation?.accounts??[])if(ids.has(a.account.id)){
  out.pendingBase+=a.contributionReconciliation?.pendingBase??0;
  out.reviewBase+=a.contributionReconciliation?.reviewBase??0;
 }
 const eligible=eligibleDeploymentHoldings(ctx);
 const inputs=eligible?.inputs??ctx.holdings.filter(h=>ids.has(h.accountId)).map(h=>({id:h.id,accountId:h.accountId,accountName:accounts.find(a=>a.id===h.accountId)?.platformName??'',symbol:h.symbol,assetClass:h.assetClass,valueBase:null,accountType:undefined,isPendingContribution:false}));
 const total=eligible?.inputs.reduce((a,h)=>a+h.valueBase,0)??null;
 out.totalBase=total!==null&&total>0&&Number.isFinite(total)?total:null;
 out.estimated=!!eligible&&(eligible.stale||eligible.statement||out.pendingBase>0);
 const grouped=new Map<string,Card>();
 const bucketTotals=new Map<string,number>(),targets=ownWeights(ctx.prefs),targetKeys=Object.keys(targets);
 for(const h of inputs){
  if(h.valueBase===0)continue;
  const profile=resolveMarketProfile(h.symbol,h.assetClass);
  const gkey=h.isPendingContribution?'pending-cash':profile.key;
  const current=grouped.get(gkey)??{profile:h.isPendingContribution?{...profile,key:gkey,label:'Unreconciled contribution cash'}:profile,valueBase:h.valueBase===null?null:0,weightPct:null,symbols:[],accounts:[],quotes:[],indicators:computeMarketIndicators(Object.prototype.hasOwnProperty.call(evidence,profile.key)?evidence[profile.key]:undefined,profile,now),scenarioImpactPct:null,pending:!!h.isPendingContribution};
  if(current.valueBase!==null&&h.valueBase!==null)current.valueBase+=h.valueBase;
  else current.valueBase=null;
  if(!current.symbols.includes(h.symbol))current.symbols.push(h.symbol);
  const name=clean(h.accountName);
  if(name&&!current.accounts.includes(name))current.accounts.push(name);
  const q=Object.prototype.hasOwnProperty.call(ctx.quotes,h.symbol)?ctx.quotes[h.symbol]:undefined;
  if(q&&q.symbol===h.symbol&&valid(q.asOf)&&q.asOf<=now&&valid(q.price)&&q.price>0&&!current.quotes.some(x=>x.symbol===q.symbol))current.quotes.push(q);
  grouped.set(gkey,current);
  let klass=h.assetClass;
  if(profile.kind==='gold')klass='gold';
  else if(profile.kind==='bitcoin')klass='crypto';
  else if(profile.kind==='cash')klass=h.assetClass;
  if(profile.kind!=='unknown'&&h.valueBase!==null){
   const bucket=resolveTargetBucketKey(klass,targetKeys);
   if(bucket)bucketTotals.set(bucket,(bucketTotals.get(bucket)??0)+h.valueBase);
  }
 }
 out.cards=[...grouped.values()].sort((a,b)=>(b.valueBase??0)-(a.valueBase??0)||a.profile.label.localeCompare(b.profile.label));
 const caps=ctx.prefs.marketRiskCaps??{};
 let completeScenario=out.totalBase!==null,totalImpact=0;
 for(const c of out.cards){
  if(out.totalBase!==null&&c.valueBase!==null)c.weightPct=100*c.valueBase/out.totalBase;
  const s=shock(c.profile);
  if(c.weightPct===null||s===null)completeScenario=false;
  else {c.scenarioImpactPct=c.weightPct*s/100;totalImpact+=c.scenarioImpactPct;}
  const cap=Object.prototype.hasOwnProperty.call(caps,c.profile.key)?caps[c.profile.key]:undefined;
  if(valid(cap)&&cap<=100)c.capPct=cap;
  if(publicSnapshot)c.facts=publicFacts(c.profile.key,publicSnapshot,now);
  if(valid(cap)&&cap<=100&&c.weightPct!==null&&c.weightPct>cap+0.00001)out.warnings.push({kind:'cap',text:c.profile.label+' exceeds your '+cap+'% configured exposure cap.'});
 }
 if(completeScenario)out.scenarioPct=totalImpact;
 const unknown=out.cards.some(c=>c.profile.kind==='unknown');
 if(out.totalBase!==null&&!unknown)
  out.targets=targetKeys.map(key=>({key,actualPct:100*(bucketTotals.get(key)??0)/out.totalBase!,targetPct:targets[key]}));
 if(out.reviewBase>0)out.warnings.unshift({kind:'reconcile',text:'Some contributions are not reflected in your broker valuations. Update recorded holdings/cash and reconcile before relying on portfolio weights.'});
 else if(out.totalBase===null)out.warnings.unshift({kind:'data',text:'Investable allocation is incomplete. Market information can be shown independently of your portfolio weights.'});
 if(out.pendingBase>0)out.warnings.push({kind:'reconcile',text:'Pending contribution cash is an estimate, not an executed investment.'});
 if(unknown)out.warnings.push({kind:'data',text:'One or more exposures are unidentified; full scenario and allocation comparisons are withheld.'});
 if(out.estimated)out.warnings.push({kind:'data',text:'Recorded valuations include estimates or older evidence. Check actual broker values.'});
 if(!targetKeys.length)out.warnings.push({kind:'target',text:'No explicit allocation target recorded.'});
 if(out.monthLoggedBase>0)out.warnings.push({kind:'logged',text:'This month already has logged contributions. Confirm broker credits and order fills before logging more; a fill is not another deposit.'});
 return out;
}
export function marketCondition(c:MarketInsightsModel['cards'][number],locale:'en'|'id'='en'):string{
 const id=locale==='id';
 if(c.profile.kind==='cash')return id?'Kas / likuiditas':'Cash / liquidity';
 if(c.profile.kind==='unknown')return id?'Exposure belum teridentifikasi':'Unidentified exposure';
 if(c.indicators.trend200Pct!==null)return (id?'Tren 200 sesi: ':'200-session trend: ')+(c.indicators.trend200Pct>=0?(id?'di atas rata-rata':'above average'):(id?'di bawah rata-rata':'below average'));
 const f=c.facts?.find(x=>x.label==='30-day observed change'&&!x.stale);
 if(f)return (id?'Perubahan teramati 30 hari: ':'Observed 30-day change: ')+f.value;
 return id?'Arah pasar belum terverifikasi':'Market trend not verified';
}
const pct=(x:number|null)=>x===null?'—':x.toFixed(1)+'%';
export function renderMarketInsights(m:MarketInsightsModel,locale:'en'|'id'):string{
 const id=locale==='id', money=(v:number)=>formatMoney(v,m.base,{locale:id?'id-ID':'en-US'});
 const list=m.cards.slice(0,12).map(c=>'- '+clean(c.profile.label)+': '+(c.weightPct===null?(id?'bobot belum tersedia':'weight unavailable'):pct(c.weightPct))+(' · '+marketCondition(c,locale)));
 const flags=m.warnings.map(w=>id?({reconcile:'Periksa rekonsiliasi saldo dan kontribusi.',data:'Data atau valuasi belum lengkap; lihat detail di Market Insights.',cap:w.text,target:'Belum ada target alokasi yang ditetapkan.',logged:'Kontribusi sudah dicatat; jangan menghitung deposit dua kali.'}[w.kind]):w.text);
 return (id?'**Market Insights portofoliomu**':'**Your portfolio market insights**')+'\n\n'+(m.totalBase===null?(id?'Valuasi investasi belum lengkap.':'Investable valuation is incomplete.'):(id?'Nilai investasi tercatat: ':'Recorded investable value: ')+money(m.totalBase))+'\n'+(id?'Kontribusi tercatat bulan ini: ':'Logged contribution this month: ')+money(m.monthLoggedBase)+'\n\n'+list.join('\n')+'\n\n'+(m.scenarioPct===null?(id?'Stress test lengkap belum dapat dihitung.':'Full stress test unavailable.'):(id?'Simulasi stres (bukan prediksi): ':'Illustrative stress scenario (not a forecast): ')+pct(m.scenarioPct))+'\n\n'+(id?'**Yang perlu diperiksa**':'**What to check**')+'\n'+[...new Set(flags)].map(x=>'- '+x).join('\n')+'\n\n'+(id?'Buka Portfolio → Market Insights untuk bukti, waktu data dan detail. Tidak ada transaksi otomatis.':'Open Portfolio → Market Insights for evidence, timestamps and details. No trade is placed.');
}
const starter=(q:string)=>/\b(?:market insights|market intelligence|market radar|radar pasar|insight pasar|indikator pasar)\b/i.test(q)&&!/\b(?:code|coding|develop|build|implement|program|buatkan website)\b/i.test(q);
export function isMarketInsightsQuestion(q:string,history:readonly {role:string;text:string}[]):boolean{
 if(starter(q))return true;
 if(!/^\s*(?:so what should i do|what should i check|what about my plan|how about mine|jadi (?:aku|saya) harus apa|terus gimana|gimana selanjutnya)[?!.\s]*$/i.test(q))return false;
 const last=[...history].reverse().find(x=>x.role==='user');
 return !!last&&starter(last.text);
}
