import {reviewSpending} from './spendingReview';
import {answerLocalSpend} from './localSpend';
import {recordedMonth} from './financeInsights';
import {fireNumber} from '../insights/fire';
import {validNaturalEvidence,naturalFactKey,naturalTasks,type NaturalEvidence} from '../../supabase/functions/neko-ai/naturalFinance.mjs';
import type {FinanceTaskState} from './contextualFinanceAgent';
import type {CoachContext} from './coach';
import type {CapitalAllocationArtifact} from './localCapitalDeployment';
import {buildPrivateFinanceSnapshot} from '../insights/privateFinanceSnapshot';
import {assessPortfolioRisk} from './portfolioResilience';
import {buildMarketInsights} from '../insights/marketInsights';
import {budgetReport} from '../insights/budgets';
import {formatMoney,CURRENCIES} from '../domain/enums';
export type NaturalContextPreference={v:1;subject:string;scope:string;decision:'allow'|'private'};
export function naturalDecisionFor(saved:unknown,subject:string,scope:string):NaturalContextPreference['decision']|null{
 if(!saved||typeof saved!=='object'||Array.isArray(saved)||Object.keys(saved).length!==4||!subject||!scope)return null;
 const value=saved as Partial<NaturalContextPreference>;
 return value.v===1&&value.subject===subject&&value.scope===scope&&(value.decision==='allow'||value.decision==='private')?value.decision:null;
}
export type NaturalConsent={subject:string;scope:string;thread:string;epoch:number};
export function naturalConsentMatches(saved:NaturalConsent|null,current:NaturalConsent):boolean{
 return !!saved&&!!current.subject&&!!current.scope&&saved.subject===current.subject&&saved.scope===current.scope&&saved.thread===current.thread&&saved.epoch===current.epoch;
}
type NaturalProjection=NaturalEvidence & {localNames?:Record<string,string>};
const round=(n:number)=>Math.round(n*100)/100;
const safeLabel=(s:string)=>s.replace(/[\r\n<>|*#\[\]{}]/g,' ').slice(0,80);
export function buildNaturalFinanceEvidence(state:FinanceTaskState,ctx:CoachContext,now:number,artifact?:CapitalAllocationArtifact):NaturalProjection|null{
 const task=state.frame.task;
 if(!naturalTasks.has(task))return null;
 const facts:Record<string,number>={},names:Record<string,string>={};
 const put=(key:string,v:number|null|undefined)=>{if(typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=1e15&&naturalFactKey(key))facts[key]=round(v);};
 let estimated=false,reserveStatus:NaturalEvidence['reserveStatus']='not-requested';
 const portfolio=task.startsWith('portfolio_')||task==='market_insights'||task==='emergency_reserve';
 if(portfolio){
  const s=buildPrivateFinanceSnapshot(ctx,now),a=assessPortfolioRisk(ctx,now),m=buildMarketInsights(ctx,now,{});
  estimated=s.estimated;
  const useInvest=task!=='emergency_reserve';
  const useReserve=task==='emergency_reserve'||state.frame.scope==='combined'||task==='portfolio_recommendations'||task==='portfolio_resilience';
  if(useInvest){
   put('investment_total',s.investments);put('pending_contributions',s.pending);
   if(task!=='portfolio_value')put('investment_pnl',s.pnl);if(task!=='portfolio_value'&&task!=='portfolio_pnl'){if(m.monthLoggedBase>0)put('month_contributions',m.monthLoggedBase);put('reconciliation_review',m.reviewBase);}
   if(a&&task!=='portfolio_value'&&task!=='portfolio_pnl'){
    const p=a.v.inputs.filter(h=>h.isPendingContribution).reduce((n,h)=>n+h.valueBase,0);
    const grouped=new Map<string,number>();
    put('growth_exposure_pct',((a.weights.get('equity')??0)+(a.weights.get('crypto')??0))/a.total*100);
    const shocks:Record<string,number>={equity:30,crypto:60,gold:10,cash:0,pending:0};
    for(const [k,full] of a.rows){
     const v=k==='cash'?Math.max(0,full-p):full;
     if(v<=0)continue;
     grouped.set(k,v);
    }
    if(p>0)grouped.set('pending',p);
    for(const [k,v] of grouped){
     put('exposure_'+k+'_value',v);put('exposure_'+k+'_pct',v/a.total*100);
     if(task==='portfolio_resilience'&&Object.prototype.hasOwnProperty.call(shocks,k)){put('exposure_'+k+'_shock_pct',-shocks[k]);put('exposure_'+k+'_loss',v*shocks[k]/100);}
    }
    const accounts=new Map<string,{name:string;value:number}>();
    for(const h of a.v.inputs){const row=accounts.get(h.accountId)??{name:h.accountName,value:0};row.value+=h.valueBase;accounts.set(h.accountId,row);}
    [...accounts.values()].sort((x,y)=>y.value-x.value).slice(0,16).forEach((r,i)=>{const key='platform_'+(i+1);names[key+'_name']=safeLabel(r.name);put(key+'_value',r.value);put(key+'_pct',r.value/a.total*100);});
    for(const t of s.targets){put('target_'+t.key+'_actual_pct',t.actualPct);put('target_'+t.key+'_desired_pct',t.targetPct);put('target_'+t.key+'_gap_pct',t.actualPct-t.targetPct);}
    if(task==='portfolio_resilience'&&!a.weights.has('other')){put('scenario_loss',a.loss);put('scenario_loss_pct',a.loss/a.total*100);put('scenario_post_value',a.total-a.loss);}
   }
  }
  if(useReserve){
   reserveStatus=s.reserveStatus;
   if(s.reserve){
    const r=s.reserve;
    put('reserve_total',r.reserve);put('reserve_liquid',r.liquidValue);put('reserve_invested',r.investedValue);if(r.targetSource!=='zero-spend'&&r.target>0){put('reserve_target',r.target);put('reserve_target_multiple',r.reserve/r.target);}put('reserve_monthly_spend',r.monthlySpend>0?r.monthlySpend:null);put('reserve_months',r.coverageMonths);
    put('liquid_months',r.monthlySpend>0?r.liquidValue/r.monthlySpend:null);
    if(state.frame.scope==='combined'&&s.combined!==null&&s.investments!==null){
     put('combined_total',s.combined);if(s.combined>0){put('investment_share_pct',s.investments/s.combined*100);put('reserve_share_pct',r.reserve/s.combined*100);}
     if(facts.scenario_loss!==undefined&&s.combined>0){put('combined_scenario_loss_pct',facts.scenario_loss/s.combined*100);put('combined_scenario_post_value',s.combined-facts.scenario_loss);}
    }
   }
  }
 }else if(task==='capital_distribution'||task==='capital_refine'){
  if(!artifact||artifact.rows.length>16||artifact.currency!==ctx.prefs.baseCurrency)return null;
  put('capital_total',artifact.total);artifact.rows.forEach((r,i)=>{const key='destination_'+(i+1);names[key+'_name']=safeLabel(r.name);put(key+'_deposit',r.deposit);put(key+'_bitcoin',r.bitcoin);put(key+'_crypto',r.crypto);});
 }else if(task==='debt'){
  const rows=(ctx.liabilities??[]).filter(r=>Number.isFinite(r.balance)&&r.balance>=0);
  if(rows.length){put('debt_total',rows.reduce((s,r)=>s+r.balance,0));put('debt_count',rows.length);}
 }else if(task==='net_worth'){
  const row=(ctx.netWorthHistory??[]).filter(r=>Number.isFinite(r.at)&&r.at<=now&&Number.isFinite(r.net)).sort((a,b)=>b.at-a.at)[0];
  if(row){put('net_worth',row.net);put('net_worth_timestamp',row.at);}
 }else if(task==='budget'){
  const rows=budgetReport(ctx.budgets??[],ctx.expenses.filter(r=>r.baseCurrency===ctx.prefs.baseCurrency&&r.timestamp<=now),now).filter(r=>Number.isFinite(r.cap)&&Number.isFinite(r.spent)&&r.cap>0).slice(0,8);
  rows.forEach((r,i)=>{const key='budget_'+(i+1);names[key+'_name']=safeLabel(r.category);put(key+'_spent',r.spent);put(key+'_cap',r.cap);});
 }else if(task==='goals'){
  (ctx.goals??[]).filter(r=>Number.isFinite(r.funded)&&r.funded>=0&&Number.isFinite(r.target)&&r.target>0).slice(0,8).forEach((r,i)=>{const key='goal_'+(i+1);names[key+'_name']=safeLabel(r.name);put(key+'_funded',r.funded);put(key+'_target',r.target);});
 }else if(task==='spend_review'){
  const report=reviewSpending(ctx,now,state.frame.period);
  if(!report)return null;
  for(const [k,v] of Object.entries(report.facts))put(k,v);
  report.budgets.forEach((r,i)=>{const key='budget_'+(i+1);names[key+'_name']=safeLabel(r.name);put(key+'_spent',r.spent);put(key+'_cap',r.cap);put(key+'_pct',r.spent/r.cap*100);});
 }else if(task==='spend_total'||task==='spend_lowest_day'||task==='spend_highest_day'){
  if(state.frame.period==='unsupported')return null;
  const period={current:'',all:'',today:' today',yesterday:' yesterday',this_month:' this month',last_month:' last month'}[state.frame.period];
  const q=task==='spend_total'?'How much was my total spending?':task==='spend_lowest_day'?'What was my lowest daily spending?':'What was my highest daily spending?';
  answerLocalSpend(q+period,ctx.expenses,ctx.prefs.baseCurrency,now,f=>{
   put('spend_total',f.amount);put('spend_count',f.count);put('spend_excluded',f.excluded);put('spend_day',f.day);put('spend_ties',f.ties);
  });
 }else if(task==='cashflow'||task==='retirement'){
  const r=recordedMonth(ctx,now);
  if(task==='cashflow'&&r.incomeCount&&r.spendCount){put('cashflow_income',r.income);put('cashflow_spend',r.spend);put('cashflow_surplus',r.income-r.spend);put('cashflow_savings_pct',(r.income-r.spend)/r.income*100);put('spend_excluded',r.omitted);}
  if(task==='retirement'&&r.spendCount&&!r.omitted){put('cashflow_spend',r.spend);for(const rate of [3,4,5]){put('retirement_target_'+rate,fireNumber(r.spend*12,rate));put('withdrawal_'+rate+'_pct',rate);}}
 }else return null; // Raw activity search is deliberately kept local.
 if(state.years)put('years_to_goal',state.years);
 const result=validNaturalEvidence({v:1,frame:state.frame,currency:ctx.prefs.baseCurrency,goal:state.goal??null,reserveStatus,estimated,facts});
 return result?{...result,...(Object.keys(names).length?{localNames:names}:{})}:null;
}
export function transportNaturalEvidence(projected:NaturalProjection):NaturalEvidence|null{
 const {localNames:_,...rest}=projected;return validNaturalEvidence(rest);
}
export function renderNaturalFinanceReply(raw:unknown,e:NaturalProjection,question?:string):string|null{
 if(typeof raw!=='string'||!raw.trim()||raw.length>8000||/NEKO_|\[ACTION:|<\/?(?:script|iframe|img)|https?:\/\//i.test(raw))return null;
 // Do not let a provider drift into an unrelated writing system. Locally inserted labels are unaffected.
 if(question&&/[A-Za-z]/.test(question)&&!/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(question)&&/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(raw))return null;
 if(/\b(?:I|we)\s+(?:just\s+)?(?:bought|sold|transferred|executed|placed|submitted|recorded|deleted|paid)\b/i.test(raw))return null;
 // Rehydrate facts locally; accept rounded, already-verified raw values too.
 // A compliant LLM need not rigidly format the answer just to repeat a number.
 if(e.facts.investment_total!==undefined&&e.frame.task.startsWith('portfolio_')&&/\b(?:share|tell me|provide|list|describe)\b[^.!?\n]{0,85}\b(?:your (?:current |existing |investment )?(?:portfolio|holdings|asset (?:mix|types)|allocation)|what (?:assets|investments) you (?:hold|own))\b/i.test(raw))return null;
 const cleaned=raw.replace(/(\[\[[a-z0-9_-]+_pct\]\])\s*%/gi,'$1')
  .replace(/\b(?:MYR|RM|USD|SGD|IDR|EUR|GBP|JPY|AUD|Rp)\s*(\[\[[a-z0-9_-]+\]\])/gi,'$1');
 let valid=true,grounded=false;const masked=cleaned.replace(/\[\[([a-z0-9_-]+)\]\]/gi,(_,k)=>{if(Object.prototype.hasOwnProperty.call(e.facts,k)){grounded=true;return 'FACT';}if(Object.prototype.hasOwnProperty.call(e.localNames??{},k))return 'FACT';valid=false;return '';});
 if(!valid||/\[\[|\]\]/.test(masked))return null;
 if(e.reserveStatus==='not-requested'&&/\b(?:no (?:separate )?emergency (?:reserve|fund) (?:is |has been )?(?:recorded|available)|(?:emergency (?:reserve|fund) (?:is )?(?:not recorded|absent))|belum ada dana darurat|dana darurat (?:belum|tidak) tercatat)\b/i.test(masked))return null;
 const num=(value:string)=>{
  const sign=/^[-−]/.test(value)?-1:1,plain=value.replace(/^[+−-]/,'');
  const comma=plain.lastIndexOf(','),dot=plain.lastIndexOf('.');
  let norm=plain;
  if(comma>=0&&dot>=0){const dec=comma>dot?',':'.';norm=plain.replace(dec===','?/\./g:/,/g,'').replace(',','.');}
  else if(comma>=0||dot>=0){const sep=comma>=0?',':'.',parts=plain.split(sep);norm=parts.length>1&&parts.slice(1).every(p=>p.length===3)?parts.join(''):plain.replace(',','.');}
  const n=Number(norm);return {n:sign*n,dec:Math.max(0,norm.includes('.')?norm.length-norm.lastIndexOf('.')-1:0)};
 };
 const percentFacts=Object.entries(e.facts).filter(([key])=>key.endsWith('_pct')).map(([,n])=>n);
 const amountFacts=Object.entries(e.facts).filter(([k])=>!/(?:_pct|_count|_months|_timestamp|_day|_days|_elapsed|_ties|_multiple)$/.test(k)&&!['years_to_goal','spend_excluded'].includes(k)).map(([,n])=>n);
 const matches=(value:string,values:number[],scale=1,absolute=false)=>{
  const {n,dec}=num(value);if(!Number.isFinite(n))return false;
  const tolerance=Math.max(.005,scale*.5*10**(-dec));
  const ok=values.some(v=>Math.abs((absolute?Math.abs(v):v)-(absolute?Math.abs(n*scale):n*scale))<=tolerance+1e-8);if(ok)grounded=true;return ok;
 };
 const currencyMatches=(c:string)=>{const code=c.toUpperCase();return code===e.currency||code==='RM'&&e.currency==='MYR'||code==='RINGGIT'&&e.currency==='MYR'||['RP','RUPIAH'].includes(code)&&e.currency==='IDR'||code==='$'&&e.currency==='USD'||code==='€'&&e.currency==='EUR'||code==='£'&&e.currency==='GBP'||code==='¥'&&e.currency==='JPY';};
 const currencyCodes=CURRENCIES.map(c=>c.code).join('|');
 const foreignMoney=new RegExp(String.raw`(?:\b(${currencyCodes}|RMB)\s*[+−-]?\d|[+−-]?\d[\d,.]*\s*(${currencyCodes}|RMB|yuan|元)\b)`,'gi');
 for(const m of masked.matchAll(foreignMoney)){const label=(m[1]??m[2]).toUpperCase();if(label!==e.currency&&!(e.currency==='CNY'&&['RMB','YUAN','元'].includes(label)))return null;}
 for(const m of masked.matchAll(/(?:\b(MYR|RM|USD|SGD|IDR|EUR|GBP|JPY|AUD|Rp)|([$€£¥]))\s*([+−-]?\d[\d,.]*\d|[+−-]?\d)(?:\s*([kKmM])\b)?/gi)){if(!currencyMatches(m[1]??m[2])||!matches(m[3],amountFacts,m[4]?.toLowerCase()==='k'?1000:m[4]?.toLowerCase()==='m'?1e6:1))return null;}
 for(const m of masked.matchAll(/([+−-]?\d[\d,.]*\d|[+−-]?\d)\s*(MYR|RM|USD|SGD|IDR|EUR|GBP|JPY|AUD|ringgit|rupiah)\b/gi)){if(!currencyMatches(m[2])||!matches(m[1],amountFacts))return null;}
 for(const m of masked.matchAll(/([+−-]?\d[\d,.]*\d|[+−-]?\d)\s*(?:%|percentage[ -]points?|pp\b)/gi)){if(!matches(m[1],percentFacts,1,true))return null;}
 if(((e.frame.task==='portfolio_recommendations'&&e.facts.investment_total!==undefined)||(e.frame.task==='spend_review'&&e.facts.spend_total!==undefined))&&!grounded)return null;
 // Validate money columns even when the LLM omits the currency in each cell.
 let monetaryColumns:number[]=[];
 for(const line of masked.split('\n')){
  if(!line.trim().startsWith('|')){monetaryColumns=[];continue;}
  const cells=line.trim().replace(/^\||\|$/g,'').split('|').map(v=>v.trim().replace(/\*\*/g,''));
  if(cells.some(c=>/\b(?:value|deposit|balance|amount|nominal|nilai|saldo|setoran)\b/i.test(c)))monetaryColumns=cells.flatMap((c,i)=>/\b(?:value|deposit|balance|amount|nominal|nilai|saldo|setoran)\b/i.test(c)?[i]:[]);
  else for(const i of monetaryColumns){const cell=cells[i];if(cell&&/^[+−-]?\d[\d,.]*$/.test(cell)&&!matches(cell,amountFacts))return null;}
 }
 const rendered=cleaned.trim().replace(/\[\[([a-z0-9_-]+)\]\]/gi,(_,k)=>{
  if(Object.prototype.hasOwnProperty.call(e.localNames??{},k))return e.localNames![k];
  const n=e.facts[k];
  if(k.endsWith('_pct'))return n.toLocaleString('en-US',{maximumFractionDigits:2})+'%';
  if(k.endsWith('_multiple')||k.endsWith('_months')||k.endsWith('_count')||k==='spend_days_elapsed'||k==='spend_month_days'||k==='years_to_goal'||k==='spend_excluded'||k==='spend_ties')return String(n);
  if(k==='net_worth_timestamp'||k==='spend_day')return new Date(n).toISOString().slice(0,10);
  return formatMoney(n,e.currency,{locale:'en-US'});
 });
 return rendered.replace(/\b(Platform|Destination|Budget|Goal)\s+([1-9]|1[0-6])\b/gi,(label,kind,n)=>e.localNames?.[kind.toLowerCase()+'_'+n+'_name']??label);
}
