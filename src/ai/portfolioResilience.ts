import {eligibleDeploymentHoldings} from '../insights/capitalDeployment';
import {effectiveAssetClass} from '../insights/rebalance';
import {computeEmergency} from '../insights/emergency';
import {formatMoney} from '../domain/enums';
import type {CoachContext} from './coach';

// These are explicitly hypothetical simultaneous shocks, not market data.
// An ETF is a wrapper, not an exposure; never assume every ETF tracks shares.
const groups={
 equity:{en:'Equities',id:'Saham',drop:.30},crypto:{en:'Crypto',id:'Kripto',drop:.60},
 gold:{en:'Gold',id:'Emas',drop:.10},cash:{en:'Cash / money market',id:'Kas / pasar uang',drop:0},
 other:{en:'Unmodelled exposure',id:'Aset yang tidak dimodelkan',drop:0}
} as const;
type Group=keyof typeof groups;
const equityFunds=new Set(['CSPX','CSP1','VUAA','VUSA','VOO','SPY','IVV','VTI','VT','VWRA','IWDA','SWDA']);
function exposure(symbol:string,cls:string):Group{
 const k=effectiveAssetClass(symbol,cls);
 if(k==='crypto'||k==='gold')return k;
 if(k==='cash'||k==='mmf')return 'cash';
 if(['equity','equity-us','equity-local','international'].includes(k)||k==='etf'&&equityFunds.has(symbol.trim().toUpperCase().split(/[. :]/)[0]))return 'equity';
 return 'other';
}
export function portfolioResilience(ctx:CoachContext,id:boolean,now:number):string{
 const v=eligibleDeploymentHoldings(ctx);
 if(!v)return id?'Valuasi investasi tercatat belum lengkap. Aku tidak bisa mengukur risikonya tanpa menebak.':'Your recorded investment valuation is incomplete. I can’t assess the current mix reliably.';
 const base=ctx.prefs.baseCurrency,fmt=(v:number)=>formatMoney(v,base,{locale:id?'id-ID':'en-US'}),weights=new Map<Group,number>();
 for(const h of v.inputs){const k=exposure(h.symbol,h.assetClass);weights.set(k,(weights.get(k)??0)+h.valueBase);}
 const total=[...weights.values()].reduce((a,b)=>a+b,0);
 if(!(total>0)||!Number.isFinite(total))return id?'Valuasi portofolio belum tersedia.':'Portfolio valuation is unavailable.';
 const rows=[...weights].filter(([,v])=>v>0).sort((a,b)=>b[1]-a[1]),pct=(v:number)=>(v/total*100).toFixed(1)+'%';
 const loss=rows.reduce((n,[k,val])=>n+groups[k].drop*val,0);
 const leader=rows.reduce((best,row)=>groups[row[0]].drop*row[1]>groups[best[0]].drop*best[1]?row:best,rows[0]);
 const lead=groups[leader[0]][id?'id':'en'];
 const head=loss>0?(id?`Dalam skenario penurunan pasar ini, portofolio investasimu turun **${pct(loss)} (${fmt(loss)})**. Penyumbang kerugian terbesar: ${lead.toLowerCase()}.`:`In this illustrative downturn, your investment portfolio falls **${pct(loss)} (${fmt(loss)})**. ${lead} contributes the largest loss.`):(id?'Skenario ini tidak memberi penurunan pada aset yang tercatat. Itu bukan berarti portofoliomu bebas risiko.':'This illustrative scenario does not stress the exposures recorded here. That does not mean they are risk-free.');
 const lines=[head,'',id?'| Aset | Bobot sekarang | Asumsi skenario |':'| Exposure | Current weight | Assumed shock |','| --- | ---: | ---: |',...rows.map(([k,val])=>`| ${groups[k][id?'id':'en']} | ${pct(val)} | ${groups[k].drop?'−'+(100*groups[k].drop).toFixed(0)+'%':k==='other'?(id?'Tidak dimodelkan':'Not modelled'):(id?'Tetap':'Unchanged')} |`),'',id?`Nilai investasi tercatat: **${fmt(total)} → ${fmt(total-loss)}**. Dana darurat dihitung terpisah.`:`Recorded investments: **${fmt(total)} → ${fmt(total-loss)}**. Emergency reserves are separate.`];
 if(v.stale||v.statement)lines.push(id?'Menggunakan valuasi terakhir yang tersedia, bukan harga live.':'This uses the latest available statement or estimated valuations, not live prices.');
 if(ctx.emergency?.items.length){
  const e=computeEmergency({emergency:ctx.emergency,expenses:ctx.expenses,portfolio:ctx.portfolio,accounts:ctx.accounts,fx:ctx.fx??null,base,now});
  const valid=e.lines.length===ctx.emergency.items.length&&e.lines.every(x=>Number.isFinite(x.valueBase)&&x.valueBase>=0&&(x.kind==='account'?x.live:x.valueLocal===0||x.valueBase>0));
  if(valid){lines.push(id?`Cadangan tercatat: **${fmt(e.reserve)}**, dengan **${fmt(e.liquidValue)}** ditandai likuid.`:`Recorded reserve: **${fmt(e.reserve)}**, of which **${fmt(e.liquidValue)}** is marked liquid.`);
   if(e.monthlySpend>0&&Number.isFinite(e.monthlySpend))lines.push(id?`Bagian likuid setara sekitar ${(e.liquidValue/e.monthlySpend).toFixed(1)} bulan pengeluaran tercatat.`:`The liquid portion covers about ${(e.liquidValue/e.monthlySpend).toFixed(1)} months at your recorded spending rate.`);}
  else lines.push(id?'Nilai cadangan belum lengkap; lama perlindungannya belum bisa dipastikan.':'Reserve values are incomplete, so I can’t confirm your cash runway.');
 }else lines.push(id?'Dana darurat belum tercatat di sini, jadi lama perlindungan kas belum diketahui.':'No emergency reserve is recorded here, so your cash runway is unknown.');
 lines.push('',id?'Bisa bertahan bukan berarti nilainya tidak turun. Yang menentukan adalah apakah kas yang bisa diakses cukup untuk tagihan dan cicilan tanpa menjual investasi saat harganya jatuh. Ini simulasi, bukan prediksi; kurs, leverage, dan perubahan harga lain bisa memperbesar kerugian.':'Surviving means covering near-term bills and debt payments without selling during the drop, not avoiding losses. This is a scenario, not a forecast or a worst case. FX, leverage and unmodelled risks could increase the loss.');
 return lines.join('\n');
}
