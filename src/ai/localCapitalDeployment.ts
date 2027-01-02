import {boundedCoachHistory} from './privateThread';
import {capitalRefinement,practicalAllocation,type CapitalRefinement} from './capitalRefinement';
import {resolvePrivatePortfolioReview} from './portfolioReviewContext';
import { computeAccountAwareDeployment, eligibleDeploymentHoldings } from '../insights/capitalDeployment';
import { effectiveAssetClass } from '../insights/rebalance';
import { FAMED_STRATEGIES } from '../domain/types';
import { formatMoney } from '../domain/enums';
import type { CoachContext } from './coach';

export type CapitalAllocationArtifact={
  version:1;currency:string;total:number;legacyAccount?:true;rows:{name:string;deposit:number;bitcoin:number|null;crypto:number|null}[];
};
type Turn = {role:string;text:string;source?:string;capitalArtifact?:unknown};
function validCapitalArtifact(value:unknown):CapitalAllocationArtifact|null{
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const a=value as CapitalAllocationArtifact;
 const valid=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=1e12;
 if(a.version!==1||(a.legacyAccount!==undefined&&a.legacyAccount!==true)||typeof a.currency!=='string'||!/^[A-Z]{3}$/.test(a.currency)||!valid(a.total)||a.total<=0||!Array.isArray(a.rows)||!a.rows.length||a.rows.length>200)return null;
 if(a.rows.some(r=>!r||typeof r.name!=='string'||!r.name.trim()||r.name.length>90||!valid(r.deposit)||!(r.bitcoin===null||valid(r.bitcoin)&&r.bitcoin<=r.deposit+.005)||!(r.crypto===null||valid(r.crypto)&&r.crypto<=r.deposit+.005)))return null;
 if(Math.abs(a.rows.reduce((n,r)=>n+r.deposit,0)-a.total)>.005)return null;
 return a;
}

