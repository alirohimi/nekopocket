import {useState,useId,type PointerEvent} from 'react';
import {chartWindow,type ChartRange,type ObservedPriceChart} from '../insights/marketBriefing';
const ranges:ChartRange[]=['7D','1M','1Y','All'];
const shortDate=(v:number)=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(v);
const price=(v:number,cur:string)=>cur+' '+v.toLocaleString('en-US',{maximumFractionDigits:Math.abs(v)<1?6:2,minimumFractionDigits:2});
export function MarketPriceChart({chart,label}:{chart:ObservedPriceChart;label:string}){
 const [range,setRange]=useState<ChartRange>(()=>chartWindow(chart,'1M')?'1M':chartWindow(chart,'7D')?'7D':'All');
 const effective=chartWindow(chart,range)?range:'All';const points=chartWindow(chart,effective)??chart.points;
 const [selected,setSelected]=useState<number|null>(null);
 const i=Math.max(0,Math.min(points.length-1,selected??points.length-1)),active=points[i];
 const min=Math.min(...points.map(p=>p.close)),max=Math.max(...points.map(p=>p.close)),spread=max-min||Math.max(min*.005,1e-9);
 const lo=min-spread*.08,hi=max+spread*.08;
 const x=(t:number)=>12+(t-points[0].at)/(points[points.length-1].at-points[0].at)*296;
 const y=(p:number)=>10+(hi-p)/(hi-lo)*128;
 const line=points.map((p,j)=>(j?'L':'M')+x(p.at).toFixed(2)+' '+y(p.close).toFixed(2)).join(' ');
 const id=useId().replace(/:/g,'');
 function selectAt(e:PointerEvent<SVGSVGElement>){
  const rect=e.currentTarget.getBoundingClientRect();if(!rect.width)return;
  const seek=points[0].at+Math.max(0,Math.min(1,((e.clientX-rect.left)/rect.width*320-12)/296))*(points[points.length-1].at-points[0].at);
  const nearest=points.reduce((best,p,j)=>Math.abs(p.at-seek)<Math.abs(points[best].at-seek)?j:best,0);
  setSelected(nearest);
 }
 return <div className="mb-chart">
  <div className="mb-chart-head"><div><span className="mb-small">{selected===null?'Last observed price':'Selected observation'}</span><strong className="mb-price">{price(active.close,chart.currency)}</strong><small>{shortDate(active.at)} · UTC</small></div><div className="mb-segments" aria-label="Historical price period">{ranges.map(r=><button key={r} type="button" aria-pressed={effective===r} disabled={!chartWindow(chart,r)} title={!chartWindow(chart,r)?'Not enough verified history':undefined} onClick={()=>{setRange(r);setSelected(null);}}>{r}</button>)}</div></div>
  {chart.stale&&<p className="mb-notice">Older reference data. Not a current market signal.</p>}
  <div className="mb-plot">
   <div className="mb-axis"><span>{price(max,chart.currency)}</span><span>{price(min,chart.currency)}</span></div>
   <svg role="img" aria-label={label+' observed reference price, '+shortDate(points[0].at)+' to '+shortDate(points[points.length-1].at)} viewBox="0 0 320 150" preserveAspectRatio="none" onPointerDown={selectAt} onPointerMove={e=>{if(e.pointerType==='mouse'||e.buttons===1)selectAt(e);}}>
    <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="currentColor" stopOpacity=".24"/><stop offset="100%" stopColor="currentColor" stopOpacity=".015"/></linearGradient></defs>
    {[26,74,122].map(v=><line key={v} x1="12" x2="308" y1={v} y2={v} className="mb-grid-line"/>)}
    <path d={line+' L308 138 L12 138 Z'} fill={'url(#'+id+')'}/><path d={line} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round"/>
    <line x1={x(active.at)} x2={x(active.at)} y1="8" y2="138" className="mb-crosshair"/><circle cx={x(active.at)} cy={y(active.close)} r="3.7" fill="currentColor" stroke="var(--card-2)" strokeWidth="1.5"/>
   </svg>
  </div>
  <div className="mb-date-range"><span>{shortDate(points[0].at)}</span><span>{shortDate(points[points.length-1].at)}</span></div>
  <label className="mb-scrub"><span>Explore chart</span><input aria-label="Explore price history" type="range" min={0} max={points.length-1} value={i} aria-valuetext={shortDate(active.at)+': '+price(active.close,chart.currency)} onChange={e=>setSelected(Number(e.target.value))}/></label>
  <p className="mb-small"><a href={chart.url} target="_blank" rel="noreferrer">{chart.source}</a> · {points.length} observations · Reference prices, not your investment return.</p>
 </div>;
}
