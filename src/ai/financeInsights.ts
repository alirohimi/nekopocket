// Deterministic financial tools: use current unlocked vault evidence, no provider
// data, forecasts or automated transactions. Public source IDs are vetted.
import {resolvePrivatePortfolioReview} from './portfolioReviewContext';
import { effectiveAssetClass } from '../insights/rebalance';
import { fireNumber } from '../insights/fire';
import { formatMoney } from '../domain/enums';
import { eligibleInvestmentHoldings } from './localCapitalDeployment';
import { attachCoachReadingIds } from './coachKnowledge';
import type { CoachContext } from './coach';

const localLang=(q:string)=>/\b(?:aku|saya|gimana|bagaimana|kalau|turun|jatuh|pengeluaran|tabungan|dana|berapa|pensiun|analisa|arus kas)\b/i.test(q);
const personal=/\b(?:my|i|me|our|aku|saya|kami|ku|portofolioku)\b/i;
const shock=/\b(?:what if|if|scenario|stress test|simulate|kalau|jika|simulasi|andaikan)\b/i;
const decline=/\b(?:drops?|falls?|crash(?:es)?|declines?|loses?|down|turun|jatuh|anjlok|runtuh)\b/i;
const assets={
 btc:/\b(?:btc|bitcoin)\b/i,crypto:/\b(?:crypto|kripto)\b/i,equity:/\b(?:equity|equities|stocks?|saham|etfs?)\b/i,
 gold:/\b(?:gold|emas)\b/i,portfolio:/\b(?:portfolio|portofolio|market|pasar)\b/i,
};
type StressAsset=keyof typeof assets;
function stressScenario(q:string):{asset:StressAsset|null;pct:number}|null{
 if(!shock.test(q)||!decline.test(q))return null;
 // Bind magnitude to direction, rather than grabbing a holding weight, fee,
 // or target elsewhere in the prompt. Never silently select the first ticker.
 const percent='([0-9]+(?:[.,][0-9]+)?)\\s*%';
 const magnitude=new RegExp(decline.source+'(?:\\s+(?:by|about|around|roughly|sebesar|sekitar))?\\s*[-−]?\\s*'+percent+'|'+percent+'\\s+(?:drop|fall|decline|crash)\\b','gi');
 const matches=Array.from(q.matchAll(magnitude));
 const named=(s:string)=>(Object.keys(assets) as StressAsset[]).filter(k=>k!=='portfolio'&&assets[k].test(s));
 const all=named(q);
 if(!all.length&&!assets.portfolio.test(q))return null;
 const explicitTest=/\b(?:simulate|stress test|simulasi)\b/i.test(q);
 if(!matches.length&&(!explicitTest&&!all.length||resolvePrivatePortfolioReview(q,[])||/\b(?:what survives|what tends to|in general)\b/i.test(q)))return null;
 let candidates=all;
 if(matches.length===1){
  const i=matches[0].index!,before=q.slice(0,i).split(/[;,!?]/).pop()??'';
  const after=q.slice(i+matches[0][0].length).split(/[;,!?]/)[0];
  const scoped=named(matches[0][2]?after:before);
  if(scoped.length)candidates=scoped;
 }
 const pct=matches.length===1?Number((matches[0][1]??matches[0][2]).replace(',','.')):NaN;
 return {asset:candidates.length>1?null:candidates[0]??'portfolio',pct};
}
export function financeInsightIntent(q:string):'stress'|'cashflow'|'fire'|null{
 if(stressScenario(q))return 'stress';
 if(personal.test(q)&&/\b(?:cash ?flow|saving(?:s)? rate|cash surplus|arus kas|tingkat tabungan)\b/i.test(q))return 'cashflow';
 if(personal.test(q)&&/\b(?:fire number|fire target|retirement target|retire(?:ment)? fund|dana pensiun|target pensiun|financial independence)\b/i.test(q))return 'fire';
 return null;
}
export function recordedMonth(ctx:CoachContext,now:number){
 const start=now-30*86400000,currency=ctx.prefs.baseCurrency;
 const relevant=ctx.expenses.filter(e=>Number.isFinite(e.timestamp)&&e.timestamp>=start&&e.timestamp<=now&&!/^(?:transfer|own account transfer|credit card repayment|refund)$/i.test(e.category.trim()));
 const valid=relevant.filter(e=>e.baseCurrency===currency&&Number.isFinite(e.baseAmount)&&e.baseAmount>0);
 const income=valid.filter(e=>e.category.trim().toLowerCase()==='income');
 const spending=valid.filter(e=>e.category.trim().toLowerCase()!=='income');
 return {income:income.reduce((n,e)=>n+e.baseAmount,0),spend:spending.reduce((n,e)=>n+e.baseAmount,0),incomeCount:income.length,spendCount:spending.length,omitted:relevant.length-valid.length};
}
export function answerFinanceInsight(q:string,ctx:CoachContext,now:number):string|null{
 const intent=financeInsightIntent(q);if(!intent)return null;
 const id=localLang(q),base=ctx.prefs.baseCurrency;
 const money=(v:number)=>formatMoney(v,base,{locale:id?'id-ID':'en-US'});
 if(intent==='stress'){
  const {asset,pct}=stressScenario(q)!;
  if(!asset)return id?'Aset mana yang ingin kamu simulasikan, dan turun berapa persen?':'Which asset should I stress, and by what percentage?';
  const labels:Record<string,string>={btc:'Bitcoin',crypto:id?'Kripto':'Crypto',equity:id?'Saham / ETF':'Equities / ETFs',gold:id?'Emas':'Gold',portfolio:id?'Portofolio investasi':'Investment portfolio'};
  if(!Number.isFinite(pct)||pct<0||pct>100)return id?'Berapa persen penurunan yang mau kamu simulasikan? Sebutkan satu nilai, misalnya 40%.':'What percentage decline should I simulate? Give me one value between 0% and 100%.';
  const valued=eligibleInvestmentHoldings(ctx);
  if(!valued)return id?'Valuasi portofolio belum lengkap; aku tidak bisa menghitung efek penurunan dengan andal.':'Your portfolio valuation is incomplete. I can’t calculate a reliable stress scenario until those values are available.';
  const selected=valued.inputs.filter(h=>{
    const cls=effectiveAssetClass(h.symbol,h.assetClass);
    if(asset==='portfolio')return true;
    if(asset==='btc')return /^(?:BTC|BITCOIN)(?:[-/]?(?:USD|MYR|SGD|IDR|USDT))?$/i.test(h.symbol);
    if(asset==='equity')return ['etf','equity','equity-us','equity-local'].includes(cls);
    return cls===asset;
  });
  if(!selected.length)return id?'Tidak ada posisi yang cocok di portofolio yang bisa dinilai.':'I couldn’t find a matching valued position in your recorded portfolio.';
  const total=valued.inputs.reduce((n,h)=>n+h.valueBase,0),exposure=selected.reduce((n,h)=>n+h.valueBase,0),loss=exposure*pct/100;
  if(!(total>0)||!Number.isFinite(loss))return id?'Skenario tidak dapat dihitung.':'This scenario could not be calculated.';
  const lossPct=(loss/total*100).toFixed(1);
  let answer=id?`Kalau ${labels[asset]} jatuh ${pct}% dan posisi lain tidak berubah, portofolio investasi tercatatmu turun sekitar **${money(loss)} (${lossPct}%)**.`:`If ${labels[asset]} drops ${pct}% while other holdings stay unchanged, your recorded investment portfolio would lose about **${money(loss)} (${lossPct}%)**.`;
  answer+='\n\n'+(id?`| Ukuran | Sebelum | Sesudah |\n| --- | ---: | ---: |\n| Portofolio | ${money(total)} | ${money(total-loss)} |\n| ${labels[asset]} | ${money(exposure)} | ${money(exposure-loss)} |`:`| Measure | Before | After |\n| --- | ---: | ---: |\n| Portfolio | ${money(total)} | ${money(total-loss)} |\n| ${labels[asset]} | ${money(exposure)} | ${money(exposure-loss)} |`);
  answer+='\n\n'+(id?'Ini simulasi satu faktor, bukan prediksi. Jika aset lain ikut turun, rugi bisa lebih besar; nilai yang digunakan dapat berupa harga terakhir/estimasi, tanpa dana darurat.':'This is a one-factor scenario, not a prediction. If other assets fall too, the loss could be larger. Values may be last-known or estimated, and emergency reserves are excluded.');
  return attachCoachReadingIds(answer,asset==='btc'||asset==='crypto'?['sec-crypto','marks']:['dalio','marks','sec-alloc']);
 }
 const row=recordedMonth(ctx,now);
 if(intent==='cashflow'){
  if(!row.incomeCount||!row.spendCount)return id?'Aku belum melihat catatan pemasukan dan pengeluaran yang cukup untuk menghitung arus kas. Catat keduanya dulu.':'I don’t have both recorded income and spending to calculate your cash flow reliably. Log both first.';
  const surplus=row.income-row.spend,rate=(surplus/row.income*100).toFixed(1);
  let answer=id?`Dalam 30 hari terakhir, arus kas tercatatmu ${surplus>=0?'surplus':'defisit'} **${money(Math.abs(surplus))}**.`:`Over the last 30 days, your recorded cash flow shows a ${surplus>=0?'surplus':'deficit'} of **${money(Math.abs(surplus))}**.`;
  answer+='\n\n'+(id?`| Pemasukan | Pengeluaran | Selisih | Tingkat simpan |\n| ---: | ---: | ---: | ---: |\n| ${money(row.income)} | ${money(row.spend)} | ${money(surplus)} | ${rate}% |`:`| Income | Spending | Difference | Savings rate |\n| ---: | ---: | ---: | ---: |\n| ${money(row.income)} | ${money(row.spend)} | ${money(surplus)} | ${rate}% |`);
  answer+='\n\n'+(id?'Transfer antar-akun tidak dihitung. Ini bukan bukti semua tagihan sudah tercatat. Periksa pengeluaran tak tercatat dan dana darurat sebelum menganggap surplus itu aman diinvestasikan.':'Transfers are excluded. This uses logged transactions, not proof that all bills were captured. Check unlogged bills and emergency reserves before treating all surplus as investable.');
  if(row.omitted)answer+=' '+(id?'Sebagian transaksi beda mata uang atau nilainya tidak valid tidak dihitung.':'Some rows in another base currency or with invalid values were excluded.');
  return attachCoachReadingIds(answer,['cfpb-spend','bnm']);
 }
 if(!row.spendCount||row.omitted)return id?'Pengeluaran bulanan yang bisa dibandingkan belum lengkap. Masukkan perkiraan kebutuhan pensiun dalam mata uang utama dulu.':'I don’t have complete comparable recorded spending. Enter your estimated monthly retirement spending in the base currency first.';
 const annual=row.spend*12;
 let answer=id?`Jika pengeluaran 30 hari tercatat ${money(row.spend)} mencerminkan kebutuhan bulanan pensiunmu, target dengan asumsi withdrawal rate 4% adalah **${money(fireNumber(annual,4))}** dalam nilai uang saat ini.`:`If your recorded 30-day spend of ${money(row.spend)} represents your monthly retirement needs, a 4% withdrawal-rate assumption gives a target of **${money(fireNumber(annual,4))}** in today’s money.`;
 answer+='\n\n'+(id?'| Asumsi penarikan | Target |':'| Withdrawal assumption | Target |')+'\n| --- | ---: |\n'+[3,4,5].map(r=>`| ${r}% | ${money(fireNumber(annual,r))} |`).join('\n');
 answer+='\n\n'+(id?'Ini asumsi perencanaan, bukan jaminan. Pajak, inflasi, biaya kesehatan, horizon, dan volatilitas bisa mengubah kebutuhan; pengeluaran tercatat mungkin belum lengkap.':'This is a planning assumption, not a guarantee. Taxes, inflation, healthcare, horizon and market volatility can change the target; your logged spending may not be complete.');
 return attachCoachReadingIds(answer,['sec-alloc','marks']);
}
