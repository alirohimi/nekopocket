import {useState,useEffect,type CSSProperties} from 'react';
import {useVaultStore} from '../store/store';
import {useLiveData} from '../hooks/useLiveData';
import {buildMarketInsights,type MarketInsightsModel} from '../insights/marketInsights';
import {getMarketInsightsEvidence,refreshMarketInsightsEvidence,shouldRefreshPublicEvidence,publicFacts,type PublicMarketSnapshot} from '../insights/marketEvidence';
import {calculateScenario,chartForProfile,scenarioClass,SCENARIOS,type ScenarioShocks} from '../insights/marketBriefing';
import {MarketPriceChart} from '../components/MarketPriceChart';
import {formatMoney} from '../domain/enums';
import './marketBriefing.css';
type Asset=MarketInsightsModel['cards'][number];
const fmtPct=(n:number|null)=>n===null?'Unavailable':(n>0?'+':'')+n.toFixed(1)+'%';
const date=(n:number)=>new Date(n).toISOString().slice(0,16).replace('T',' ')+' UTC';
const basis=(n:number|null)=>n===null?'Not available':n.toFixed(1)+'%';
const label=(key:string)=>({equity:'Stocks',crypto:'Crypto',gold:'Gold',cash:'Cash','equity-us':'US stocks','equity-local':'Local stocks',etf:'ETFs',mmf:'Money market',international:'International stocks'}[key]??key);
function color(c:Asset){return c.pending?'#94a3b8':c.profile.kind==='bitcoin'?'#f29e4c':c.profile.kind==='gold'?'#e6c45d':c.profile.kind==='cash'?'#2ab7a9':c.profile.kind==='unknown'?'#64748b':'#8987ef';}
function briefCondition(c:Asset){
 if(c.profile.kind==='cash')return c.pending?'Not yet invested':'Cash and liquidity';
 if(c.profile.kind==='unknown')return 'Investment type not verified';
 const i=c.indicators;
 if(i.state==='fresh'&&i.trend200Pct!==null)return i.trend200Pct>=0?'Price above its long-term average':'Price below its long-term average';
 const f=c.facts?.find(x=>x.label==='30-day observed change'&&!x.stale);
 if(f)return 'Observed monthly price change: '+f.value;
 return 'Long-term direction not verified';
}
function assetLabel(c:Asset){return c.profile.key==='sp500'?'S&P 500':c.profile.key==='gold'?'Gold':c.profile.label;}
function referenceLabel(c:Asset){return c.profile.key==='bitcoin'?'BTC USD reference':c.profile.key==='sp500'?'S&P 500 index reference':c.profile.key==='gold'?'GLDM reference':'Market reference';}
function tone(n:number|null){return n===null?'':n<0?'mb-negative':n>0?'mb-positive':'';}
function Metric({name,value,explanation,sign=false}:{name:string;value:number|null;explanation:string;sign?:boolean}){
 return <div className="mb-metric"><span>{name}</span><strong className={sign?tone(value):''}>{value===null?'Not available':sign?fmtPct(value):basis(value)}</strong><small>{explanation}</small></div>;
}
function AssetDetail({asset:c,snapshot,onCap}:{asset:Asset;snapshot:PublicMarketSnapshot;onCap?:(cap:number|null)=>void}){
 const now=Date.now(),i=c.indicators,f=c.facts??publicFacts(c.profile.key,snapshot,now),chart=chartForProfile(c.profile,snapshot,now);
 const [capText,setCapText]=useState(c.capPct===undefined?'':String(c.capPct));
 const quote=f.find(x=>x.label.endsWith('reference'));
 const observed=f.find(x=>x.label==='30-day observed change'),drawdown=f.find(x=>x.label==='30-day sampled drawdown');
 if(c.profile.kind==='unknown')return <div className="mb-empty">This holding hasn’t been identified reliably. Check its ticker or holding details; no market signal is assumed.</div>;
 if(c.profile.kind==='cash')return <div className="mb-empty">{c.pending?'This is estimated contribution cash, not an executed investment. Check your broker balance.':'Cash is used for liquidity. Check your actual balance, accessibility and recorded yield, rather than a price chart.'}</div>;
 return <div className="mb-asset-detail">
   <div className="mb-detail-intro"><div><span className="mb-small">{referenceLabel(c)}</span><strong>{quote?.value??'Quote unavailable'}</strong>{quote&&<small>{quote.stale?'Older reference':'Last verified observation'} · {date(quote.asOf)}</small>}</div><span className="mb-tag">{i.state==='fresh'?'History available':chart?.stale?'Older history':chart?'Observed history':'Limited data'}</span></div>
   <p className="mb-condition">{briefCondition({...c,facts:f})}. {c.profile.kind==='bitcoin'?'Crypto prices can move sharply; compare the exposure against your chosen limit.':c.profile.kind==='gold'?'Gold can behave differently from stocks, but its price can still fall.':'Stock market changes affect the funds that track this exposure; a reference index is not your fund price.'}</p>
   {chart?<MarketPriceChart key={c.profile.key} chart={chart} label={assetLabel(c)}/>:<div className="mb-empty"><strong>Historical prices unavailable</strong><span>Not enough verified observations to draw a chart. Try refreshing the market data later.</span></div>}
   <div className="mb-metrics">
    <div className="mb-metric"><span>Recent price change</span><strong>{observed&&!observed.stale?observed.value:'Not available'}</strong><small>Observed last 30 days</small></div>
    {i.drawdownPct!==null?<Metric name="Below recent peak" value={i.drawdownPct} explanation="Over the past 52 weeks" sign/>:<div className="mb-metric"><span>Below recent peak</span><strong>{drawdown&&!drawdown.stale?drawdown.value:'Not available'}</strong><small>{drawdown&&!drawdown.stale?'Observed 30-day high':'Insufficient verified history'}</small></div>}
    <Metric name="Long-term trend" value={i.trend200Pct} explanation="Versus 200-session average" sign/>
    <Metric name="Price swings" value={i.vol30Pct} explanation="Annualized from 30 sessions"/>
   </div>
   {c.profile.kind==='bitcoin'&&onCap&&<details className="mb-disclosure"><summary>Your Bitcoin allocation limit {c.capPct!==undefined?'('+c.capPct+'%)':''}</summary><p>Set your own maximum share of invested assets. This is not a trading signal.</p><form className="mb-cap" onSubmit={e=>{e.preventDefault();const n=Number(capText);if(capText.trim()&&Number.isFinite(n)&&n>=0&&n<=100)onCap(n);}}><label><span>Maximum exposure (%)</span><input aria-label="Maximum Bitcoin exposure" type="number" min="0" max="100" step=".1" inputMode="decimal" value={capText} onChange={e=>setCapText(e.target.value)} placeholder="Your own limit"/></label><button className="btn sm" disabled={!capText.trim()} type="submit">Save cap</button><button type="button" className="btn ghost sm" onClick={()=>{setCapText('');onCap(null);}}>Clear</button></form></details>}
   <details className="mb-disclosure"><summary>Sources and observations</summary>
    {!f.length&&<p>No verified reference figures available for this asset right now.</p>}
    {f.map(x=><div key={x.label} className="mb-source-row"><div><span>{x.label}</span><b>{x.value}</b></div><small><a href={x.url} target="_blank" rel="noreferrer">Source</a> · {date(x.asOf)}{x.stale?' · Older reference':''}</small></div>)}
    {i.asOf&&<p>{i.observations} historical observations · {date(i.asOf)} · {i.state}{i.url&&<> · <a href={i.url} target="_blank" rel="noreferrer">{i.source}</a></>}</p>}
    {c.quotes.map(q=><p key={q.symbol}>{q.symbol}: {q.currency} {q.price.toLocaleString('en-US')} · {q.source} · {date(q.asOf)} (recorded holding quote, not a broker statement)</p>)}
    <p>Historical trends describe price movements, not future results. A 200-session trend compares the latest completed price to its average; volatility describes historical price fluctuations, not the likely direction.</p>
   </details>
 </div>;
}
function CrashSimulator({model}:{model:MarketInsightsModel}){
 const [mode,setMode]=useState<'moderate'|'severe'|'custom'>('severe');
 const [custom,setCustom]=useState<ScenarioShocks>(SCENARIOS.severe);
 const money=(n:number)=>formatMoney(n,model.base);
 const active=mode==='custom'?custom:SCENARIOS[mode];
 const result=model.scenarioPct===null?null:calculateScenario(model.totalBase,model.cards,active);
 const classes=(['equity','bitcoin','gold'] as const).filter(k=>model.cards.some(c=>scenarioClass(c.profile)===k));
 const names={equity:'Stocks',bitcoin:'Bitcoin',gold:'Gold',cash:'Cash'};
 return <section className="mb-section mb-stress" aria-labelledby="mb-crash-title">
  <div className="mb-section-title"><div><h3 id="mb-crash-title">What if markets fall?</h3><p>Try a hypothetical crash. It won’t change your investments.</p></div><span className="mb-tag">Simulation</span></div>
  {!result?<div className="mb-empty"><strong>Full scenario unavailable</strong><span>Update pending balances or unidentified holdings first so the estimated loss is based on reliable weights.</span></div>:<>
   <div className="mb-segments mb-presets" aria-label="Crash scenario">{(['moderate','severe','custom'] as const).map(m=><button key={m} aria-pressed={mode===m} type="button" onClick={()=>{if(m==='custom')setCustom({...active});setMode(m);}}>{m==='moderate'?'Moderate':m==='severe'?'Severe':'Custom'}</button>)}</div>
   <div className="mb-assumptions">{classes.map(k=>mode==='custom'?<label key={k} className="mb-shock"><span>{names[k]} <b>{fmtPct(active[k])}</b></span><input aria-label={names[k]+' assumed change'} type="range" min="-100" max="0" step="1" value={active[k]} onChange={e=>setCustom(v=>({...v,[k]:Number(e.target.value)}))}/></label>:<span className="mb-tag" key={k}>{names[k]} {fmtPct(active[k])}</span>)}</div>
   <div className="mb-impact" aria-live="polite"><div><span>Potential loss</span><strong className={result.impactBase<0?'mb-negative':''}>{money(Math.abs(result.impactBase))}</strong><b>{fmtPct(result.impactPct)}</b></div><div><span>Value remaining{model.estimated?' (estimated)':''}</span><strong>{money(result.remainingBase)}</strong></div></div>
   <div className="mb-impact-bar" role="img" aria-label={'Remaining '+(100+result.impactPct).toFixed(1)+' percent; hypothetical loss '+Math.abs(result.impactPct).toFixed(1)+' percent'}><i style={{width:(100+result.impactPct)+'%'}}/><i style={{width:Math.abs(result.impactPct)+'%'}}/></div>
   <h4>Where the loss comes from</h4>
   {result.parts.filter(p=>p.impactBase<0).sort((a,b)=>a.impactBase-b.impactBase).map(p=><div className="mb-loss-row" key={p.key}><span>{p.label}</span><b>{money(Math.abs(p.impactBase))}</b><div className="mb-loss-track"><i style={{width:(result.impactBase===0?0:100*p.impactBase/result.impactBase)+'%'}}/></div></div>)}
   <small className="mb-small">Cash assumed unchanged. This is a simplified example, not a prediction or worst case; exchange rates, liquidity and other risks may change results.</small>
  </>}
 </section>;
}
export function MarketInsightsBody({model,publicSnapshot,onRefresh,refreshing,onCap,onReview,onPlan}:{model:MarketInsightsModel;publicSnapshot:PublicMarketSnapshot;onRefresh:()=>void;refreshing:boolean;onCap?:(cap:number|null)=>void;onReview?:()=>void;onPlan?:()=>void}){
 const money=(n:number)=>formatMoney(n,model.base);
 const [selected,setSelected]=useState<string|null>(null);
 const cards=model.cards, current=cards.find(c=>c.profile.key===selected)??cards[0];
 const known=model.totalBase!==null&&cards.every(c=>c.weightPct!==null);
 const top=cards.find(c=>c.profile.kind!=='cash'&&c.profile.kind!=='unknown'&&c.weightPct!==null);
 const needsReview=model.reviewBase>0||model.pendingBase>0||model.warnings.some(w=>w.kind==='reconcile');
 const cap=model.warnings.find(w=>w.kind==='cap');
 const dataWarning=model.warnings.some(w=>w.kind==='data');
 const largestGap=[...model.targets].sort((a,b)=>Math.abs(b.actualPct-b.targetPct)-Math.abs(a.actualPct-a.targetPct))[0];
 const gap=largestGap?largestGap.actualPct-largestGap.targetPct:0;
 const hasGap=Math.abs(gap)>=0.1;
 const headline=needsReview?'Check your pending contributions':cap?'Review your allocation limit':!known||dataWarning?'Check your portfolio data':hasGap?'Review your allocation':largestGap?'Your mix is close to target':top?'Watch your largest exposure':'Start with your investments';
 const summary=needsReview?'Some money is logged but not fully reflected in broker holdings. Update balances before relying on portfolio weights.':cap?cap.text:!known?'Your exact allocation is not available yet. Market references can still help you understand price changes.':dataWarning?'Some recorded values are estimated or incomplete. Check the source and your broker balances.':hasGap?label(largestGap.key)+' is '+Math.abs(gap).toFixed(1)+' percentage points '+(gap>0?'above':'below')+' your target. Compare your next planned contribution with your chosen mix before making changes.':top?assetLabel(top)+' represents '+basis(top.weightPct)+' of your recorded investable portfolio. '+briefCondition(top)+'.':'Add investments to see relevant market research.';
 return <div className="market-insights mb-root">
  <header className="mb-header"><div><h2>Market Insights</h2><p>Understand the market in terms of your investments.</p></div><button className="mb-refresh" type="button" onClick={onRefresh} disabled={refreshing} aria-label="Refresh market evidence">{refreshing?'Updating…':'↻ Refresh'}</button></header>
  <div className="mb-freshness"><span>{refreshing?'Checking sources…':publicSnapshot.checkedAt?'Last data check: '+date(publicSnapshot.checkedAt):'Market data not loaded'}</span><span>Owner pilot</span></div>
  <section className="mb-hero" aria-labelledby="mb-briefing-title">
   <div className="mb-kicker"><span className={'mb-status-dot '+(needsReview||cap||dataWarning||!known?'mb-attention':'')}/>What matters today</div>
   <h3 id="mb-briefing-title">{headline}</h3><p>{summary}</p>
   {needsReview&&onReview&&<button type="button" className="btn mb-review" onClick={onReview}>Update balances</button>}
   {!needsReview&&known&&model.targets.length>0&&onPlan&&<button type="button" className="btn mb-review" onClick={onPlan}>Review allocation plan</button>}
   <div className="mb-hero-stats"><div><span>Investable value{model.estimated?' (estimated)':''}</span><strong>{model.totalBase===null?'Awaiting valuation':money(model.totalBase)}</strong></div><div><span>Logged this month</span><strong>{money(model.monthLoggedBase)}</strong><small>Money logged, not confirmed invested</small></div></div>
   {(model.reviewBase>0||model.pendingBase>0)&&<div className="mb-notice">{model.reviewBase>0&&<span>Needs reconciliation: {money(model.reviewBase)}</span>}{model.pendingBase>0&&<span>Estimated unallocated cash: {money(model.pendingBase)}</span>}</div>}
   {model.warnings.length>0&&<details className="mb-disclosure"><summary>Other things to check ({model.warnings.length})</summary><ul>{model.warnings.map((w,i)=><li key={i}>{w.text}</li>)}</ul></details>}
  </section>
  <section className="mb-section" aria-labelledby="mb-portfolio-title">
   <div className="mb-section-title"><div><h3 id="mb-portfolio-title">Your investment mix</h3><p>What you own, not the whole market. Excludes emergency reserves.</p></div></div>
   {known?<div className="mb-allocation-map" role="group" aria-label="Investment allocation chart">{cards.filter(c=>(c.weightPct??0)>0).map(c=><button key={c.profile.key} aria-label={'Select '+assetLabel(c)+' '+basis(c.weightPct)} aria-pressed={current?.profile.key===c.profile.key} type="button" onClick={()=>setSelected(c.profile.key)} style={{flexGrow:c.weightPct??0,background:color(c)}} title={assetLabel(c)+' '+basis(c.weightPct)}>{(c.weightPct??0)>=15?Math.round(c.weightPct??0)+'%':''}</button>)}</div>:<p className="mb-notice">Allocation percentages are unavailable until valuation is complete.</p>}
   <div className="mb-assets">{cards.map(c=><button type="button" key={c.profile.key} aria-label={'Explore '+assetLabel(c)} aria-pressed={current?.profile.key===c.profile.key} onClick={()=>setSelected(c.profile.key)} className="mb-asset" style={{'--asset-color':color(c)} as CSSProperties}><span className="mb-asset-mark"/><span className="mb-asset-name"><b>{assetLabel(c)}</b><small>{c.symbols.join(', ')||'Recorded cash'}</small></span><span className="mb-asset-value"><b>{basis(c.weightPct)}</b><small>{c.valueBase===null?'Value unavailable':money(c.valueBase)}</small></span><span aria-hidden="true" className="mb-chevron">›</span></button>)}</div>
   {!cards.length&&<div className="mb-empty">Add or verify your holdings to unlock personalized market research.</div>}
   {model.targets.length>0&&<details className="mb-disclosure mb-targets" open><summary>Actual vs your target</summary><div className="mb-scale-key"><span><i/>Actual</span><span><i/>Target</span></div>{model.targets.map(t=><div key={t.key} className="mb-target"><div><b>{label(t.key)}</b><span>{basis(t.actualPct)} / {basis(t.targetPct)} <small>({t.actualPct===t.targetPct?'on target':Math.abs(t.actualPct-t.targetPct).toFixed(1)+' points '+(t.actualPct>t.targetPct?'above':'below')})</small></span></div><div className="mb-target-track" role="img" aria-label={label(t.key)+' actual '+basis(t.actualPct)+', target '+basis(t.targetPct)}><i style={{width:Math.max(0,Math.min(100,t.actualPct))+'%'}}/><em style={{left:Math.max(0,Math.min(100,t.targetPct))+'%'}}/></div></div>)}</details>}
  </section>
  {current&&<section className="mb-section" aria-labelledby="mb-research-title"><div className="mb-section-title"><div><h3 id="mb-research-title">Explore {assetLabel(current)}</h3><p>{current.accounts.join(', ')||'Recorded investment'}</p></div><span className="mb-tag">{current.weightPct===null?'Weight unknown':basis(current.weightPct)+' of holdings'}</span></div><AssetDetail key={current.profile.key} asset={current} snapshot={publicSnapshot} onCap={onCap}/></section>}
  <CrashSimulator model={model}/>
  <details className="mb-disclosure mb-data"><summary>Data availability & definitions</summary><p>Portfolio balances come from your recorded holdings, statements and estimates. Reference market prices may be delayed or unavailable. Stocks use their listed close and crypto uses sampled reference prices. Prices and portfolio returns are not interchangeable.</p>{publicSnapshot.unavailable.length>0&&<p>Currently unavailable: {publicSnapshot.unavailable.join(', ')}.</p>}<p>Analytics are informational. No orders are placed.</p></details>
 </div>;
}
export function MarketInsightsPanel({onReview,onPlan}:{onReview?:()=>void;onPlan?:()=>void}={}){
 const store=useVaultStore(),live=useLiveData();
 const [pub,setPub]=useState(getMarketInsightsEvidence),[loading,setLoading]=useState(false);
 const vault=store.vault;
 const enabled=!!vault&&store.isAdminUser;
 useEffect(()=>{
  if(!enabled)return;
  let alive=true;
  const tick=()=>{
   const current=getMarketInsightsEvidence();
   if(!shouldRefreshPublicEvidence(enabled,document.visibilityState==='visible',current.checkedAt,Date.now())){if(alive)setPub(current);return;}
   setLoading(true);void refreshMarketInsightsEvidence().then(x=>{if(alive)setPub(x);}).finally(()=>{if(alive)setLoading(false);});
  };
  tick();const timer=setInterval(tick,15*60000);
  document.addEventListener('visibilitychange',tick);
  return ()=>{alive=false;clearInterval(timer);document.removeEventListener('visibilitychange',tick);};
 },[enabled]);
 if(!vault||!store.isAdminUser)return null;
 const model=buildMarketInsights({prefs:vault.prefs,accounts:vault.accounts,holdings:vault.holdings,contributions:vault.contributions,emergency:vault.emergency,portfolio:live.portfolio,valuation:live.valuation,quotes:live.quotes},Date.now(),pub.series,pub);
 return <MarketInsightsBody model={model} onReview={onReview} onPlan={onPlan} publicSnapshot={pub} refreshing={loading} onRefresh={()=>{setLoading(true);void refreshMarketInsightsEvidence().then(setPub).finally(()=>setLoading(false));}} onCap={value=>{const next={...vault.prefs.marketRiskCaps};if(value===null)delete next.bitcoin;else next.bitcoin=value;store.setPrefs({marketRiskCaps:next});}}/>;
}
