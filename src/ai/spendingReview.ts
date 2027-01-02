// Calendar-month comparison uses the same expense eligibility and currency
// rules as the existing totals; category labels never enter cloud evidence.
import {answerLocalSpend,type LocalSpendFacts} from './localSpend';
import {monthlyCap} from '../insights/budgets';
import {formatMoney} from '../domain/enums';
import type {CoachContext} from './coach';
import type {FinancePeriod} from '../../supabase/functions/neko-ai/contextualAgent.mjs';

export function spendingReviewPeriod(q:string):'this_month'|'last_month'|null{
 const s=q.toLowerCase();
 if(!/\b(?:spend(?:ing)?|spent|expenses?|pengeluaran|belanja)\b/.test(s)||
    !/\b(?:good|bad|healthy|okay|ok|on track|too much|overspend(?:ing)?|review|evaluate|assessment|bagus|baik|sehat|wajar|boros|hemat|evaluasi|terlalu banyak|gimana|bagaimana)\b/.test(s))return null;
 if(/\b(?:today|yesterday|hari ini|kemarin|week|minggu|year|tahun|all time)\b/.test(s))return null;
 if(/\b(?:last month|bulan lalu|bulan lepas)\b/.test(s))return 'last_month';
 return /\b(?:this month|bulan ini|monthly|bulanan|my|saya|aku)\b/.test(s)?'this_month':null;
}
export function reviewSpending(ctx:CoachContext,now:number,period:FinancePeriod){
 if(!['current','this_month','last_month'].includes(period))return null;
 const date=new Date(now),last=period==='last_month';
 const end=last?new Date(date.getFullYear(),date.getMonth(),1).getTime()-1:now;
 const d=new Date(end),start=new Date(d.getFullYear(),d.getMonth(),1).getTime();
 const days=new Date(d.getFullYear(),d.getMonth()+1,0).getDate(),elapsed=d.getDate();
 const previousStart=new Date(d.getFullYear(),d.getMonth()-1,1).getTime();
 const previousDays=new Date(d.getFullYear(),d.getMonth(),0).getDate();
 const previousEnd=last?start-1:elapsed<=previousDays?new Date(d.getFullYear(),d.getMonth()-1,elapsed,d.getHours(),d.getMinutes(),d.getSeconds(),d.getMilliseconds()).getTime():null;
 const sum=(from:number,to:number,category?:string)=>{
  let result:LocalSpendFacts={amount:null,count:0,excluded:0};
  const rows=ctx.expenses.filter(r=>r.timestamp>=from&&r.timestamp<=to&&(category===undefined||r.category===category));
  answerLocalSpend('How much was my total spending?',rows,ctx.prefs.baseCurrency,to,f=>{result=f;});
  return result;
 };
 const current=sum(start,end),prior=previousEnd===null?null:sum(previousStart,previousEnd);
 const facts:Record<string,number>={spend_count:current.count,spend_excluded:current.excluded,spend_days_elapsed:elapsed,spend_month_days:days};
 if(current.amount!==null)facts.spend_total=current.amount;
 // A period with no usable activity does not establish zero spending.
 if(prior?.amount!==null&&prior?.amount!==undefined&&!prior.excluded){facts.spend_previous_comparable=prior.amount;facts.spend_previous_count=prior.count;if(current.amount!==null&&!current.excluded&&prior.amount>0)facts.spend_change_pct=(current.amount/prior.amount-1)*100;}
 const categories=new Map<string,number>(),ambiguous=new Set<string>();
 for(const b of ctx.budgets??[]){const cap=monthlyCap(b);if(Number.isFinite(cap)&&cap>0){if(categories.has(b.category))ambiguous.add(b.category);else categories.set(b.category,cap);}}
 for(const category of ambiguous)categories.delete(category);
 const budgets:{name:string;cap:number;spent:number}[]=[];
 if(!last)for(const [category,cap] of categories){const row=sum(start,end,category);if(!row.excluded)budgets.push({name:category,cap,spent:row.amount??0});}
 budgets.sort((a,b)=>b.spent/b.cap-a.spent/a.cap);
 return {facts,budgets:budgets.slice(0,8),last};
}
export function renderSpendingReview(ctx:CoachContext,now:number,period:FinancePeriod,language:'en'|'id'){
 const report=reviewSpending(ctx,now,period),id=language==='id';
 if(!report)return id?'Pilih bulan ini atau bulan lalu untuk mengevaluasi pengeluaran.':'Choose this month or last month for a spending assessment.';
 const {facts:f,budgets,last}=report,m=(n:number)=>formatMoney(n,ctx.prefs.baseCurrency,{locale:id?'id-ID':'en-US'});
 if(f.spend_total===undefined)return id?'Belum cukup catatan pengeluaran untuk menilai periode ini.':'There is not enough recorded spending to assess this period.';
 const lines=[id?`Pengeluaran tercatat ${last?'bulan lalu':'bulan ini'} **${m(f.spend_total)}** dari ${f.spend_count} transaksi.`:`Recorded spending ${last?'last month':'this month'}: **${m(f.spend_total)}** across ${f.spend_count} transactions.`];
 if(!last)lines.push(id?`Hari ke-${f.spend_days_elapsed} dari ${f.spend_month_days}; belum bisa menilai satu bulan penuh.`:`Day ${f.spend_days_elapsed} of ${f.spend_month_days}; it is too early to judge the full month.`);
 if(f.spend_previous_comparable!==undefined&&!f.spend_excluded){
  const p=f.spend_previous_comparable;
  lines.push(id?`Dibanding periode setara sebelumnya (${m(p)}), pengeluaran tercatat ${f.spend_total<p?'lebih rendah':f.spend_total>p?'lebih tinggi':'sama'}.`:`Compared with ${m(p)} recorded in the comparable prior period, spending is ${f.spend_total<p?'lower':f.spend_total>p?'higher':'unchanged'}.`);
 }
 if(budgets.length){
  const over=budgets.filter(b=>b.spent>b.cap);
  lines.push(id? (over.length?'Ada kategori melampaui anggaran:':'Anggaran kategori yang tercatat:'):(over.length?'Some recorded category budgets are exceeded:':'Recorded category budgets:'));
  for(const b of (over.length?over:budgets).slice(0,3))lines.push(`- ${b.name.replace(/[\r\n<>*#|]/g,' ').slice(0,70)}: ${m(b.spent)} / ${m(b.cap)}`);
 }
 if(!budgets.length&&f.spend_previous_comparable===undefined)lines.push(id?'Belum ada pembanding anggaran atau riwayat yang cukup untuk menyimpulkan apakah pengeluaran sehat.':'There is not enough budget or comparable history to conclude whether spending is healthy.');
 if(f.spend_excluded)lines.push(id?'Ada transaksi yang tidak dapat dihitung.':'Some transactions could not be included.');
 lines.push(id?'Cek tagihan yang belum jatuh tempo dan transaksi yang belum dicatat sebelum menyimpulkan.':'Check upcoming bills and any unlogged transactions before judging affordability.');
 return lines.join('\n\n');
}