// Legacy migration accepts only complete locally-rendered allocation tables,
// never arbitrary cloud/user prose. Platform labels do not establish BTC
// identity; a legacy class row can establish the total crypto contribution.
function legacyCapitalArtifact(turn:Turn):CapitalAllocationArtifact|null{
 const t=turn.text;
 const candidates=[
  {id:false,account:true,header:'| Platform | Current | Target | Deposit | After |',footer:'A managed portfolio is one deposit destination'},
  {id:true,account:true,header:'| Platform | Saat ini | Target | Deposit | Setelah |',footer:'Portofolio kelolaan dihitung sebagai satu tujuan deposit'},
  {id:false,account:false,header:'| Asset | Current | Target | Deposit | After |',footer:'This is a simulation using your selected targets, without selling assets or placing trades.'},
  {id:true,account:false,header:'| Aset | Saat ini | Target | Deposit | Setelah |',footer:'Ini simulasi berdasarkan target yang kamu pilih, tanpa jual aset, dan tidak melakukan transaksi.'},
 ];
 const format=candidates.find(c=>t.includes(c.header)&&t.includes(c.footer));
 if(!format)return null;
 const {id,account,header}=format;
 const head=account?(id?/^Alokasi deposit ([A-Z]{3})\s+([\d.,]+) berdasarkan saldo platform yang tercatat:/:/^Your ([A-Z]{3})\s+([\d.,]+) contribution using recorded platform balances:/).exec(t):null;
 if(account&&!head)return null;
 if(!account&&!/^(?:I’d prioritize|Let’s align|Aku akan prioritaskan|Mari sesuaikan)/.test(t))return null;
 const parse=(v:string)=>Number(id?v.replace(/\./g,'').replace(',','.'):v.replace(/,/g,''));
 const lines=t.slice(t.indexOf(header)).split('\n').slice(2);
 const rows:CapitalAllocationArtifact['rows']=[];
 const money=/^([A-Z]{3})\s+([\d.,]+)$/;
 const pct=/^\d+(?:\.\d+)?%$/;
 let currency=head?.[1],total:number|null=null;
 for(const line of lines){
   if(!line.startsWith('| '))break;
   const fields=line.split('|').slice(1,-1).map(s=>s.trim());
   if(fields.length!==5)return null;
   const amount=money.exec(fields[3].replace(/^\*\*|\*\*$/g,''));
   if(!amount||currency&&amount[1]!==currency)return null;
   currency=amount[1];
   if(fields[0]==='**Total**'){total=parse(amount[2]);break;}
   if(!(account?/^[A-Z]{3}\s+[\d.,]+\s+\([\d.]+%\)$/.test(fields[1]):pct.test(fields[1]))||!pct.test(fields[2])||!pct.test(fields[4]))return null;
   rows.push({name:fields[0],deposit:parse(amount[2]),bitcoin:null,crypto:!account&&/^(?:Crypto|Kripto)$/.test(fields[0])?parse(amount[2]):null});
 }
 if(!currency||total===null||head&&Math.abs(parse(head[2])-total)>=.005)return null;
 return validCapitalArtifact({version:1,currency,total,rows,...(account?{legacyAccount:true as const}:{})});
}
type Request = {amount:number|null;currency:string|null;ambiguous:boolean;monthly:boolean;id:boolean;explain?:boolean;otherQuestions?:readonly string[];entryOnly?:boolean;review?:boolean;clarifyScope?:boolean;refinement?:CapitalRefinement;rounding?:{increment?:number};artifact?:CapitalAllocationArtifact};
// Financial nouns and currency labels are not reliable language cues: English
// speakers in Malaysia often type "portofolio", "ringgit", etc.
const questionLanguage=(q:string):'id'|'en'|null=>{
  const indonesian=(q.match(/\b(?:aku|saya|gue|gw|mau|ingin|tolong|berapa|bagaimana|gimana|kalau|kalo|kenapa|mengapa|beli|supaya|sebaiknya|setor|setoran|dana|juta|ribu|per bulan|tiap bulan)\b/gi)??[]).length;
  const english=(q.match(/\b(?:i|im|i'm|my|me|want|planning|should|would|could|how|what|why|when|where|buy|deposit|around|right away|monthly|montly|please)\b/gi)??[]).length;
  return indonesian>0&&indonesian>=english?'id':english>0?'en':null;
};
const isID=(q:string)=>questionLanguage(q)==='id';
const followupLanguage=(q:string,prior:boolean)=>questionLanguage(q)===null?prior:isID(q);
const deposit=/\b(?:deposit\w*|contribut\w*|invest|investing|top[ -]?up|new money|new capital|add money|dca|setor\w*|modal|investasi|tambah dana|alokasi\w*)\b/i;
const distribute=/\b(?:distribut\w*|split|allocat\w*|rebalanc\w*|divid\w*|where (?:should|can|to)|how (?:should|do|to) (?:i |we )?(?:put|invest)|port[of]olio|portofolio|bagi\w*|alokasi\w*|kemana|ke mana)\b/i;
const personal=/\b(?:i|my|me|aku|saya|gue|gw|kami|mau|ingin|myself)\b/i;
const followup=/^\s*(?:how about|what about|and|instead|actually|make it|change it to|change the deposit to|total|kalau|kalo|bagaimana kalau|gimana kalau)?\s*(?:rm|myr|rp|idr|usd|sgd|eur|gbp|aud|jpy)?\s*[\d.,]+\s*(?:k|rb|ribu|jt|juta|million)?\s*(?:ringgit|myr|rm|idr|rupiah|rp|usd|sgd|eur|gbp|aud|jpy)?\s*(?:instead|total|per month|per bulan|monthly|saja|aja)?[?!.]?\s*$/i;
function parseAmount(value:string):number|null {
  if(!/^\d+(?:[.,]\d+)*$/.test(value))return null;
  const comma=value.lastIndexOf(','),dot=value.lastIndexOf('.');
  let normalized=value;
  if(comma>=0&&dot>=0){
    const sep=comma>dot?',':'.',group=sep===','?'.':',';
    const parts=value.split(sep);
    if(parts.length!==2||!/^\d{1,2}$/.test(parts[1]))return null;
    const groups=parts[0].split(group);
    if(groups.length>1&&(groups[0].length>3||groups.slice(1).some(g=>g.length!==3)))return null;
    normalized=groups.join('')+'.'+parts[1];
  }else if(comma>=0||dot>=0){
    const parts=value.split(comma>=0?',':'.');
    if(parts[0].length<=3&&parts.slice(1).every(g=>g.length===3))normalized=parts.join('');
    else if(parts.length===2&&parts[1].length<=2)normalized=parts.join('.');
    else return null;
  }
  const amount=Number(normalized);
  return Number.isFinite(amount)&&amount>0?amount:null;
}
function request(q:string):Request {
  const currencies: Array<[string,RegExp]>=[
    ['MYR',/\b(?:myr|ringgit)\b|\brm(?=\s*\d|\b)/i],['IDR',/\b(?:idr|rupiah)\b|\brp(?=\s*\d|\b)/i],
    ['USD',/\busd\b|\bus\s*\$/i],['SGD',/\bsgd\b|\bs\s*\$/i],['EUR',/\beur\b|€/i],['GBP',/\bgbp\b|£/i],['AUD',/\baud\b|\ba\s*\$/i],['JPY',/\bjpy\b|¥/i]
  ];
  const matches=currencies.filter(([,re])=>re.test(q)).map(([code])=>code);
  const numbers=[...q.matchAll(/\d+(?:[.,]\d+)*(?:\s*(?:million|juta|ribu|jt|rb|k)(?![a-z]))?/gi)];
  let amount:number|null=null;
  if(numbers.length===1){
    const parts=numbers[0][0].trim().match(/^(\d+(?:[.,]\d+)*)(?:\s*(million|juta|ribu|jt|rb|k))?$/i);
    if(parts){const n=parseAmount(parts[1]);const unit=(parts[2]??'').toLowerCase();if(n!==null)amount=n*(['million','juta','jt'].includes(unit)?1e6:['ribu','rb','k'].includes(unit)?1e3:1);}
  }
  const ambiguous=numbers.length>1||matches.length>1||(/\$|\bdollars?\b/i.test(q)&&matches.length===0)||/(?:^|\s)[-−]\s*(?:rm|rp|usd|myr)?\s*\d/i.test(q)||/%/.test(q)||(amount!==null&&(amount<.01||amount>1e12));
  return {amount:ambiguous?null:amount,currency:matches.length===1?matches[0]:null,ambiguous,monthly:/\b(?:monthly|montly|per month|per bulan|bulanan|tiap bulan)\b/i.test(q),id:isID(q)};
}
// Resolve intent by meaning-bearing features rather than requiring the word
// "deposit". A BTC order budget is not the total portfolio contribution.
const portfolioSubject=/\b(?:portfolio|portofolio|portofolioku|investments?|investasi|target strategy|target allocation|asset allocation|alokasi aset|strategi target|stashaway|flexible portfolio)\b/i;
const allocationAction=/\b(?:align\w*|distribut\w*|split|allocat\w*|rebalanc\w*|divid\w*|bagi\w*|alokasi\w*|kemana|ke mana|sesuaikan)\b/i;
const monthlySubject=/\b(?:monthly|montly|month(?:ly)? contribution|bulan(?:an)?|per month|tiap bulan)\b/i;
const nonInvestment=/\b(?:rent|roommates?|grocer\w*|food|salary|income|expenses?|spending|budget categories|shopping|sewa|gaji|pengeluaran|belanja|makanan)\b/i;
const viewAction=/\b(?:check|review|show|see|read|look|pull|what is|what are|tell me|how is|how much|cek|lihat|periksa|berapa|apa)\b/i;
const allocationSubject=/\b(?:allocation|allocated|mix|composition|target strategy|target weights|target allocation|alokasi|komposisi|strategi target)\b/i;
const entryAsset=/\b(?:btc|bitcoin|crypto|kripto|etf|cspx|gldm|gold|saham|emas)\b/i;
function portfolioReview(q:string):'explicit'|'monthly'|'reference'|null{
  if(!personal.test(q)||nonInvestment.test(q)||/\d|%/.test(q))return null;
  if(!allocationSubject.test(q)&&/\b(?:value|worth|balance|performance|returns?|pnl|profit|loss|history|holdings?|transactions?|harga|nilai|saldo|keuntungan|kerugian|riwayat)\b/i.test(q))return null;
  const reference=/\b(?:use|follow|align with|look at|check|read|see|already have|already know|pakai|lihat|cek|sudah tahu)\b/i.test(q)&&/\b(?:my|saya|aku)\s+(?:saved |existing |current |recorded )?(?:strategy|targets?|allocation|investment data|portfolio|portofolio)\b/i.test(q);
  if(!reference&&(!allocationSubject.test(q)||!(viewAction.test(q)||/\b(?:my|saya|aku)\s+(?:current\s+)?(?:target strategy|target allocation|portfolio allocation|monthly allocation|montly allocation|allocation)\b/i.test(q))))return null;
  if(/\b(?:sell|jual|buy|beli|forecast|predict|prediksi|compare|versus|should i|sebaiknya)\b/i.test(q))return null;
  if(portfolioSubject.test(q))return 'explicit';
  return monthlySubject.test(q)?'monthly':'reference';
}
function isPlan(q:string):boolean {
  if(portfolioReview(q)||nonInvestment.test(q)||/\b(?:how (?:does|do) banks?|how does (?:a|the) bank)\b/i.test(q))return false;
  const explicitPortfolio=portfolioSubject.test(q)&&allocationAction.test(q)&&/\d/.test(q);
  return explicitPortfolio||(deposit.test(q)&&distribute.test(q)&&(personal.test(q)||/\b(?:portfolio|portofolio|new capital|new money|deposit|dca|alokasi\w*)\b/i.test(q))&&!/\b(?:what is|what are|what does)\b/i.test(q));
}
// Split only at an independent interrogative clause; "equities and gold"
// and ordinary compound asset names stay intact. Numbers in later clauses
// (e.g. a limit price) must not be mistaken for a second deposit amount.
function questionParts(q:string):string[]{
 const boundary=/(?:[?;.]\s+|,\s+(?:and|dan|serta)\s+|\s+(?:and|dan|serta|also)\s+)(?=(?:(?:and|dan|serta|also)\s*[,\s]*)?(?:how|what|why|when|should|can|could|would|will|which|is|are|bagaimana|gimana|apa|apakah|kapan|kenapa|mengapa|haruskah|sebaiknya)\b)/i;
 return q.split(boundary).map(part=>part.replace(/^\s*(?:and|dan|serta|also)[,\s]+/i,'').trim()).filter(Boolean);
}
function primaryPlan(q:string):{primary:string;otherQuestions:string[]}|null{
 const parts=questionParts(q);
 for(let i=0;i<parts.length;i++){
  if(isPlan(parts[i]))return {primary:parts[i],otherQuestions:parts.filter((_,j)=>j!==i)};
  if(i>0){
   const joined=parts.slice(0,i+1).join(' ');
   if(isPlan(joined))return {primary:joined,otherQuestions:parts.slice(i+1)};
  }
 }
 return isPlan(q)?{primary:q,otherQuestions:[]}:null;
}
const orderTiming=(q:string)=>/\b(?:limit[ -]?orders?|buy[ -]?limit|limit[ -]?buy|market[ -]?orders?|market buy|order limit|limit beli|buy the dip|buy now|buy it right away|buy immediately|wait for a dip|time the market|timing the market|entry price|harga puncak|puncak harga|harga tertinggi|beli sekarang|beli bertahap)\b/i.test(q)
 ||(/\b(?:dca|dollar.cost averaging)\b/i.test(q)&&/\b(?:vs|versus|instead|should i dca|should i use dca|sebaiknya dca|langsung)\b/i.test(q))
 ||(/\b(?:buy|beli|entry|purchase)\b/i.test(q)&&/\b(?:peak|top|dip|bottom|puncak|kapan|when|right away|sekarang)\b/i.test(q));

export type EntryBudget={currency:string;bitcoin:number|null;crypto:number|null};
function executionGuidance(id:boolean,question:string,budget?:EntryBudget):string{
 const bitcoin=/\b(?:btc|bitcoin|btcmyr|btcusd|btcusdt)\b/i.test(question);
 const crypto=bitcoin||/\b(?:crypto|kripto|token|coin|eth|ethereum)\b/i.test(question);
 const otherCoin=/\b(?:eth|ethereum|sol|solana|xrp|ada|cardano|bnb)\b/i.test(question);
 const asset=bitcoin?'BTC':otherCoin?(id?'aset kripto':'crypto asset'):crypto?(id?'kripto':'crypto'):(id?'aset':'asset');
 const available=bitcoin?budget?.bitcoin:crypto&&!otherCoin?budget?.crypto:null;
 const heading=id?'**Strategi masuk: beli sekarang atau limit order?**':'**Entry strategy: buy now or use a limit order?**';
 let personalized='';
 if(budget&&available!=null){
  const money=(n:number)=>formatMoney(n,budget.currency,{locale:id?'id-ID':'en-US'});
  if(available>0){
   const first=Math.floor(Math.round(available*100)/2)/100,second=Math.round((available-first)*100)/100;
   personalized=id?'Alokasi '+asset+' untuk deposit ini adalah **'+money(available)+'**. Jika ingin mengurangi risiko timing, dua pembelian bertahap dapat berupa '+money(first)+' dan '+money(second)+'; tentukan jadwalnya sebelum melihat harga. ':'Your planned '+asset+' allocation for this deposit is **'+money(available)+'**. A two-installment example is '+money(first)+' and '+money(second)+'; decide the schedule before watching prices. ';
  }else personalized=id?'Rencana deposit saat ini mengalokasikan **'+money(0)+'** ke '+asset+'. Jika tetap mengikuti targetmu, tidak perlu membeli tambahan hanya karena harga bergerak. ':'Your current plan allocates **'+money(0)+'** to '+asset+'. If you stick to your target, a price movement alone is not a reason to add extra. ';
 }else personalized=id?'Gunakan hanya nominal yang memang dialokasikan ke aset yang ingin kamu beli; aku tidak akan menyamakan seluruh alokasi kripto dengan BTC. ':'Use only the amount actually allocated to the asset you want to buy; I will not treat an entire crypto allocation as BTC. ';
 const answer=id
  ? 'Tidak ada cara untuk memastikan kamu tidak membeli di harga puncak. '+personalized+'Jika tujuanmu akumulasi jangka panjang, pembelian berkala (DCA) mengurangi ketergantungan pada satu titik masuk, meski tidak menjamin return yang lebih besar.\n\n- **Market order:** biasanya langsung tereksekusi, tetapi harga akhir bisa berbeda karena spread dan slippage.\n- **Limit order:** menetapkan harga maksimum yang bersedia kamu bayar, tetapi order bisa tidak terisi jika harga tidak turun.\n\nAku tidak punya harga pasar '+asset+' live atau dasar yang cukup untuk menentukan limit spesifik; simulasi ini bukan sinyal trading.'
  : 'There is no reliable way to know or avoid the market peak. '+personalized+'If your goal is long-term accumulation, scheduled purchases (DCA) reduce dependence on a single entry point, but do not guarantee better returns.\n\n- **Market order:** usually executes immediately, but the actual fill price may differ due to spread and slippage.\n- **Limit order:** sets the maximum price you are willing to pay, but it may not fill if the market never reaches your price.\n\nI do not have a live '+asset+' quote or enough evidence to set a specific limit price; this simulation is not a trade signal.';
 return heading+'\n\n'+answer;
}
export function capitalNeedsMarket(req:Request,q:string):boolean {
  return !req.review&&!req.clarifyScope&&(!!req.entryOnly||orderTiming(q)||/\b(?:price action|market price|current price|price chart|support and resistance|harga pasar|harga sekarang)\b/i.test(q));
}
const explanation=/^\s*(?:why|why that split|why this allocation|why so|explain(?: why)?|how did you decide|kenapa|kenapa begitu|mengapa|jelaskan|alasannya)(?:[?!.])?\s*$/i;
function applyRefinement(previous:Request,refinement:CapitalRefinement):Request {
 return {...previous,refinement,...(refinement.kind==='round'?{rounding:{increment:refinement.increment}}:{}),otherQuestions:[],entryOnly:false};
}
export function capitalDeploymentRequest(q:string,history:readonly Turn[]=[]):Request|null {
  const input=q.trim();
  const frame=resolvePrivatePortfolioReview(input,history);
  if(frame==='resilience'||frame==='overview')return null; // review of risk requires no new money
  if(frame==='review')return {...request(input),amount:null,review:true,ambiguous:false};
  const refinement=capitalRefinement(input);
  const plan=refinement?null:primaryPlan(input);
  if(plan)return {...request(plan.primary),id:isID(input),otherQuestions:plan.otherQuestions.length?plan.otherQuestions:orderTiming(input)?[input]:[]};
  const review=portfolioReview(input);
  if(!refinement&&!review&&!followup.test(input)&&!explanation.test(input)&&!orderTiming(input))return null;
  // Replay only user turns in the same active topic, not assistant assertions.
  // A failed assistant reply must never clear the requested contribution.
  let previous:Request|null=null,investmentTopic=false,portfolioTopic=false,activePresentation: 'allocation'|'entry'|null=null,anchorIndex=-1;
  for(const {turn,index} of boundedCoachHistory(history.map((turn,index)=>({turn,index}))).filter(({turn})=>turn.role==='user')){
    const priorRefinement=capitalRefinement(turn.text);
    if(priorRefinement&&activePresentation==='allocation'&&previous&&!previous.ambiguous&&previous.amount!=null){
      previous=applyRefinement(previous,priorRefinement);continue;
    }
    const priorPlan=priorRefinement?null:primaryPlan(turn.text);
    if(priorPlan){previous={...request(priorPlan.primary),id:isID(turn.text),otherQuestions:priorPlan.otherQuestions.length?priorPlan.otherQuestions:orderTiming(turn.text)?[turn.text]:[]};investmentTopic=true;portfolioTopic=true;activePresentation='allocation';anchorIndex=index;continue;}
    if(resolvePrivatePortfolioReview(turn.text,[])==='overview'){previous=null;activePresentation=null;anchorIndex=-1;investmentTopic=true;portfolioTopic=true;continue;}
    const priorReview=portfolioReview(turn.text);
    if(priorReview==='explicit'||(priorReview&&investmentTopic)){
      if(/\b(?:target strategy|target weights|target allocation|strategi target)\b/i.test(turn.text)||resolvePrivatePortfolioReview(turn.text,[])==='review'){previous=null;activePresentation=null;anchorIndex=-1;}
      investmentTopic=true;portfolioTopic=true;continue;
    }
    if(nonInvestment.test(turn.text)){previous=null;investmentTopic=false;portfolioTopic=false;activePresentation=null;continue;}
    if((previous||portfolioTopic)&&followup.test(turn.text)){
      const next=request(turn.text);
      previous={...next,currency:next.currency??previous?.currency??null,id:followupLanguage(turn.text,previous?.id??next.id),monthly:next.monthly||!!previous?.monthly,otherQuestions:previous?.otherQuestions};activePresentation='allocation';anchorIndex=index;continue;
    }
    if(previous&&orderTiming(turn.text)){activePresentation='entry';continue;}
    if(previous&&explanation.test(turn.text))continue;
    if(entryAsset.test(turn.text)&&(orderTiming(turn.text)||/\b(?:buy|invest|purchase|beli|price|quote|price action|harga|harga pasar)\b/i.test(turn.text))){investmentTopic=true;activePresentation='entry';continue;}
    previous=null;investmentTopic=false;portfolioTopic=false;activePresentation=null;
  }
  if(review){
    if(previous&&!previous.ambiguous&&previous.amount!=null&&!/\b(?:target strategy|target weights|target allocation|strategi target)\b/i.test(input))return {...previous,id:followupLanguage(input,previous.id),otherQuestions:[],entryOnly:false};
    const direct=request(input);
    return {...direct,review:review==='explicit'||investmentTopic,clarifyScope:review!=='explicit'&&!investmentTopic};
  }
  if(!previous){return portfolioTopic&&followup.test(input)?request(input):null;}
  // Each accepted contribution starts a new snapshot scope. An intervening
  // error, clarification, or requested presentation change cannot erase the
  // original suggestion; a NEW contribution (even the same amount) can.
  // Use only the latest verified local artifact within the active anchor.
  if(anchorIndex>=0){
    for(let i=history.length-1;i>anchorIndex;i--){
      const turn=history[i];
      if(turn.role!=='coach'||(turn.source!=='rules'&&!(turn.source==='llm'&&turn.capitalArtifact!==undefined)))continue;
      const artifact=turn.capitalArtifact!==undefined?validCapitalArtifact(turn.capitalArtifact):legacyCapitalArtifact(turn);
      if(artifact&&(!previous.currency||previous.currency===artifact.currency)&&Math.abs(artifact.total-(previous.amount??0))<.005){
        previous={...previous,artifact};break;
      }
    }
  }
  if(refinement){
    if(activePresentation!=='allocation'||previous.ambiguous||previous.amount==null)return null;
    return {...applyRefinement(previous,refinement),id:followupLanguage(input,previous.id)};
  }
  if(orderTiming(input))return {...previous,id:isID(input),entryOnly:true,refinement:undefined,otherQuestions:[input]};
  if(explanation.test(input)&&activePresentation!=='allocation')return null;
  if(explanation.test(input))return {...previous,id:followupLanguage(input,previous.id),explain:true,refinement:undefined,otherQuestions:[],entryOnly:false};
  const next=request(input);
  return {...next,currency:next.currency??previous.currency,id:followupLanguage(input,previous.id),monthly:next.monthly||previous.monthly,otherQuestions:previous.otherQuestions};
}

const labels:Record<string,[string,string]>={equity:['Saham','Equities'],etf:['ETF','ETFs'],'equity-us':['Saham AS','US equities'],'equity-local':['Saham lokal','Local equities'],gold:['Emas','Gold'],crypto:['Kripto','Crypto'],cash:['Kas','Cash'],mmf:['Pasar uang','Money market'],bond:['Obligasi','Bonds'],international:['Saham internasional','International equities']};
const safe=(s:string)=>s.replace(/[\r\n|*#<>`]/g,' ').trim().slice(0,90);
const label=(k:string,id:boolean)=>labels[k]?.[id?0:1]??safe(k);
function rounded(values:number[],total:number):number[]{
  const minor=Math.round(total*100),raw=values.map(v=>v*100),floors=raw.map(Math.floor);
  const diff=minor-floors.reduce((sum,v)=>sum+v,0);
  const ranks=raw.map((v,i)=>({i,rem:v-floors[i]})).sort((a,b)=>b.rem-a.rem||a.i-b.i);
  for(let i=0;i<diff;i++)floors[ranks[i%ranks.length].i]++;
  return floors.map(v=>v/100);
}
function allocatedShares(values:number[],total:number):number[]{
 const sum=values.reduce((s,v)=>s+v,0);
 return total===0?values.map(()=>0):sum>0?rounded(values.map(v=>v/sum*total),total):values.map(()=>0);
}
function conciseAllocation(req:Request,amount:number,currency:string,rows:{name:string;deposit:number;original?:number}[],step?:number,remainder?:number,previous=false):string{
 const {id}=req;
 const money=(v:number)=>formatMoney(v,currency,{locale:id?'id-ID':'en-US'});
 const header=req.rounding?(id?'**Pembagian praktis**':'**Practical rounded split**'):(id?'**Nominal deposit**':'**Contribution amounts**');
 return header+'\n\n'+rows.map(r=>'- '+r.name+': '+(r.original!==undefined&&r.original!==r.deposit?money(r.original)+' → ':'')+'**'+money(r.deposit)+'**').join('\n')+'\n\n'+(id?'Total: ':'Total: ')+'**'+money(amount)+'**.'+
 (req.rounding&&step!==undefined?' '+(id?'Dibulatkan ke kelipatan '+money(step)+' tanpa mengubah total.':'Rounded in increments of '+money(step)+' without changing your total.'):'')+
 (remainder?' '+(id?'Sisa '+money(remainder)+' dimasukkan ke salah satu tujuan agar total tetap tepat.':'A '+money(remainder)+' remainder is assigned to one destination to keep the exact total.'):'')+
 '\n\n'+(previous?(id?'Menggunakan rencana sebelumnya, bukan valuasi baru. Tidak ada transaksi.':'Uses your previous plan, not new valuations. No transactions are placed.'):(id?'Rencana awal yang persis belum tersedia, jadi ini dihitung ulang dari saldo tercatat saat ini. Dana darurat tidak dihitung. Tidak ada transaksi.':'The original exact plan is unavailable, so this is recalculated from current recorded balances. Emergency reserves are excluded. No transactions are placed.'));
}
export function eligibleInvestmentHoldings(ctx:CoachContext){
  const data=eligibleDeploymentHoldings(ctx);
  return data ? {...data,inputs:data.inputs.map(h=>({...h,accountName:safe(h.accountName),symbol:safe(h.symbol)}))} : null;
}
export function answerCapitalDeployment(req:Request,ctx:CoachContext,onArtifact?:(a:CapitalAllocationArtifact)=>void):string{
 let budget:EntryBudget|undefined;
 const primary=renderCapitalDeployment(req,ctx,value=>{budget=value;},onArtifact);
 const other=req.otherQuestions??[];
 if(!other.length)return primary;
 const timing=other.some(orderTiming);
 const remaining=other.filter(q=>!orderTiming(q));
 let reply=req.entryOnly?'':primary;
 if(timing)reply+=(reply?'\n\n':'')+executionGuidance(req.id,other.filter(orderTiming).join(' '),budget);
 if(remaining.length){
  const questions=remaining.map(q=>'- '+q.replace(/[\r\n|*#<>`]/g,' ').trim().slice(0,220)).join('\n');
  reply+='\n\n'+(req.id?'**Pertanyaan lainnya**\n\nAku sudah menghitung alokasi secara privat. Bagian berikut perlu dibahas terpisah agar jawabannya tidak ditebak:':'**Other questions**\n\nI calculated your allocation privately. I need to address these separately rather than guess:')+'\n\n'+questions;
 }
 return reply;
}
export function deploymentMarketBudget(req:Request,ctx:CoachContext):EntryBudget|undefined{
 let result:EntryBudget|undefined;
 renderCapitalDeployment(req,ctx,budget=>{result=budget;});
 return result;
}
// Recover a BTC budget for an old platform-level suggestion only when
// current verified holdings identify ONE matching, BTC-only destination.
// Preserve the prior deposit amounts; never infer BTC from HATA or a label.
function hydrateLegacyAccountBudget(a:CapitalAllocationArtifact,ctx:CoachContext):CapitalAllocationArtifact{
 if(!a.legacyAccount)return a;
 const holdings=eligibleInvestmentHoldings(ctx)?.inputs;
 if(!holdings)return a;
 return {...a,rows:a.rows.map(r=>{
   const matched=holdings.filter(h=>h.accountName===r.name);
   if(!matched.length||new Set(matched.map(h=>h.accountId)).size!==1)return r;
   const crypto=matched.every(h=>effectiveAssetClass(h.symbol,h.assetClass)==='crypto');
   const bitcoin=crypto&&matched.every(h=>/^(?:BTC|BITCOIN)(?:[-/ ]?(?:MYR|USD|USDT|USDC|IDR|SGD|EUR))?$/i.test(h.symbol.trim()));
   return {...r,crypto:crypto?r.deposit:null,bitcoin:bitcoin?r.deposit:null};
 })};
}
function renderCapitalDeployment(req:Request,ctx:CoachContext,onBudget:(budget:EntryBudget)=>void,onArtifact?:(a:CapitalAllocationArtifact)=>void):string{
  const {id,monthly}=req,base=ctx.prefs.baseCurrency;
  if(req.clarifyScope)return id?'Maksudmu alokasi investasi atau pembagian pengeluaran bulanan di NekoPocket?':'Do you mean your investment portfolio allocation or your monthly spending allocation in NekoPocket?';
  if(req.ambiguous)return id?'Nominal atau mata uangnya belum jelas. Sebutkan satu jumlah untuk rencana deposit, misalnya RM 4.000.':'Please specify one deposit amount and currency, for example RM 4,000.';
  if(req.amount===null&&!req.review)return id?'Berapa nominal dana yang ingin kamu investasikan?':'What amount do you want to invest?';
  if(req.artifact&&req.artifact.currency===base&&(req.refinement||req.entryOnly||req.explain)&&!req.review){
    const a=hydrateLegacyAccountBudget(req.artifact,ctx);
    const practical=req.rounding?practicalAllocation(a.rows.map(r=>r.deposit),a.total,req.rounding.increment):undefined;
    const deposits=practical?.amounts??a.rows.map(r=>r.deposit);
    const sum=(key:'bitcoin'|'crypto')=>{
      if(!a.rows.some(r=>r[key]!==null))return null;
      return Math.round(a.rows.reduce((s,r,i)=>s+(r.deposit>0?((r[key]??0)/r.deposit)*deposits[i]:0),0)*100)/100;
    };
    onBudget({currency:base,bitcoin:sum('bitcoin'),crypto:sum('crypto')});
    onArtifact?.(req.artifact);
    return (req.explain?(id?'Rencana sebelumnya mengalokasikan dana baru untuk mendekati target tersimpan tanpa menjual aset. Pembulatan menjaga total kontribusi.\n\n':'The previous split directed new money toward your saved target weights without selling assets. Rounding keeps the contribution total unchanged.\n\n'):'')+conciseAllocation(req,a.total,base,a.rows.map((r,i)=>({name:safe(r.name),deposit:deposits[i],original:req.rounding?r.deposit:undefined})),practical?.step,practical?.remainder,true);
  }
  let amount=req.review?0:req.amount!,fxNote='';
  if(req.currency&&req.currency!==base){
    const rate=ctx.fx?.base===base?ctx.fx.rates[req.currency]:undefined;
    if(!rate||!Number.isFinite(rate)||rate<=0)return id?'Kurs ke mata uang dasar portofolio belum tersedia. Masukkan nominal dalam '+base+'.':'The exchange rate to your portfolio currency is unavailable. Enter an amount in '+base+'.';
    amount=Math.round(amount/rate*100)/100;
    fxNote=id?' Konversi memakai estimasi kurs yang tersimpan.':' Converted using the app’s available exchange-rate estimate.';
  }
  if(!Number.isFinite(amount)||(!req.review&&amount<.01)||amount>1e12)return id?'Nominal tersebut belum bisa dihitung.':'That amount cannot be calculated.';
  const chosen=ctx.prefs.coachStrategy;
  const strategy=chosen&&Object.prototype.hasOwnProperty.call(FAMED_STRATEGIES,chosen)?FAMED_STRATEGIES[chosen as keyof typeof FAMED_STRATEGIES]:undefined;
  const target: Record<string,number>|undefined=chosen==='custom'||!chosen?ctx.prefs.targetAllocation:strategy?.allocation;
  const entries=Object.entries(target??{});
  const eligibleHoldings=eligibleInvestmentHoldings(ctx);
  const reviewPending=ctx.valuation?.accounts.some(a=>!a.account.isSubView&&(a.contributionReconciliation?.reviewBase??0)>0)??false;
  if(!eligibleHoldings&&reviewPending)return id?'Rekonsiliasi contribution dengan saldo broker terlebih dahulu di Contributions; aku tidak akan menebak pembagian baru.':'Reconcile the contribution against your broker balance in Contributions first; I won’t guess a new deposit split.';
  const pending=eligibleHoldings?.inputs.filter(h=>h.isPendingContribution).reduce((s,h)=>s+h.valueBase,0)??0;
  const contributionNote=pending>0?(id?' Termasuk kontribusi '+formatMoney(pending,base,{locale:'id-ID'})+' sebagai estimasi kas yang belum terrekonsiliasi.':' Includes '+formatMoney(pending,base,{locale:'en-US'})+' of unreconciled contributions as estimated cash.'):'';
  if(req.review&&!eligibleHoldings)return id?'Alokasi investasi belum tersedia di NekoPocket. Periksa nilai posisi dan saldo yang tercatat.':'No allocation is available in NekoPocket yet. Check the recorded holdings and balances.';
  const validTarget=entries.length>0&&!entries.some(([k,v])=>!Object.prototype.hasOwnProperty.call(labels,k)||!Number.isFinite(v)||v<0)&&entries.some(([,v])=>v>0);
  if(req.review&&!validTarget&&eligibleHoldings){
    const values=new Map<string,number>();
    for(const h of eligibleHoldings.inputs){const key=effectiveAssetClass(h.symbol,h.assetClass);values.set(key,(values.get(key)??0)+h.valueBase);}
    const total=[...values.values()].reduce((sum,v)=>sum+v,0);
    const fmt=(v:number)=>formatMoney(v,base,{locale:id?'id-ID':'en-US'});
    return (id?'Alokasi investasi tercatat (belum ada target tersimpan):':'Recorded investment allocation (no saved target is set):')+'\n\n'+
      [...values].map(([key,v])=>'- '+label(key,id)+': **'+fmt(v)+' ('+(v/total*100).toFixed(1)+'%)**').join('\n')+
      '\n\n'+(id?'Atur target alokasi untuk menghitung deposit yang sesuai.':'Set a target strategy before calculating a contribution split.');
  }
  if(!validTarget)return id?'Target alokasi portofoliomu belum lengkap. Pilih strategi atau atur target di Investments → Target Strategy dulu supaya aku bisa membagi deposit berdasarkan portofoliomu.':'Your portfolio allocation target is not set or is incomplete. Choose a strategy or set your targets in Investments → Target Strategy, then I can split the deposit using your own portfolio.';
  if(!eligibleHoldings)return id?'Valuasi posisi portofolio yang memenuhi syarat belum lengkap. Periksa holdings dan nilainya terlebih dahulu; aku tidak akan menebak pembagian deposit.':'The valuation of your eligible holdings is unavailable or incomplete. Review your holdings and values first; I won’t guess a deposit split.';
  const plan=computeAccountAwareDeployment(eligibleHoldings.inputs,Object.fromEntries(entries),amount);
  if(!plan||!Number.isFinite(plan.totalCurrentBase)||!Number.isFinite(plan.totalPostBase))return id?'Rencana deposit belum dapat dihitung.':'The deposit plan could not be calculated.';
  const money=(n:number)=>formatMoney(n,base,{locale:id?'id-ID':'en-US'}),pct=(n:number)=>n.toFixed(1)+'%';
  if(req.review){
    const head=id?'Alokasi investasi tercatat dan target tersimpan:':'Your recorded investment allocation and saved targets:';
    const header=id?'| Posisi | Nilai | Saat ini | Target |':'| Position | Value | Current | Target |';
    const rows=plan.mode==='account'?plan.byAccount.map(a=>`| ${safe(a.accountName)} | ${money(a.currentBase)} | ${pct(a.currentPct)} | ${pct(a.targetPct??0)} |`):plan.buckets.map(b=>`| ${label(b.key,id)} | ${money(b.currentBase)} | ${pct(b.currentPct)} | ${pct(b.targetPct)} |`);
    const extra=id?'Dana darurat tidak dihitung. Saldo menggunakan valuasi yang tersedia di aplikasi, bukan koneksi broker langsung. Beri nominal deposit untuk menghitung rebalancing tanpa menjual.':'Emergency reserves are excluded. Values use the available app valuation, not a live broker connection. Give a total contribution if you want the no-sell rebalancing calculation.';
    const targetWeights=entries.filter(([,w])=>w>0);
    const weightSum=targetWeights.reduce((sum,[,w])=>sum+w,0);
    const targets=targetWeights.map(([key,w])=>label(key,id)+' '+pct(w/weightSum*100)).join(' · ');
    return head+'\n\n'+(id?'Target aset tersimpan: ':'Saved asset targets: ')+targets+'\n\n'+header+'\n| --- | ---: | ---: | ---: |\n'+rows.join('\n')+'\n\n'+(id?'Total investasi: ':'Investment total: ')+'**'+money(plan.totalCurrentBase)+'**. '+extra;
  }
  if(plan.mode==='account'){
    const practical=req.rounding?practicalAllocation(plan.byAccount.map(a=>a.addBase),amount,req.rounding.increment):undefined;
    const deposits=practical?.amounts??rounded(plan.byAccount.map(a=>a.addBase),amount);
    const first=plan.byAccount.findIndex(a=>a.addBase>0);
    const rows=plan.byAccount.map((a,i)=>`| ${safe(a.accountName)} | ${money(a.currentBase)} (${pct(a.currentPct)}) | ${pct(a.targetPct??0)} | **${money(deposits[i])}** | ${pct((a.currentBase+deposits[i])/plan.totalPostBase*100)} |`);
    const exact=rounded(plan.byAccount.map(a=>a.addBase),amount);
    const artifactRows=plan.byAccount.map((a,i)=>{
      const shares=allocatedShares(a.items.map(h=>h.addBase),exact[i]);
      const cryptoItems=a.items.filter(h=>h.bucketKey==='crypto');
      const crypto=cryptoItems.length?a.items.reduce((s,h,j)=>s+(h.bucketKey==='crypto'?shares[j]:0),0):null;
      const bitcoin=cryptoItems.length&&a.items.every(it=>it.bucketKey==='crypto'&&/^(?:BTC|BITCOIN)(?:[-/ ]?(?:MYR|USD|USDT|USDC|IDR|SGD|EUR))?$/i.test(it.symbol.trim()))?crypto:null;
      return {name:safe(a.accountName),deposit:exact[i],crypto,bitcoin};
    });
    onArtifact?.({version:1,currency:base,total:amount,rows:artifactRows});
    let bitcoin=0,crypto=0,hasBitcoin=false,hasCrypto=false;
    plan.byAccount.forEach((a,i)=>{
      const shares=allocatedShares(a.items.map(h=>h.addBase),deposits[i]);
      a.items.forEach((h,j)=>{
        if(h.bucketKey==='crypto'){
          hasCrypto=true;crypto+=shares[j];
          if(a.items.every(it=>it.bucketKey==='crypto'&&/^(?:BTC|BITCOIN)(?:[-/ ]?(?:MYR|USD|USDT|USDC|IDR|SGD|EUR))?$/i.test(it.symbol.trim()))){hasBitcoin=true;bitcoin+=shares[j];}
        }
      });
    });
    onBudget({currency:base,bitcoin:hasBitcoin?bitcoin:null,crypto:hasCrypto?crypto:null});
    if(req.refinement)return conciseAllocation(req,amount,base,plan.byAccount.map((a,i)=>({name:safe(a.accountName),deposit:deposits[i],original:req.rounding?exact[i]:undefined})),practical?.step,practical?.remainder);
    const reason=req.explain?(id?'Alasan pembagian ini: deposit diprioritaskan ke platform yang di bawah target, tanpa menjual aset.\n\n':'The split directs new money toward platforms below their target weights, without selling holdings.\n\n'):'';
    return reason+(first>=0?(id?`Alokasi deposit ${money(amount)} berdasarkan saldo platform yang tercatat:`:`Your ${money(amount)} contribution using recorded platform balances:`):'')+
      '\n\n'+(id?'| Platform | Saat ini | Target | Deposit | Setelah |':'| Platform | Current | Target | Deposit | After |')+'\n| --- | ---: | ---: | ---: | ---: |\n'+rows.join('\n')+
      `\n| **Total** | ${money(plan.totalCurrentBase)} | 100% | **${money(amount)}** | 100% |`+
      '\n\n'+(id?`Nilai investasi tercatat: **${money(plan.totalCurrentBase)}**. Portofolio kelolaan dihitung sebagai satu tujuan deposit; pembagian internal hanya estimasi, bukan instruksi pembelian per aset. Dana darurat tidak dihitung. Nilai dapat berasal dari laporan, input manual, atau estimasi pasar. Tidak ada transaksi yang dilakukan.`:`Recorded investment value: **${money(plan.totalCurrentBase)}**. A managed portfolio is one deposit destination; its internal allocation is an estimate, not individual orders. Emergency reserves are excluded. Balances may be statement, manual or market estimates. No transactions are placed.`)+fxNote+contributionNote;
  }
  const practical=req.rounding?practicalAllocation(plan.buckets.map(b=>b.addBase),amount,req.rounding.increment):undefined;
  const deposits=practical?.amounts??rounded(plan.buckets.map(b=>b.addBase),amount);
  const name=chosen==='custom'||!chosen?(id?'Target pribadi':'Your custom targets'):strategy?.name??(id?'Target tersimpan':'Saved targets');
  const ranked=plan.buckets.map((b,i)=>({b,deposit:deposits[i]})).filter(x=>x.deposit>0).sort((x,y)=>y.deposit-x.deposit);
  const leading=ranked[0];
  const above=plan.buckets.filter(b=>b.currentPct-b.targetPct>=.5).sort((a,b)=>(b.currentPct-b.targetPct)-(a.currentPct-a.targetPct))[0];
  const drift=leading?leading.b.targetPct-leading.b.currentPct:0;
  let reply=leading?(id?`Aku akan prioritaskan **${label(leading.b.key,id)} (${money(leading.deposit)})** dari deposit ${money(amount)}.`:`I’d prioritize **${label(leading.b.key,id)} (${money(leading.deposit)})** from your ${money(amount)} deposit.`):(id?'Mari sesuaikan deposit dengan target yang kamu pilih.':'Let’s align your deposit with the targets you’ve selected.');
  if(req.explain)reply=(id?'Alasannya: ':'The key reason: ')+reply;
  reply+='\n\n'+(id?`Portofolio investasi yang tercatat saat ini sekitar **${money(plan.totalCurrentBase)}**. Aku memakai ${name} yang kamu pilih.`:`Your recorded investment portfolio is **${money(plan.totalCurrentBase)}**. I’m using ${name}, not a generic allocation.`);
  if(leading&&drift>=.5)reply+=' '+(id?`${label(leading.b.key,id)} saat ini ${pct(leading.b.currentPct)}, di bawah target ${pct(leading.b.targetPct)}. Menambah bagian itu membantu mengurangi selisih tanpa menjual aset.`:`${label(leading.b.key,id)} is currently ${pct(leading.b.currentPct)} versus a ${pct(leading.b.targetPct)} target. Adding there helps close that gap without selling anything.`);
  if(above)reply+=' '+(id?`${label(above.key,id)} sudah di atas target (${pct(above.currentPct)} vs ${pct(above.targetPct)}), jadi tidak perlu menambah secara proporsional.`:`${label(above.key,id)} is already above target (${pct(above.currentPct)} vs ${pct(above.targetPct)}), so a proportional deposit would preserve that overweight.`);
  if(monthly)reply+=' '+(id?'Ini simulasi untuk satu deposit bulanan; hitung ulang bulan berikutnya saat nilai berubah.':'This is one monthly contribution; recalculate next month as holdings change.');
  reply+=fxNote+'\n\n'+(id?'| Aset | Saat ini | Target | Deposit | Setelah |':'| Asset | Current | Target | Deposit | After |')+'\n| --- | ---: | ---: | ---: | ---: |\n';
  reply+=plan.buckets.map((b,i)=>`| ${label(b.key,id)} | ${pct(b.currentPct)} | ${pct(b.targetPct)} | ${money(deposits[i])} | ${pct((b.currentBase+deposits[i])/plan.totalPostBase*100)} |`).join('\n');
  const outside=Math.max(0,plan.totalCurrentBase-plan.buckets.reduce((s,b)=>s+b.currentBase,0));
  if(outside>.01)reply+=`\n| ${id?'Di luar target':'Outside target'} | ${pct(outside/plan.totalCurrentBase*100)} | 0.0% | ${money(0)} | ${pct(outside/plan.totalPostBase*100)} |`;
  reply+=`\n| **Total** | 100% | 100% | **${money(amount)}** | 100% |\n\n`;
  const rows:string[]=[];
  // Reuse rounded holding allocations from the same plan displayed in chat.
  // A generic crypto bucket must never be presented as a Bitcoin allocation.
  const exact=rounded(plan.buckets.map(b=>b.addBase),amount);
  onArtifact?.({version:1,currency:base,total:amount,rows:plan.buckets.map((b,i)=>{
    const shares=allocatedShares(b.holdings.map(h=>h.addBase),exact[i]);
    const eligible=b.holdings.map((h,j)=>({h,j})).filter(({h})=>h.assetClass==='crypto'&&/^(?:BTC|BITCOIN)(?:[-/ ]?(?:MYR|USD|USDT|USDC|IDR|SGD|EUR))?$/i.test(h.symbol.trim()));
    return {name:label(b.key,id),deposit:exact[i],crypto:b.key==='crypto'?exact[i]:null,bitcoin:eligible.length?eligible.reduce((s,{j})=>s+shares[j],0):null};
  })});
  let bitcoin=0,hasBitcoin=false,crypto=0,hasCrypto=false;
  plan.buckets.forEach((b,i)=>{
   if(b.key==='crypto'){hasCrypto=true;crypto+=deposits[i];}
   if(!b.holdings.length)return;
   const values=allocatedShares(b.holdings.map(h=>h.addBase),deposits[i]);
   b.holdings.forEach((h,j)=>{
    if(h.assetClass==='crypto'&&/^(?:BTC|BITCOIN)(?:[-/ ]?(?:MYR|USD|USDT|USDC|IDR|SGD|EUR))?$/i.test(h.symbol.trim())){
     hasBitcoin=true;bitcoin+=values[j];
    }
   });
  });
  onBudget({currency:base,bitcoin:hasBitcoin?bitcoin:null,crypto:hasCrypto?crypto:null});
  plan.buckets.forEach((b,i)=>{
    if(deposits[i]<=0)return;
    if(!b.holdings.length){rows.push(id?`- ${label(b.key,id)}: **${money(deposits[i])}** belum punya posisi tercatat; pilih aset yang sesuai target.`:`- ${label(b.key,id)}: **${money(deposits[i])}** has no recorded matching holding; choose an appropriate asset before depositing.`);return;}
    const values=allocatedShares(b.holdings.map(h=>h.addBase),deposits[i]);
    b.holdings.forEach((h,j)=>{if(values[j]>0)rows.push(`- ${h.symbol||label(b.key,id)} (${h.accountName||(id?'akun':'account')}): **${money(values[j])}**`);});
  });
  if(req.refinement)return conciseAllocation(req,amount,base,plan.buckets.map((b,i)=>({name:label(b.key,id),deposit:deposits[i],original:req.rounding?exact[i]:undefined})),practical?.step,practical?.remainder);
  if(rows.length)reply+=(id?'**Rencana distribusi ke posisi yang tercatat**':'**Suggested distribution to your recorded holdings**')+'\n\n'+rows.join('\n')+'\n\n';
  reply+=id?'Ini simulasi berdasarkan target yang kamu pilih, tanpa jual aset, dan tidak melakukan transaksi. Dana darurat dan akun sub-view tidak dihitung.':'This is a simulation using your selected targets, without selling assets or placing trades. Emergency reserves and duplicate sub-views are excluded.';
  if(eligibleHoldings.stale||eligibleHoldings.statement)reply+=id?' Sebagian valuasi merupakan nilai terakhir atau estimasi posisi, bukan saldo broker live.':' Some valuations use last-known or estimated holding values, not fresh broker balances.';
  return reply+contributionNote;
}
