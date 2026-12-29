import { computeCapitalDeployment, type DeploymentHoldingInput } from '../insights/rebalance';
import { FAMED_STRATEGIES } from '../domain/types';
import { formatMoney } from '../domain/enums';
import type { CoachContext } from './coach';

type Turn = {role:string;text:string};
type Request = {amount:number|null;currency:string|null;ambiguous:boolean;monthly:boolean;id:boolean;explain?:boolean};
const isID=(q:string)=>/\b(?:aku|saya|mau|ingin|tolong|berapa|bagaimana|gimana|investasi|setor|alokasi\w*|portofolio|kalau|rupiah|juta|ribu)\b/i.test(q);
const deposit=/\b(?:deposit\w*|invest\w*|top[ -]?up|new money|new capital|add money|dca|setor\w*|modal|investasi|tambah dana|alokasi\w*)\b/i;
const distribute=/\b(?:distribut\w*|split|allocat\w*|rebalanc\w*|divid\w*|where (?:should|can|to)|how (?:should|do|to) (?:i |we )?(?:put|invest)|port[of]olio|portofolio|bagi\w*|alokasi\w*|kemana|ke mana)\b/i;
const personal=/\b(?:i|my|me|aku|saya|gue|gw|kami|mau|ingin|myself)\b/i;
const followup=/^\s*(?:how about|what about|and|instead|kalau|kalo|bagaimana kalau|gimana kalau)?\s*(?:rm|myr|rp|idr|usd|sgd|eur|gbp|aud|jpy)?\s*[\d.,]+\s*(?:k|rb|ribu|jt|juta|million|ringgit|myr|idr|rupiah|usd|sgd)?\s*(?:instead|per month|per bulan|monthly|saja|aja)?[?!.]?\s*$/i;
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
  return {amount:ambiguous?null:amount,currency:matches.length===1?matches[0]:null,ambiguous,monthly:/\b(?:monthly|per month|per bulan|bulanan|tiap bulan)\b/i.test(q),id:isID(q)};
}
function isPlan(q:string):boolean {
  return deposit.test(q)&&distribute.test(q)&&(personal.test(q)||/\b(?:portfolio|portofolio|new capital|new money|deposit|dca|alokasi\w*)\b/i.test(q))&&!/\b(?:how (?:does|do) banks?|how does (?:a|the) bank|what is|what are|what does)\b/i.test(q);
}
const explanation=/^\s*(?:why|why that split|why this allocation|why so|explain(?: why)?|how did you decide|kenapa|kenapa begitu|mengapa|jelaskan|alasannya)(?:[?!.])?\s*$/i;
export function capitalDeploymentRequest(q:string,history:readonly Turn[]=[]):Request|null {
  const input=q.trim();
  if(isPlan(input))return request(input);
  if(!followup.test(input)&&!explanation.test(input))return null;
  let previous:Request|null=null;
  for(const turn of history.filter(t=>t.role==='user').slice(-12)){
    if(isPlan(turn.text)){previous=request(turn.text);continue;}
    if(previous&&followup.test(turn.text)){
      const next=request(turn.text);
      previous={...next,currency:next.currency??previous.currency,id:next.id||previous.id,monthly:next.monthly||previous.monthly};continue;
    }
    if(previous&&explanation.test(turn.text))continue;
    previous=null;
  }
  if(!previous)return null;
  if(explanation.test(input))return {...previous,id:isID(input)||previous.id,explain:true};
  const next=request(input);
  return {...next,currency:next.currency??previous.currency,id:next.id||previous.id,monthly:next.monthly||previous.monthly};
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
export function eligibleInvestmentHoldings(ctx:CoachContext){
  const portfolio=ctx.portfolio,base=ctx.prefs.baseCurrency;
  if(!portfolio||portfolio.baseCurrency!==base||!Array.isArray(portfolio.byAccount))return null;
  const excluded=new Set((ctx.emergency?.items??[]).filter(item=>item.kind==='account'&&item.accountId).map(item=>item.accountId));
  const inputs:DeploymentHoldingInput[]=[];
  let stale=portfolio.staleQuoteCount>0,statement=false;
  const ids=new Set<string>();
  for(const account of ctx.accounts??[]){
    if(account.isSubView||account.accountType==='cash'||excluded.has(account.id))continue;
    const holdings=(ctx.holdings??[]).filter(h=>h.accountId===account.id);
    const current=portfolio.byAccount.find(row=>row.account.id===account.id);
    const value=ctx.valuation?.accounts.find(row=>row.account.id===account.id);
    const overlay=!!value?.statementValuationDate||value?.provenance.source==='broker-statement';
    if(overlay)statement=true;
    if(value?.provenance.stale)stale=true;
    const total=overlay?ctx.baselinePnl?.accounts.find(row=>row.account.id===account.id)?.valueBase:value?.valueBase??current?.valueBase;
    if(!holdings.length){if((total??0)>0)return null;continue;}
    if(!current||!Array.isArray(current.lines))return null;
    const raw:number[]=[];
    for(const h of holdings){
      if(!h.id||ids.has(h.id))return null;
      ids.add(h.id);
      const line=current.lines.find(row=>row.holding.id===h.id);
      if(!line||!line.ok||!Number.isFinite(line.valueBase)||line.valueBase<0)return null;
      raw.push(line.valueBase);
    }
    const sum=raw.reduce((s,v)=>s+v,0);
    if(!Number.isFinite(sum)||!(sum>0)||(overlay&&total==null)||(total!=null&&(!Number.isFinite(total)||total<0)))return null;
    const scale=total!=null&&total>0?total/sum:1;
    holdings.forEach((h,i)=>inputs.push({id:h.id,accountId:account.id,accountName:safe(account.platformName),symbol:safe(h.symbol),assetClass:h.assetClass,valueBase:raw[i]*scale}));
  }
  return inputs.length&&inputs.some(h=>h.valueBase>0)?{inputs,stale,statement}:null;
}
export function answerCapitalDeployment(req:Request,ctx:CoachContext):string{
  const {id,monthly}=req,base=ctx.prefs.baseCurrency;
  if(req.ambiguous)return id?'Nominal atau mata uangnya belum jelas. Sebutkan satu jumlah untuk rencana deposit, misalnya RM 4.000.':'Please specify one deposit amount and currency, for example RM 4,000.';
  if(req.amount===null)return id?'Berapa nominal dana yang ingin kamu investasikan?':'What amount do you want to invest?';
  let amount=req.amount,fxNote='';
  if(req.currency&&req.currency!==base){
    const rate=ctx.fx?.base===base?ctx.fx.rates[req.currency]:undefined;
    if(!rate||!Number.isFinite(rate)||rate<=0)return id?'Kurs ke mata uang dasar portofolio belum tersedia. Masukkan nominal dalam '+base+'.':'The exchange rate to your portfolio currency is unavailable. Enter an amount in '+base+'.';
    amount=Math.round(amount/rate*100)/100;
    fxNote=id?' Konversi memakai estimasi kurs yang tersimpan.':' Converted using the app’s available exchange-rate estimate.';
  }
  if(!Number.isFinite(amount)||amount<.01||amount>1e12)return id?'Nominal tersebut belum bisa dihitung.':'That amount cannot be calculated.';
  const chosen=ctx.prefs.coachStrategy;
  const strategy=chosen&&Object.prototype.hasOwnProperty.call(FAMED_STRATEGIES,chosen)?FAMED_STRATEGIES[chosen as keyof typeof FAMED_STRATEGIES]:undefined;
  const target: Record<string,number>|undefined=chosen==='custom'||!chosen?ctx.prefs.targetAllocation:strategy?.allocation;
  const entries=Object.entries(target??{});
  if(!entries.length||entries.some(([k,v])=>!Object.prototype.hasOwnProperty.call(labels,k)||!Number.isFinite(v)||v<0)||!entries.some(([,v])=>v>0))return id?'Target alokasi portofoliomu belum lengkap. Pilih strategi atau atur target di Investments → Target Strategy dulu supaya aku bisa membagi deposit berdasarkan portofoliomu.':'Your portfolio allocation target is not set or is incomplete. Choose a strategy or set your targets in Investments → Target Strategy, then I can split the deposit using your own portfolio.';
  const eligibleHoldings=eligibleInvestmentHoldings(ctx);
  if(!eligibleHoldings)return id?'Valuasi posisi portofolio yang memenuhi syarat belum lengkap. Periksa holdings dan nilainya terlebih dahulu; aku tidak akan menebak pembagian deposit.':'The valuation of your eligible holdings is unavailable or incomplete. Review your holdings and values first; I won’t guess a deposit split.';
  const plan=computeCapitalDeployment(eligibleHoldings.inputs,Object.fromEntries(entries),amount);
  if(!plan||!Number.isFinite(plan.totalCurrentBase)||!Number.isFinite(plan.totalPostBase))return id?'Rencana deposit belum dapat dihitung.':'The deposit plan could not be calculated.';
  const money=(n:number)=>formatMoney(n,base,{locale:id?'id-ID':'en-US'}),pct=(n:number)=>n.toFixed(1)+'%';
  const deposits=rounded(plan.buckets.map(b=>b.addBase),amount);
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
  reply+=plan.buckets.map((b,i)=>`| ${label(b.key,id)} | ${pct(b.currentPct)} | ${pct(b.targetPct)} | ${money(deposits[i])} | ${pct(b.postPct)} |`).join('\n');
  const outside=Math.max(0,plan.totalCurrentBase-plan.buckets.reduce((s,b)=>s+b.currentBase,0));
  if(outside>.01)reply+=`\n| ${id?'Di luar target':'Outside target'} | ${pct(outside/plan.totalCurrentBase*100)} | 0.0% | ${money(0)} | ${pct(outside/plan.totalPostBase*100)} |`;
  reply+=`\n| **Total** | 100% | 100% | **${money(amount)}** | 100% |\n\n`;
  const rows:string[]=[];
  plan.buckets.forEach((b,i)=>{
    if(deposits[i]<=0)return;
    if(!b.holdings.length){rows.push(id?`- ${label(b.key,id)}: **${money(deposits[i])}** belum punya posisi tercatat; pilih aset yang sesuai target.`:`- ${label(b.key,id)}: **${money(deposits[i])}** has no recorded matching holding; choose an appropriate asset before depositing.`);return;}
    const values=rounded(b.holdings.map(h=>h.addBase),deposits[i]);
    b.holdings.forEach((h,j)=>{if(values[j]>0)rows.push(`- ${h.symbol||label(b.key,id)} (${h.accountName||(id?'akun':'account')}): **${money(values[j])}**`);});
  });
  if(rows.length)reply+=(id?'**Rencana distribusi ke posisi yang tercatat**':'**Suggested distribution to your recorded holdings**')+'\n\n'+rows.join('\n')+'\n\n';
  reply+=id?'Ini simulasi berdasarkan target yang kamu pilih, tanpa jual aset, dan tidak melakukan transaksi. Dana darurat dan akun sub-view tidak dihitung.':'This is a simulation using your selected targets, without selling assets or placing trades. Emergency reserves and duplicate sub-views are excluded.';
  if(eligibleHoldings.stale||eligibleHoldings.statement)reply+=id?' Sebagian valuasi merupakan nilai terakhir atau estimasi posisi, bukan saldo broker live.':' Some valuations use last-known or estimated holding values, not fresh broker balances.';
  return reply;
}
