import {boundedCoachHistory} from './privateThread';
import {fallbackOrderPurpose} from './orderContinuation';
// Encrypted-thread data; never serialize an OrderArtifact into a cloud request.
import type { MarketPlan } from './marketConversation';
import type { MarketEvidence } from './marketIntelligence';
import type { EntryBudget } from './localCapitalDeployment';
export type OrderArtifact = {
  version:1; symbol:string; currency:string; asOf:number; reference:number;
  observedLow:boolean; rows:{price:number;budget:number|null}[];
};
type Turn={role:string;text:string;source?:string;orderArtifact?:unknown};
const finitePositive=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>0;
const roundPrice=(v:number)=>Number(v.toFixed(v<1?6:2));
export function calculateOrderArtifact(plan:MarketPlan,results:readonly MarketEvidence[],budget?:EntryBudget):OrderArtifact|null{
 const selected=plan.entrySymbol?results.find(r=>r.asset.symbol===plan.entrySymbol):results.length===1?results[0]:undefined;
 const q=selected?.quote;
 if(!plan.timing||!selected||!q||q.status!=='recent'||!finitePositive(q.price)||!finitePositive(q.asOf))return null;
 const direct=plan.orderBudget;
 const allocated=direct?.symbol===selected.asset.symbol&&direct.currency===q.currency?direct.amount:
  !direct&&selected.asset.symbol==='BTC'&&budget?.currency===q.currency?budget.bitcoin:null;
 const total=finitePositive(allocated)?Math.round(allocated*100):null;
 const low=selected.history?.range7d?.low;
 const observedLow=finitePositive(low)&&low<=q.price*.985&&low>=q.price*.955;
 const prices=[q.price*.99,observedLow?low:q.price*.98,q.price*.95].map(roundPrice);
 const first=total===null?null:Math.floor(total/2);
 const second=total===null?null:Math.floor(total/4);
 const budgets=total===null?[null,null,null]:[first!/100,second!/100,(total-first!-second!)/100];
 const candidate={version:1 as const,symbol:selected.asset.symbol,currency:q.currency,asOf:q.asOf,reference:roundPrice(q.price),observedLow,rows:prices.map((price,i)=>({price,budget:budgets[i]}))};
 return validOrderArtifact(candidate);
}
export function validOrderArtifact(value:unknown):OrderArtifact|null{
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const a=value as OrderArtifact;
 if(Object.keys(a).length!==7||a.version!==1||typeof a.symbol!=='string'||!/^[A-Z0-9.^=/-]{1,20}$/.test(a.symbol)||typeof a.currency!=='string'||!/^[A-Z]{3}$/.test(a.currency)||!finitePositive(a.asOf)||a.asOf> Date.now()+60000||!finitePositive(a.reference)||typeof a.observedLow!=='boolean'||!Array.isArray(a.rows)||a.rows.length!==3)return null;
 if(a.rows.some((r,i)=>!r||Object.keys(r).length!==2||!finitePositive(r.price)||r.price>a.reference||(i>0&&r.price>=a.rows[i-1].price)||!(r.budget===null||typeof r.budget==='number'&&Number.isFinite(r.budget)&&r.budget>=0&&r.budget<=1e12)))return null;
 if(a.rows.some(r=>r.budget===null)&&a.rows.some(r=>r.budget!==null))return null;
 return a;
}
// Legacy migration reads only the application's exact rule-generated table,
// immediately preceding the query. Never parse cloud prose or arbitrary user text.
function legacyArtifact(turn:Turn):OrderArtifact|null{
 const t=turn.text;
 if(!/^### (?:Example limit order prices|Contoh tiga harga buy limit)$/m.test(t)||!/(?:Illustrative, not a forecast|Simulasi, bukan prediksi)/.test(t))return null;
 const indonesian=t.includes('Contoh tiga harga buy limit');
 const parse=(s:string)=>Number(indonesian?s.replace(/\./g,'').replace(',','.'):s.replace(/,/g,''));
 const ref=/(?:Reference|Referensi): ([A-Z]{3}) ([\d.,]+) · (\d{4}-\d\d-\d\d \d\d:\d\d) UTC · \[CoinGecko\]\(https:\/\/www\.coingecko\.com\/en\/coins\/bitcoin\)/.exec(t);
 if(!ref||!/(?:BTC at reference price|BTC pada harga referensi)/.test(t))return null;
 const rows=[...t.matchAll(/^\| (?:Near \(−1%\)|7-day observed low|Dip \(−2%\)|Deeper \(−5%\)|Dekat \(−1%\)|Terendah 7 hari|Turun \(−2%\)|Lebih dalam \(−5%\)) \| ([A-Z]{3}) ([\d.,]+) \| ([A-Z]{3}) ([\d.,]+) \|$/gm)];
 if(rows.length!==3||rows.some(r=>r[1]!==ref[1]||r[3]!==ref[1]))return null;
 const total=/Total: \*\*[A-Z]{3} ([\d.,]+)\*\*/.exec(t);
 if(!total||Math.abs(rows.reduce((v,r)=>v+parse(r[4]),0)-parse(total[1]))>.005)return null;
 return validOrderArtifact({version:1,symbol:'BTC',currency:ref[1],asOf:Date.parse(ref[3].replace(' ','T')+':00Z'),reference:parse(ref[2]),observedLow:/7-day observed low|Terendah 7 hari/.test(t),rows:rows.map(r=>({price:parse(r[2]),budget:parse(r[4])}))});
}
export function findActiveOrderArtifact(history:readonly Turn[]):OrderArtifact|null{
 // A successful local artifact remains active through recognized order
 // explanations/procedural follow-ups, including their failed replies.
 // New price/asset requests, unrelated topics, and unrecognized user turns
 // terminate the scope. Never use an artifact from provider-generated prose.
 const references:string[]=[];
 for(const turn of [...boundedCoachHistory(history)].reverse()){
   if(turn.role==='user'){
     if(!fallbackOrderPurpose(turn.text,true))return null;
     references.push(turn.text);continue;
   }
   if(turn.role!=='coach'||turn.source!=='rules')continue;
   const a=turn.orderArtifact!==undefined?validOrderArtifact(turn.orderArtifact):legacyArtifact(turn);
   if(!a){if(turn.orderArtifact!==undefined)return null;continue;}
   const names:Record<string,string>={bitcoin:'BTC',ethereum:'ETH',solana:'SOL',ripple:'XRP',cardano:'ADA',dogecoin:'DOGE',litecoin:'LTC'};
   for(const q of references){
     const explicit=[...(q.match(/\b(?:btc|bitcoin|eth|ethereum|sol|solana|xrp|ripple|ada|cardano|bnb|doge|dogecoin|ltc|litecoin|cspx|gldm|gold)\b/gi)??[])].map(s=>names[s.toLowerCase()]??s.toUpperCase());
     if(explicit.some(symbol=>symbol!==a.symbol)||[...q.matchAll(/\b([A-Z0-9]{2,12})\/(?:MYR|USD|USDT|IDR|SGD|EUR)\b/g)].some(m=>m[1]!==a.symbol))return null;
   }
   return a;
 }
 return null;
}
export function renderOrderFields(a:OrderArtifact,id:boolean):string{
 const amount=(n:number)=>new Intl.NumberFormat(id?'id-ID':'en-US',{minimumFractionDigits:2,maximumFractionDigits:n<1?6:2}).format(n);
 const qty=(cash:number,price:number)=>(Math.floor(cash/price*1e8)/1e8).toFixed(8);
 const money=(n:number)=>a.currency+' '+amount(n);
 const withBudget=a.rows.every(r=>r.budget!==null);
 const table=[id?'### Isian order sebelumnya':'### Your previous order inputs', '',(id?'Pasangan: ':'Pair: ')+'**'+a.symbol+'/'+a.currency+'**','',
  withBudget?'| Order | Price ('+a.currency+') | Total ('+a.currency+') | Amount ('+a.symbol+') |':'| Order | Price ('+a.currency+') |',
  withBudget?'| --- | ---: | ---: | ---: |':'| --- | ---: |',
  ...a.rows.map((r,i)=>'| '+(i+1)+' | '+amount(r.price)+(withBudget?' | '+amount(r.budget!)+' | '+qty(r.budget!,r.price):'')+' |'),
  '',withBudget?(id?'Total: ':'Total: ')+'**'+money(a.rows.reduce((s,r)=>s+r.budget!,0))+'**. ':'',
  id?'Gunakan harga sebelumnya (bukan quote baru). Jumlah aset dibulatkan ke bawah sebelum biaya; periksa presisi, fee dan saldo di bursa.':'These are the previous illustrative levels, not a new quote. Asset quantities are rounded down before fees; check exchange precision, fees and available balance.'];
 return table.join('\n');
}
