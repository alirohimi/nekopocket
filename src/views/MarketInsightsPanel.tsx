import {useEffect,useState} from 'react';
import {useVaultStore} from '../store/store';
import {useLiveData} from '../hooks/useLiveData';
import {buildMarketInsights,marketCondition,type MarketInsightsModel} from '../insights/marketInsights';
import {getMarketInsightsEvidence,refreshMarketInsightsEvidence,shouldRefreshPublicEvidence,publicFacts,type PublicMarketSnapshot} from '../insights/marketEvidence';
import {formatMoney} from '../domain/enums';
const fmtPct=(n:number|null)=>n===null?'Unavailable':(n>0?'+':'')+n.toFixed(1)+'%';
const date=(n:number)=>new Date(n).toISOString().slice(0,16).replace('T',' ')+' UTC';
const basis=(s:number|null)=>s===null?'—':s.toFixed(1)+'%';
export function MarketInsightsBody({model,publicSnapshot,onRefresh,refreshing,onCap}:{model:MarketInsightsModel;publicSnapshot:PublicMarketSnapshot;onRefresh:()=>void;refreshing:boolean;onCap?:(cap:number|null)=>void}){
 const money=(n:number)=>formatMoney(n,model.base);
 const [capText,setCapText]=useState('');
 const btc=model.cards.some(c=>c.profile.key==='bitcoin');
 const now=Date.now();
 return <div className="market-insights" style={{display:'grid',gap:14,minWidth:0}}>
  <section className="card" style={{padding:16,overflow:'hidden'}}><div className="small muted">MARKET INSIGHTS · OWNER PILOT</div>
   <h2 style={{margin:'8px 0'}}>Your market &amp; portfolio</h2>
   <p className="small muted">Market conditions, allocation and illustrative risk — not a prediction or a trade instruction.</p>
   <button type="button" className="btn sm" onClick={onRefresh} disabled={refreshing}>{refreshing?'Refreshing public evidence…':'Refresh market evidence'}</button>
   <p className="small muted">{publicSnapshot.checkedAt?'Public evidence checked '+date(publicSnapshot.checkedAt):'Refresh to load public reference data. Portfolio uses its recorded valuation.'}</p>
   {publicSnapshot.unavailable.length>0&&<p className="small muted">Unavailable: {publicSnapshot.unavailable.join(', ')}. Unverified signals are not shown as current.</p>}
   {model.cards.find(c=>c.profile.kind!=='cash'&&c.weightPct!==null)&&<p><strong>Largest exposure: </strong>{model.cards.find(c=>c.profile.kind!=='cash'&&c.weightPct!==null)?.profile.label}. {marketCondition(model.cards.find(c=>c.profile.kind!=='cash'&&c.weightPct!==null)!)}</p>}
   <h3 style={{margin:'16px 0 6px'}}>My plan</h3>
   <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(140px,1fr))',gap:10}}>
    <div><div className="small muted">Investable value{model.estimated?' (estimated)':''}</div><strong>{model.totalBase===null?'Awaiting valuation':money(model.totalBase)}</strong></div>
    <div><div className="small muted">Contribution logged this month</div><strong>{money(model.monthLoggedBase)}</strong></div>
   </div>
   {model.pendingBase>0&&<p className="small muted">Estimated unallocated cash: {money(model.pendingBase)}</p>}
   {model.reviewBase>0&&<p className="small muted">Needs reconciliation: {money(model.reviewBase)}</p>}
   <h3 style={{margin:'16px 0 6px'}}>What to check</h3>
   {model.warnings.length?<ul style={{paddingLeft:18,margin:0}}>{model.warnings.map((w,i)=><li key={i} style={{marginBottom:6}}>{w.text}</li>)}</ul>:<p className="small muted">No recorded plan issue flagged. Review your chosen targets and data before making decisions.</p>}
   {btc&&onCap&&<form onSubmit={e=>{e.preventDefault();if(capText.trim()==='')return;const n=Number(capText);if(Number.isFinite(n)&&n>=0&&n<=100)onCap(n);}} style={{marginTop:12,display:'flex',flexWrap:'wrap',gap:8,alignItems:'end'}}>
    <label className="field" style={{flex:'1 1 160px',margin:0}}><span>Optional BTC exposure cap (%)</span><input type="number" min="0" max="100" step="0.1" inputMode="decimal" value={capText} onChange={e=>setCapText(e.target.value)} placeholder="Your own limit"/></label>
    <button type="submit" className="btn sm" disabled={!capText.trim()}>Save cap</button><button type="button" className="btn ghost sm" onClick={()=>{onCap(null);setCapText('');}}>Clear</button>
   </form>}
  </section>
  {model.targets.length>0&&<section className="card" style={{padding:16}}><h3>Allocation vs your target</h3>{model.targets.map(t=><div key={t.key} style={{margin:'12px 0'}}><div style={{display:'flex',justifyContent:'space-between',gap:8}}><strong>{t.key}</strong><span>{basis(t.actualPct)} / {basis(t.targetPct)}</span></div><div role="meter" aria-label={t.key+' actual allocation'} aria-valuenow={t.actualPct} aria-valuemin={0} aria-valuemax={100} style={{height:7,background:'var(--border)',borderRadius:8,marginTop:5}}><div style={{width:Math.min(100,t.actualPct)+'%',height:7,background:'#8174ff',borderRadius:8}}/></div></div>)}</section>}
  <section className="card" style={{padding:16}}><h3>Stress test</h3><p className="small muted">Illustrative simultaneous declines: equities −30%, BTC −60%, gold −10%, cash unchanged. Unknown exposures are not assumed safe.</p>
   <strong style={{fontSize:22}}>{model.scenarioPct===null?'Full scenario unavailable':fmtPct(model.scenarioPct)}</strong>
   {model.scenarioPct!==null&&model.totalBase!==null&&<p>{money(model.totalBase*model.scenarioPct/100)} estimated impact</p>}
   <p className="small muted">Not a forecast; FX, leverage, liquidity and other shocks may change outcomes.</p>
  </section>
  <h3 style={{margin:'6px 0 0'}}>My assets</h3>
  {!model.cards.length&&<p className="empty">Add investment holdings to see relevant market evidence.</p>}
  {model.cards.map(c=>{
   const f=c.facts??publicFacts(c.profile.key,publicSnapshot,now), s=publicSnapshot.series[c.profile.key],i=c.indicators;
   return <article key={c.profile.key} className="card" style={{padding:16,minWidth:0}}>
    <div style={{display:'flex',justifyContent:'space-between',gap:8,flexWrap:'wrap'}}><strong>{c.profile.label}</strong><strong>{basis(c.weightPct)}</strong></div>
    <p className="small muted">{c.symbols.join(' · ')} · {c.accounts.join(', ')}</p>
    <p><strong>{marketCondition(c)}</strong>{c.capPct!==undefined&&<span className="small muted"> · Your cap: {c.capPct}%</span>}</p>
    {c.valueBase!==null&&<p>{money(c.valueBase)}</p>}
    {c.profile.kind==='unknown'?<p className="small muted">Instrument coverage not verified. No benchmark or stress assumption assigned.</p>:c.profile.kind==='cash'?<p className="small muted">Cash is not a price-trend signal. Review liquidity, recorded yield and currency risk.</p>:<>
     <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(105px,1fr))',gap:10}}>
      <div><small>52-week drawdown</small><div>{fmtPct(i.drawdownPct)}</div></div><div><small>200-session trend</small><div>{fmtPct(i.trend200Pct)}</div></div><div><small>30-session volatility</small><div>{fmtPct(i.vol30Pct)}</div></div>
     </div>
     {i.asOf&&<p className="small muted">{i.observations} observations · {date(i.asOf)} · {i.state}</p>}
     {i.state==='fresh'&&s&&s.points.length>1&&(()=>{const p=s.points.slice(-365).map(x=>x.close),min=Math.min(...p),max=Math.max(...p),span=max-min||1;return <svg width="100%" height="80" viewBox="0 0 300 80" role="img" aria-label={c.profile.label+' historical reference price trend'} preserveAspectRatio="none"><polyline points={p.map((v,j)=>[j/(p.length-1)*300,75-(v-min)/span*70].join(',')).join(' ')} fill="none" stroke="#8174ff" strokeWidth="2"/></svg>})()}
     {i.source&&i.url&&<p className="small muted"><a href={i.url} target="_blank" rel="noreferrer">{i.source}</a></p>}
     <details><summary>Sources and observations</summary>
       {!f.length&&<p className="small muted">No verified long-history or macro evidence available for this profile.</p>}
       {f.map(x=><div key={x.label} style={{margin:'9px 0'}}><div style={{display:'flex',justifyContent:'space-between',gap:8}}><span>{x.label}</span><strong>{x.value}</strong></div><small><a href={x.url} target="_blank" rel="noreferrer">Source</a> · {date(x.asOf)}{x.stale?' · stale / reference only':''}</small></div>)}
       {c.quotes.map(q=><div key={q.symbol} className="small muted">{q.symbol}: {q.currency} {q.price.toLocaleString('en-US')} · {q.source} · {date(q.asOf)} (recorded quote)</div>)}
       <p className="small muted">Trend and drawdown are descriptive. Long-history metrics remain unavailable if coverage or data rights are insufficient. Analytics are educational; no trade is placed.</p>
     </details>
    </>}
   </article>;
  })}
 </div>;
}
export function MarketInsightsPanel(){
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
 return <MarketInsightsBody model={model} publicSnapshot={pub} refreshing={loading} onRefresh={()=>{setLoading(true);void refreshMarketInsightsEvidence().then(setPub).finally(()=>setLoading(false));}} onCap={value=>{const next={...vault.prefs.marketRiskCaps};if(value===null)delete next.bitcoin;else next.bitcoin=value;store.setPrefs({marketRiskCaps:next});}}/>;
}
