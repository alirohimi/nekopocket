import {eligibleDeploymentHoldings} from '../insights/capitalDeployment';
import {FAMED_STRATEGIES} from '../domain/types';
import {effectiveAssetClass} from '../insights/rebalance';
import {computeEmergency} from '../insights/emergency';
import {formatMoney} from '../domain/enums';
import type {PortfolioReviewFrame} from './portfolioReviewContext';
import {attachCoachReadingIds} from './coachKnowledge';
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
function assess(ctx:CoachContext,now:number){
 const v=eligibleDeploymentHoldings(ctx);
 if(!v)return null;
 const base=ctx.prefs.baseCurrency,weights=new Map<Group,number>();
 for(const h of v.inputs){const k=exposure(h.symbol,h.assetClass);weights.set(k,(weights.get(k)??0)+h.valueBase);}
 const total=[...weights.values()].reduce((a,b)=>a+b,0);
 if(!(total>0)||!Number.isFinite(total))return null;
 const rows=[...weights].filter(([,v])=>v>0).sort((a,b)=>b[1]-a[1]);
 const loss=rows.reduce((n,[k,val])=>n+groups[k].drop*val,0);
 let reserve:ReturnType<typeof computeEmergency>|null=null;
 const hasReserve=!!ctx.emergency?.items.length;
 if(hasReserve&&ctx.emergency){
  const e=computeEmergency({emergency:ctx.emergency,expenses:ctx.expenses,portfolio:ctx.portfolio,accounts:ctx.accounts,fx:ctx.fx??null,base,now});
  if(e.lines.length===ctx.emergency.items.length&&e.lines.every(x=>Number.isFinite(x.valueBase)&&x.valueBase>=0&&(x.kind==='account'?x.live:x.valueLocal===0||x.valueBase>0)))reserve=e;
 }
 return {v,weights,total,rows,loss,hasReserve,reserve};
}
/** A general review describes the current recorded investment mix, not a
 * hypothetical crash, new budget, or market-timing signal. Use the same
 * reconciled valuation and reserve boundary as every private risk review. */
