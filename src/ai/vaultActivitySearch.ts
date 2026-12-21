import type { Expense } from '../domain/types';
import { formatMoney } from '../domain/enums';

const allowed=['all','today','yesterday','this_month','last_month','unsupported'] as const;
type Period = typeof allowed[number];

function key(s:string) { return s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim(); }
const periodPatterns: Array<[Period,RegExp]>=[
 ['this_month',/\b(?:bulan ini|this month)\s*$/i],
 ['last_month',/\b(?:bulan lalu|last month)\s*$/i],
 ['today',/\b(?:hari ini|today)\s*$/i],
 ['yesterday',/\b(?:kemarin|yesterday)\s*$/i],
];
export function activitySearchRequest(question:string) {
 const text=question.trim().replace(/[?.!]+$/,'');
 const m=/^(?:tolong\s+)?(?:(?:cari|tampilkan)\s+(?:transaksi|pengeluaran)(?:\s+saya)?|(?:find|show|search)\s+(?:my\s+)?(?:transactions?|expenses?))\s+(?:(?:untuk|di|dari|at|for|from)\s+)?(.+)$/i.exec(text);
 if (!m) return null;
 let query=m[1];
 const hit=periodPatterns.find(([,pattern])=>pattern.test(query));
 if(hit)query=query.replace(hit[1],'').trim();
 // Do not silently treat unsupported date/filter phrases as merchant names.
 if(/\b(?:minggu|tahun|sejak|between|week|year|since|before|after|above|below)\b/i.test(query))return null;
 return isActivitySearchAllowed(query,question)?{query,period:hit?.[0]??'all'}:null;
}
export function isActivitySearchAllowed(query:unknown, question:string):query is string {
 if(typeof query !=='string'||query.length>64||!functionQueryPattern.test(query))return false;
 const token=key(query);
 return token.length>=2 && (' '+key(question)+' ').includes(' '+token+' ');
}
const functionQueryPattern=/^[\p{L}\p{N}][\p{L}\p{N} .'’&-]*$/u;
function safeLabel(label:string) { return label.replace(/[\r\n]/g,' ').replace(/[*`#<>]/g,'').slice(0,80).trim(); }

export function renderActivitySearch(query:unknown, period:unknown, question:string, rows:readonly Expense[], now:number):string|null {
 if(!isActivitySearchAllowed(query,question)||typeof period!=='string'||!allowed.some(p=>p===period))return null;
 const id=/\b(?:cari|tampilkan|transaksi|pengeluaran|saya|kemarin|bulan|dikit)\b/i.test(question);
 if(period==='unsupported')return id?'Aku belum bisa mencari dengan periode atau filter itu. Coba hari ini, kemarin, bulan ini, atau bulan lalu.':'That search period or filter isn’t supported yet. Try today, yesterday, this month, or last month.';
 const d=new Date(now), day=(shift=0)=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+shift).getTime(), month=(shift=0)=>new Date(d.getFullYear(),d.getMonth()+shift,1).getTime();
 const start=period==='today'?day():period==='yesterday'?day(-1):period==='this_month'?month():period==='last_month'?month(-1):-Infinity;
 const end=period==='yesterday'?day()-1:period==='last_month'?month()-1:now;
 const term=key(query), locale=id?'id-ID':'en-US';
 const range = (id ? {today:'hari ini',yesterday:'kemarin',this_month:'bulan ini',last_month:'bulan lalu',all:'seluruh riwayat'} : {today:'today',yesterday:'yesterday',this_month:'this month',last_month:'last month',all:'recorded history'})[period as Exclude<Period,'unsupported'>];
 const matches=rows.filter(row=>Number.isFinite(row.timestamp)&&row.timestamp>=start&&row.timestamp<=end&&Number.isFinite(row.originalAmount)
  && (key(row.merchant).includes(term)||key(row.category).includes(term))).sort((a,b)=>b.timestamp-a.timestamp);
 if(!matches.length)return id?`Tidak ada transaksi yang cocok dengan “${safeLabel(query)}” untuk ${range}.`:`No transactions match “${safeLabel(query)}” for ${range}.`;
 const head=id?`**${matches.length} transaksi** cocok dengan “${safeLabel(query)}” untuk ${range}. Menampilkan maksimal 5 yang terbaru:`:`**${matches.length} matching transactions** for “${safeLabel(query)}” in ${range}. Showing up to 5 most recent:`;
 return head+'\n\n'+matches.slice(0,5).map(r=>`- ${safeLabel(r.merchant)|| (id?'Tanpa nama':'Unnamed')} · ${new Intl.DateTimeFormat(locale,{day:'numeric',month:'short',year:'numeric'}).format(r.timestamp)} · **${formatMoney(r.originalAmount,r.originalCurrency,{locale})}**`).join('\n');
}
