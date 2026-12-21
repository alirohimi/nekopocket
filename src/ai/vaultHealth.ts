import { formatMoney } from '../domain/enums';
import { computeEmergency } from '../insights/emergency';
import type { CoachContext } from './coach';

export function isVaultHealthQuestion(question: string): boolean {
  const q=question.toLowerCase();
  return /\b(?:my|i|saya|aku|gw|gue)\b/.test(q)
    && /\b(?:portfolio|portofolio|spending|expenses?|pengeluaran|belanja|keuangan|finances?)\b/.test(q)
    && /\b(?:healthy|health|sehat|financial checkup|cek kesehatan)\b/.test(q)
    && !/\b(?:sell|buy|jual|beli|forecast|predict|prediksi|compare|bandingkan|tips|definition|artinya)\b/.test(q);
}

export function vaultHealthAnswer(question:string,data:CoachContext,now:number):string {
  const id=/\b(?:saya|aku|gw|gue|sehat|keuangan|pengeluaran)\b/i.test(question);
  const locale=id?'id-ID':'en-US';
  if (/\b(?:last month|last year|this year|bulan lalu|tahun lalu|tahun ini|yesterday|kemarin|today|hari ini)\b|\b20\d{2}\b/i.test(question)) {
    return id?'Cek kesehatan ini memakai pengeluaran dan pemasukan yang tercatat bulan ini, serta valuasi terbaru yang tersedia. Aku belum bisa menilai kesehatan di periode historis dari chat.':
      'This checkup uses this month’s logged cash flow and the latest available portfolio valuation. I can’t assess a historical period in this checkup yet.';
  }
  const currency=data.prefs.baseCurrency;
  const d=new Date(now);
  const start=new Date(d.getFullYear(),d.getMonth(),1).getTime();
  const money=(n:number)=>formatMoney(n,currency,{locale});
  let spending=0,income=0,expenseCount=0,incomeCount=0,skipped=0;
  for(const row of data.expenses) {
    if(!Number.isFinite(row.timestamp)||row.timestamp<start||row.timestamp>now)continue;
    const category=row.category.trim().toLowerCase();
    if(/^(?:transfer|own account transfer|credit card repayment|refund)$/.test(category))continue;
    const amount=row.baseCurrency===currency?row.baseAmount:row.originalCurrency===currency?row.originalAmount:NaN;
    if(!Number.isFinite(amount)){skipped++;continue;}
    if(amount<=0)continue;
    if(category==='income'){income+=amount;incomeCount++;}
    else {spending+=amount;expenseCount++;}
  }
  const lines:string[]=[];
  const window=new Intl.DateTimeFormat(locale,{month:'long',year:'numeric'}).format(d);
  const spendLine=expenseCount&&Number.isFinite(spending)
    ? id?`pengeluaran tercatat **${money(spending)}**`:`logged spending **${money(spending)}**`
    : id?'belum ada pengeluaran yang bisa dihitung':'no spending I can total';
  lines.push(id?`**Arus kas ${window} sampai hari ini:** ${spendLine}.`:`**Cash flow, ${window} to date:** ${spendLine}.`);
  if(!incomeCount||!Number.isFinite(income)){
    lines.push(id?'Belum ada pemasukan tercatat yang bisa dibandingkan; aku belum bisa menilai apakah pengeluaran sesuai pemasukan.':
      'No income is recorded in the comparable transactions, so I can’t tell if spending is within income.');
  }else{
    lines.push(id?`Pemasukan tercatat **${money(income)}**.`:`Logged income: **${money(income)}**.`);
    if(expenseCount&&Number.isFinite(spending)&&skipped===0){
      lines.push(id?`Selisih pemasukan dan pengeluaran tercatat: **${money(income-spending)}**.`:
        `Logged income minus spending: **${money(income-spending)}**.`);
    }
  }
  if(skipped) lines.push(id?`${skipped} transaksi tidak ikut dihitung karena nominal pembanding tidak tersedia.`:
    `${skipped} transactions were excluded because a comparable amount was unavailable.`);
  const p=data.portfolio?.baseCurrency===currency?data.portfolio:null;
  const value=data.valuation?.totalValueBase??p?.totalValueBase;
  if(value!=null&&Number.isFinite(value)&&value>0){
    lines.push(id?`**Portofolio:** estimasi di aplikasi **${money(value)}**.`:`**Portfolio:** the app estimates **${money(value)}**.`);
    const top=p?.byAssetClass.filter(a=>Number.isFinite(a.pct)&&a.pct>0).reduce<typeof p.byAssetClass[number]|null>((best,row)=>!best||row.pct>best.pct?row:best,null);
    if(top)lines.push(id?`Porsi terbesar: **${new Intl.NumberFormat(locale,{maximumFractionDigits:1}).format(top.pct)}%** pada satu kelas aset.`:
      `The largest asset class is **${new Intl.NumberFormat(locale,{maximumFractionDigits:1}).format(top.pct)}%** of valued holdings.`);
    if(p&&(p.uncounted>0||p.staleQuoteCount>0))lines.push(id?'Sebagian harga mungkin lama atau posisi belum bisa dinilai.':'Some prices may be stale or some holdings may not have been valued.');
  }else lines.push(id?'**Portofolio:** valuasi belum tersedia.':'**Portfolio:** no valuation available yet.');
  if(data.emergency?.items.length) {
    const reserve=computeEmergency({emergency:data.emergency,expenses:data.expenses,accounts:data.accounts,portfolio:p,fx:data.fx??null,base:currency,now});
    if(Number.isFinite(reserve.reserve)&&reserve.lines.every(l=>(l.kind==='manual'?(l.valueLocal<=0||l.valueBase>0):l.live))){
      lines.push(id?`**Dana darurat tercatat:** ${money(reserve.reserve)}.`:`**Recorded emergency reserve:** ${money(reserve.reserve)}.`);
    }
  }
  lines.push(id?'Angka ini belum cukup untuk menilai sehat atau tidak secara keseluruhan. Lengkapi pencatatan dan cocokkan portofolio dengan tujuan serta toleransi risikomu.':
    'This snapshot is not enough to judge your overall financial health. Check whether your records are complete and whether the portfolio matches your goals and risk tolerance.');
  return lines.join('\n\n');
}