export function portfolioOverview(ctx:CoachContext,id:boolean,now:number):string{
 const a=assess(ctx,now);
 if(!a)return id?'Valuasi investasi di NekoPocket belum lengkap. Perbarui saldo dan rekonsiliasi kontribusi di Portfolio agar aku bisa menilai keseluruhan portofolio.':'Your recorded investment valuation is incomplete. Update balances and reconcile contributions in Portfolio before I can review it reliably.';
 const {v,total,rows,reserve}=a;
 const money=(n:number)=>formatMoney(n,ctx.prefs.baseCurrency,{locale:id?'id-ID':'en-US'}),pct=(n:number)=>(n/total*100).toFixed(1)+'%';
 const pending=v.inputs.filter(h=>h.isPendingContribution).reduce((n,h)=>n+h.valueBase,0);
 const accounts=new Map<string,{name:string;value:number}>();
 for(const h of v.inputs){
  const line=accounts.get(h.accountId)??{name:h.accountName.replace(/[\r\n|*#<>]/g,' ').slice(0,80),value:0};
  line.value+=h.valueBase;accounts.set(h.accountId,line);
 }
 const lines=[id?`**Investasi tercatat: ${money(total)}** (di luar dana darurat).`:`**Recorded investments: ${money(total)}** (excluding emergency reserves).`,'',
  id?'### Di mana uangmu berada':'### Where your money is',
  id?'| Platform | Nilai | Bobot |':'| Platform | Value | Weight |','| --- | ---: | ---: |',
  ...[...accounts.values()].sort((x,y)=>y.value-x.value).map(row=>`| ${row.name} | ${money(row.value)} | ${pct(row.value)} |`),'',
  id?'### Komposisi investasi':'### Investment mix',
  id?'| Aset | Nilai | Bobot |':'| Exposure | Value | Weight |','| --- | ---: | ---: |',
  ...rows.filter(([k])=>k!=='cash'||(a.weights.get('cash')??0)-pending>.005).map(([k,n])=>{const value=k==='cash'?n-pending:n;return `| ${groups[k][id?'id':'en']} | ${money(value)} | ${pct(value)} |`;}),
  ...(pending>0?[`| ${id?'Kontribusi pending (estimasi kas)':'Pending contributions (estimated cash)'} | ${money(pending)} | ${pct(pending)} |`]:[])];
 if(reserve)lines.push('',id?`**Dana darurat terpisah:** ${money(reserve.reserve)}; ${money(reserve.liquidValue)} ditandai likuid.`:`**Separate emergency reserve:** ${money(reserve.reserve)}; ${money(reserve.liquidValue)} marked liquid.`);
 else lines.push('',id?'Nilai dana darurat belum terverifikasi.':'Emergency reserve value is not verified.');
 const valued=ctx.valuation?.accounts.filter(row=>accounts.has(row.account.id))??[];
 if(!pending&&valued.length===accounts.size&&valued.every(row=>typeof row.pnlBase==='number'&&Number.isFinite(row.pnlBase)&&!row.provenance.provisional&&!row.contributionReconciliation?.reviewBase)){
  const pnl=valued.reduce((n,row)=>n+row.pnlBase!,0);
  if(Number.isFinite(pnl))lines.push(id?`**P/L investasi tercatat:** ${money(pnl)}.`:`**Recorded investment profit/loss:** ${money(pnl)}.`);
 }else lines.push(id?'P/L investasi belum bisa dipastikan dari valuasi ini.':'Investment profit/loss is not verified from these valuations.');
 lines.push('',id?'### Yang perlu diperhatikan':'### What to check next');
 if(pending>0)lines.push(id?`- Cocokkan kontribusi ${money(pending)} dengan saldo broker. Dana tersebut belum dianggap aset yang sudah dibeli.`:`- Reconcile ${money(pending)} with broker balances. This is not treated as a filled investment.`);
 if(a.weights.has('other'))lines.push(id?'- Identifikasi aset yang belum dikenali sebelum menilai diversifikasi.':'- Identify unmodelled exposure before drawing conclusions about diversification.');
 else{
  const largest=rows[0];
  const targets=reviewTargets(ctx,a);
  if(targets){
   const material=targets.filter(g=>Math.abs(g.gap)>=.5);
   lines.push(id?(material.length?`- Selisih dari target tersimpan: ${material.map(g=>groups[g.k].id+' '+(g.gap>=0?'+':'')+g.gap.toFixed(1)+' poin persentase').join(', ')}.`:'- Bobot mendekati target tersimpan.'):(material.length?`- Current versus saved targets: ${material.map(g=>groups[g.k].en+' '+(g.gap>=0?'+':'')+g.gap.toFixed(1)+' percentage points').join(', ')}.`:'- Weights are close to your saved targets.'));
  }else lines.push(id?'- Target alokasi belum terverifikasi.':'- Allocation targets are not verified.');
  if(largest[0]!=='cash')lines.push(id?`- Eksposur terbesar adalah ${groups[largest[0]].id.toLowerCase()} (${pct(largest[1])}); tinjau apakah kamu sanggup menahan penurunan aset ini.`:`- Your largest exposure is ${groups[largest[0]].en.toLowerCase()} (${pct(largest[1])}); consider how much of a decline you could tolerate.`);
 }
 lines.push('',id?'Berdasarkan nilai yang tercatat di aplikasi, bukan saldo broker baru. Tidak ada transaksi yang dilakukan.':'Based on recorded app valuations, not a new broker balance. No transactions are placed.');
 return lines.join('\n');
}

function reviewTargets(ctx:CoachContext,a:NonNullable<ReturnType<typeof assess>>){
 const strategy=ctx.prefs.coachStrategy;
 const targets:Record<string,number>=(!strategy||strategy==='custom'?ctx.prefs.targetAllocation: Object.prototype.hasOwnProperty.call(FAMED_STRATEGIES,strategy)?FAMED_STRATEGIES[strategy as keyof typeof FAMED_STRATEGIES].allocation:undefined)??{};
 const keys=Object.keys(targets),sum=Object.values(targets).reduce((x,y)=>x+y,0);
 const valid=keys.length>0&&keys.every(k=>['equity','crypto','gold','cash'].includes(k)&&Number.isFinite(targets[k])&&targets[k]>=0)&&Number.isFinite(sum)&&sum>0&&!(a.weights.get('other')??0);
 if(!valid)return null;
 return keys.map(k=>({k:k as Group,gap:(a.weights.get(k as Group)??0)/a.total*100-targets[k]/sum*100})).sort((a,b)=>Math.abs(b.gap)-Math.abs(a.gap));
}

export function portfolioResilience(ctx:CoachContext,id:boolean,now:number):string{
 const a=assess(ctx,now);
 if(!a)return id?'Valuasi investasi tercatat belum lengkap. Aku tidak bisa mengukur risikonya tanpa menebak.':'Your recorded investment valuation is incomplete. I can’t assess the current mix reliably.';
 const {v,total,rows,loss}=a;
 const fmt=(v:number)=>formatMoney(v,ctx.prefs.baseCurrency,{locale:id?'id-ID':'en-US'}),pct=(v:number)=>(v/total*100).toFixed(1)+'%';
 const leader=rows.reduce((best,row)=>groups[row[0]].drop*row[1]>groups[best[0]].drop*best[1]?row:best,rows[0]);
 const lead=groups[leader[0]][id?'id':'en'];
 const head=loss>0?(id?`Dalam skenario penurunan pasar ini, portofolio investasimu turun **${pct(loss)} (${fmt(loss)})**. Penyumbang kerugian terbesar: ${lead.toLowerCase()}.`:`In this illustrative downturn, your investment portfolio falls **${pct(loss)} (${fmt(loss)})**. ${lead} contributes the largest loss.`):(id?'Skenario ini tidak memberi penurunan pada aset yang tercatat. Itu bukan berarti portofoliomu bebas risiko.':'This illustrative scenario does not stress the exposures recorded here. That does not mean they are risk-free.');
 const lines=[head,'',id?'| Aset | Bobot sekarang | Asumsi skenario |':'| Exposure | Current weight | Assumed shock |','| --- | ---: | ---: |',...rows.map(([k,val])=>`| ${groups[k][id?'id':'en']} | ${pct(val)} | ${groups[k].drop?'−'+(100*groups[k].drop).toFixed(0)+'%':k==='other'?(id?'Tidak dimodelkan':'Not modelled'):(id?'Tetap':'Unchanged')} |`),'',id?`Nilai investasi tercatat: **${fmt(total)} → ${fmt(total-loss)}**. Dana darurat dihitung terpisah.`:`Recorded investments: **${fmt(total)} → ${fmt(total-loss)}**. Emergency reserves are separate.`];
 if(v.stale||v.statement)lines.push(id?'Menggunakan valuasi terakhir yang tersedia, bukan harga live.':'This uses the latest available statement or estimated valuations, not live prices.');
 if(v.inputs.some(h=>h.isPendingContribution))lines.push(id?'Contribution belum terrekonsiliasi dimodelkan sebagai estimasi kas; risiko bisa lebih besar jika sudah dibelikan aset.':'Unreconciled contributions are estimated as cash; losses could be greater if that money is already invested.');
 const e=a.reserve;
 if(e){lines.push(id?`Cadangan tercatat: **${fmt(e.reserve)}**, dengan **${fmt(e.liquidValue)}** ditandai likuid.`:`Recorded reserve: **${fmt(e.reserve)}**, of which **${fmt(e.liquidValue)}** is marked liquid.`);
  if(e.monthlySpend>0&&Number.isFinite(e.monthlySpend))lines.push(id?`Bagian likuid setara sekitar ${(e.liquidValue/e.monthlySpend).toFixed(1)} bulan pengeluaran tercatat.`:`The liquid portion covers about ${(e.liquidValue/e.monthlySpend).toFixed(1)} months at your recorded spending rate.`);}
 else if(a.hasReserve)lines.push(id?'Nilai cadangan belum lengkap; lama perlindungannya belum bisa dipastikan.':'Reserve values are incomplete, so I can’t confirm your cash runway.');
 else lines.push(id?'Dana darurat belum tercatat di sini, jadi lama perlindungan kas belum diketahui.':'No emergency reserve is recorded here, so your cash runway is unknown.');
 lines.push('',id?'Bisa bertahan bukan berarti nilainya tidak turun. Yang menentukan adalah apakah kas yang bisa diakses cukup untuk tagihan dan cicilan tanpa menjual investasi saat harganya jatuh. Ini simulasi, bukan prediksi; kurs, leverage, dan perubahan harga lain bisa memperbesar kerugian.':'Surviving means covering near-term bills and debt payments without selling during the drop, not avoiding losses. This is a scenario, not a forecast or a worst case. FX, leverage and unmodelled risks could increase the loss.');
 return lines.join('\n');
}

// Same valuation and emergency accounting as the scenario. Action priorities
// are derived from measured exposures and explicit planning inputs, not an
// inferred retirement date or instructions to place trades.
export function portfolioRecommendations(ctx:CoachContext,frame:PortfolioReviewFrame,now:number):string{
 const id=frame.language==='id',a=assess(ctx,now);
 if(!a)return id?'Valuasi investasi belum lengkap. Perbarui nilai kepemilikan sebelum aku merekomendasikan perubahan alokasi.':'Your recorded investment valuation is incomplete. Update the missing holdings before I recommend allocation changes.';
 const {v,weights,total,loss,reserve:e}=a;
 const m=(n:number)=>formatMoney(n,ctx.prefs.baseCurrency,{locale:id?'id-ID':'en-US'}),w=(k:Group)=>(weights.get(k)??0)/total*100,p=(n:number)=>n.toFixed(1)+'%';
 const goalNames={retirement:id?'dana pensiun':'retirement','long-term':id?'jangka panjang':'long-term investing',home:id?'pembelian rumah':'a home purchase',education:id?'pendidikan':'education'};
 const objective=frame.goal?goalNames[frame.goal]:null;
 const drivers=a.rows.filter(([k])=>groups[k].drop>0).sort((a,b)=>groups[b[0]].drop*b[1]-groups[a[0]].drop*a[1]);
 const largestLoss=drivers[0];
 const driver=largestLoss?(id?` Penyumbang terbesar: ${groups[largestLoss[0]].id} (${m(groups[largestLoss[0]].drop*largestLoss[1])}).`:` The largest contributor is ${groups[largestLoss[0]].en.toLowerCase()} (${m(groups[largestLoss[0]].drop*largestLoss[1])}).`):'';
 const horizon=frame.years&&frame.years>0?frame.years:null;
 const mix=(['equity','crypto','gold','cash','other'] as Group[]).filter(k=>w(k)>0).map(k=>groups[k][id?'id':'en'].toLowerCase()+' '+p(w(k))).join(', ');
 const runway=e&&e.monthlySpend>0&&Number.isFinite(e.monthlySpend)?(e.liquidValue/e.monthlySpend).toFixed(1):null;
 const debtRows=ctx.liabilities??[];
 const completeDebt=debtRows.length>0&&debtRows.every(d=>Number.isFinite(d.balance)&&d.balance>=0&&Number.isFinite(d.minPayment)&&d.minPayment>=0);
 const balance=completeDebt?debtRows.reduce((n,d)=>n+d.balance,0):null;
 const payment=completeDebt?debtRows.reduce((n,d)=>n+d.minPayment,0):null;
 const debt=balance!==null&&payment!==null&&Number.isFinite(balance)&&Number.isFinite(payment)
   ?(id?`Utang tercatat ${m(balance)} dengan cicilan minimum ${m(payment)} per bulan; cek jatuh tempo dan bunga sebelum menambah risiko.`:`Recorded debt: ${m(balance)} with minimum payments of ${m(payment)} per month; check due dates and interest costs before taking more risk.`)
   :(id?'Informasi utang belum terverifikasi; periksa kewajiban sebelum menetapkan dana yang bisa diinvestasikan.':'Debt information is not verified; check outstanding obligations before committing cash.');
 const horizonQuestion=id?'Berapa tahun sampai kamu mulai menggunakan dana ini?':'How many years until you start using this money?';
 // A clarification is a new piece of information, not an invitation to replay
 // the whole checklist. Answer the changed planning decision with fresh facts.
 if(frame.refinement){
  const intro=objective?(id?`Untuk **${objective}**${horizon?` dalam ${horizon} tahun`:''}:`:`For **${objective}**${horizon?` in ${horizon} years`:''}:`):(id?'**Jangka waktu investasi:**':'**Investment horizon:**');
  const profile=id?`Alokasi investasi tercatat: ${mix}. Skenario penurunan tadi sekitar ${p(loss/total*100)} (${m(loss)}).`:`Your recorded investment mix is ${mix}. The earlier hypothetical downturn would cost about ${p(loss/total*100)} (${m(loss)}).`;
  const cash=e?(id?`Cadangan ${m(e.reserve)} terpisah dari investasi; ${m(e.liquidValue)} ditandai likuid${runway?` (~${runway} bulan pengeluaran)`:''}. Pastikan akses pencairannya.`:`Your separate reserve is ${m(e.reserve)}; ${m(e.liquidValue)} is marked liquid${runway?` (~${runway} months of recorded spending)`:''}. Verify withdrawal access.`):(id?'Cakupan kas belum diketahui; pisahkan dana darurat dari dana tujuan.':'Cash runway is unknown; keep emergency funds separate from goal assets.');
  const recommendation=horizon
   ?horizon<=5?(id?'**Jangan bergantung pada aset volatil untuk penarikan dalam beberapa tahun.** Pertimbangkan cadangan yang lebih stabil untuk kebutuhan awal dan tinjau porsi yang bisa tetap berinvestasi.':'**Protect near-term withdrawals first.** Consider a more stable reserve for money needed within a few years, and decide what can remain invested.')
    :(id?'**Pertumbuhan jangka panjang masih masuk akal** jika penurunan sebesar itu bisa kamu tahan tanpa menjual. Tinjau target dan diversifikasi, lalu kurangi ketergantungan pada aset volatil mendekati waktu penarikan.':'**A growth-oriented mix can make sense** if you can tolerate that loss without forced sales. Review your targets and diversification, then reduce dependence on volatile holdings as withdrawals approach.')
   :(id?'**Jangan ubah komposisi hanya karena simulasi.** Jaga dana darurat terpisah, tinjau konsentrasi dan gunakan kontribusi untuk mendekati target yang masih sesuai.':'**Do not change the mix solely because of this scenario.** Keep emergency money separate, review concentration, and use new contributions toward targets that still fit your goal.');
  return attachCoachReadingIds([intro+' '+recommendation,'',profile,cash,debt,...(!horizon?['',horizonQuestion]:[]), '',id?'Simulasi, bukan prediksi atau jaminan.':'Illustrative scenario, not a forecast or guarantee.'].join('\n'),['sec-alloc','marks','cfpb-spend']);
 }

 const lines=[objective?(id?`Untuk **${objective}**${horizon?` dalam ${horizon} tahun`:''}, fokusnya adalah memastikan kamu tidak perlu menjual investasi saat turun dan alokasinya sesuai waktu penggunaan dana.`:`For **${objective}**${horizon?` in ${horizon} years`:''}, protect money you will need sooner and keep the rest aligned with the time until withdrawals.`):(id?'**Prioritas pertama: lindungi kebutuhan kas, kemudian kurangi risiko konsentrasi.**':'**First protect your cash needs, then address concentration risk.**'),
 '',id?`Dalam skenario yang kita bahas, kerugian ilustratifnya ${p(loss/total*100)} (${m(loss)}).${driver} Kamu tidak perlu mengubah investasi hanya karena simulasi ini.`:`The illustrative downturn costs ${p(loss/total*100)} (${m(loss)}).${driver} That alone is not a reason to sell.`,
 '',id?'### Yang bisa diperbaiki':'### What I would improve'];
 if(!e)lines.push(id?'1. **Dana darurat.** Nilai cadangan atau cakupan kas belum terverifikasi di sini. Catat dana yang benar-benar bisa ditarik, dan pastikan cukup untuk tagihan.':'1. **Cash runway.** Your accessible reserve or cash runway is not verified here. Record it and ensure it covers bills without forced sales.');
 else{
  const target=e.target>0&&Number.isFinite(e.target)?m(e.target):null;
  lines.push(id?`1. **Dana darurat.** Cadangan ${m(e.reserve)}; ${m(e.liquidValue)} ditandai likuid${runway?` (~${runway} bulan berdasarkan pengeluaran tercatat)`:''}${target?`; target tersimpan ${target}`:''}. Periksa waktu pencairan dan tagihan sebelum menambah risiko. Jangan hitung dana cadangan dua kali.`:`1. **Cash runway.** Reserve ${m(e.reserve)}; ${m(e.liquidValue)} marked liquid${runway?` (~${runway} months of recorded spending)`:''}${target?`; saved reserve target ${target}`:''}. Verify withdrawal times and near-term bills before taking more risk. Keep this reserve separate.`);
 }
 lines[lines.length-1]+=' '+debt;
 lines.push(id?`2. **Diversifikasi.** Alokasi saat ini: ${mix}. ${w('equity')>=50?'Porsi saham cukup dominan; cek risiko negara, sektor, dan mata uang di dalam dana indeks. ':''}${w('crypto')>0?'Kripto bisa jatuh lebih tajam; batasi sesuai toleransi kerugian. ':''}${w('other')>0?'Identifikasi aset yang belum dimodelkan sebelum mengubah bobot. ':''}Jangan anggap emas atau kas selalu bebas risiko.`:`2. **Diversification.** Current mix: ${mix}. ${w('equity')>=50?'Equities dominate; check the underlying country, sector and currency exposures. ':''}${w('crypto')>0?'Crypto may fall much harder; keep its size within the loss you can tolerate. ':''}${w('other')>0?'Identify unmodelled exposures before changing the mix. ':''}Gold and cash are not automatically risk-free.`);
 const gaps=reviewTargets(ctx,a);
 const valid=gaps!==null;
 const material=(gaps??[]).filter(g=>Math.abs(g.gap)>=.5);
 const targetDetail=material.length?material.map(({k,gap})=>groups[k][id?'id':'en']+' '+(gap>=0?'+':'')+gap.toFixed(1)+(id?' poin persentase':' pp')).join(', '):'';
 lines.push(id?`3. **Target alokasi.** ${valid?(material.length?`Selisih bobot saat ini terhadap target tersimpan: ${targetDetail}.`:'Bobot tercatat mendekati target tersimpan.'):'Target alokasi belum terverifikasi.'} Gunakan kontribusi berikutnya untuk menutup selisih apabila target masih sesuai tujuan; hindari penjualan otomatis.`:`3. **Allocation targets.** ${valid?(material.length?`Current versus saved target: ${targetDetail}.`:'Recorded weights are close to the saved targets.'):'Allocation targets are not verified.'} If the targets still fit your goal, direct future contributions toward gaps rather than selling automatically.`);
 lines.push(id?`4. **Jangka waktu.** ${horizon?horizon<=5?'Dana yang diperlukan dalam beberapa tahun sebaiknya tidak bergantung pada aset volatil. Pertimbangkan cadangan penarikan yang lebih stabil.':'Dengan jangka waktu ini, tentukan batas penurunan yang sanggup ditahan dan tinjau risiko menjelang penarikan.':'Untuk menilai komposisi yang sesuai, berapa tahun lagi sebelum dana mulai digunakan?'}`:`4. **Time horizon.** ${horizon?horizon<=5?'Money needed within a few years should not depend on volatile holdings. Consider building a more stable withdrawal reserve.':'With this horizon, set a tolerable drawdown and review risk as withdrawals approach.':'How many years until you start using this money? That determines how much volatility you can reasonably carry.'}`);
 if(v.stale||v.statement)lines.push(id?'Bobot berdasarkan valuasi terakhir/estimasi.':'Weights use the latest available statement or estimate.');
 lines.push('',id?'Ini bukan jaminan ketahanan atau proyeksi hasil.':'This is a planning assessment, not a guarantee of resilience or returns.');
 return attachCoachReadingIds(lines.join('\n'),['sec-alloc','marks','cfpb-spend']);
}
