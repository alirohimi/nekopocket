import {spendingReviewPeriod,renderSpendingReview} from './spendingReview';
import {buildMarketInsights,renderMarketInsights,isMarketInsightsQuestion} from '../insights/marketInsights';
import {getMarketInsightsEvidence} from '../insights/marketEvidence';
import {resolvePrivatePortfolioReview,resolvePortfolioReviewFrame} from './portfolioReviewContext';
import {portfolioResilience,portfolioRecommendations,portfolioOverview} from './portfolioResilience';
import { capitalDeploymentRequest, answerCapitalDeployment, type CapitalAllocationArtifact } from './localCapitalDeployment';
import { isVaultHealthQuestion, vaultHealthAnswer } from './vaultHealth';
import { budgetReport } from '../insights/budgets';
import { computeEmergency } from '../insights/emergency';
import { activitySearchRequest, renderActivitySearch } from './vaultActivitySearch';
import { formatMoney } from '../domain/enums';
import type { AssetClass } from '../domain/types';
import type { CoachContext } from './coach';
import { answerLocalSpend, localSpendIntent, resolveSpendFollowup } from './localSpend';

const classes: Record<AssetClass,[string,string]> = {
  cash:['Kas','Cash'], mmf:['Pasar uang','Money market'], gold:['Emas','Gold'], crypto:['Kripto','Crypto'],
  etf:['ETF','ETFs'], 'equity-local':['Saham lokal','Local equities'], 'equity-us':['Saham AS','US equities'],
};

export function localVaultIntent(question: string, history: readonly {role:string;text:string}[] = []) {
  if (isMarketInsightsQuestion(question,history)) return 'marketInsights';
  const review=resolvePrivatePortfolioReview(question,history);
  if (review==='resilience') return 'resilience';
  if (review==='overview') return 'portfolioOverview';
  if (capitalDeploymentRequest(question,history)) return 'capitalDeployment';
  if (isVaultHealthQuestion(question)) return 'health';
  if (activitySearchRequest(question)) return 'activitySearch';
  if(spendingReviewPeriod(question))return 'spendingReview';
  const spend = localSpendIntent(question);
  if (spend) return 'spending';
  const q = question.trim().toLowerCase();
  if (!/\b(?:my|i|saya|aku|gue|gw)\b/.test(q) ||
      /\b(?:should|sebaiknya|sell|jual|beli|buy|recommend|saran|apakah|forecast|prediksi|compare|versus|pnl|return|profit|performance|screenshot|yesterday|kemarin|last|bulan|month|tahun|year|minggu|week)\b/.test(q) ||
      /\d/.test(q)) return null;
  if (/\b(?:portfolio|portofolio|portofolionya)\b/.test(q)) {
    if (/\b(?:allocation|allocated|alokasi|komposisi|breakdown|mix)\b/.test(q)) return 'allocation';
    if (/\b(?:worth|value|nilai|berapa|total)\b/.test(q)) return 'portfolio';
  }
  if (/\b(?:net worth|kekayaan bersih|aset bersih)\b/.test(q)) return 'netWorth';
  if (/\b(?:status anggaran|progres anggaran|sisa anggaran|budget progress|budget status|budget left)\b/.test(q)) return 'budget';
  if (/\b(?:dana darurat|emergency fund|emergency reserve)\b/.test(q) &&
      /\b(?:berapa|saldo|nilai|total|how much|balance|amount)\b/.test(q)) return 'emergency';
  if (/\b(?:total utang|total hutang|total debt|how much debt|utang saya|hutang saya)\b/.test(q)) return 'debts';
  if (/\b(?:savings goals|target tabungan|tujuan tabungan)\b/.test(q) &&
      /\b(?:progress|status|how much|berapa|progres|total)\b/.test(q)) return 'goals';
  return null;
}

export function answerVaultQuestion(question: string, data: CoachContext, now: number, history: readonly {role:string;text:string;source?:string;capitalArtifact?:unknown}[] = [], onCapitalArtifact?:(a:CapitalAllocationArtifact)=>void): string | null {
  if(isMarketInsightsQuestion(question,history)){
    const id=/\b(?:aku|saya|pasar|portofolio|gimana)\b/i.test(question);
    if(!data.marketInsightsEnabled)return id?'Market Insights masih dalam owner pilot.':'Market Insights is currently in owner pilot.';
    const pub=getMarketInsightsEvidence();
    return renderMarketInsights(buildMarketInsights(data,now,pub.series,pub),id?'id':'en');
  }
  const frame=resolvePortfolioReviewFrame(question,history);
  if(frame?.response==='recommendations')return portfolioRecommendations(data,frame,now);
  if(frame?.purpose==='resilience')return portfolioResilience(data,frame.language==='id',now);
  if(frame?.purpose==='overview')return portfolioOverview(data,frame.language==='id',now);
  const capital=capitalDeploymentRequest(question,history);
  if (capital) return answerCapitalDeployment(capital,data,onCapitalArtifact);
  const search=activitySearchRequest(question);
  if (search) return renderActivitySearch(search.query,search.period,question,data.expenses,now);
  const followup = resolveSpendFollowup(question, history);
  if (followup?.clarify) return followup.clarify;
  if (followup?.question) return answerLocalSpend(followup.question, data.expenses, data.prefs.baseCurrency, now);
  const intent = localVaultIntent(question);
  if (!intent) return null;
  if (intent==='health') return vaultHealthAnswer(question,data,now);
  const currency=data.prefs.baseCurrency;
  if (intent === 'spendingReview') return renderSpendingReview(data,now,spendingReviewPeriod(question)!,/\b(?:bulan|pengeluaran|belanja|aku|saya)\b/i.test(question)?'id':'en');
  if (intent === 'spending') return answerLocalSpend(question,data.expenses,currency,now);
  const id = /\b(?:saya|aku|gue|gw|berapa|portofolio)\b/i.test(question);
  const locale = id ? 'id-ID' : 'en-US';
  const money = (amount: number) => formatMoney(amount,currency,{locale});
  if (intent === 'portfolio') {
    const value = data.valuation?.totalValueBase ??
      (data.portfolio?.baseCurrency === currency ? data.portfolio.totalValueBase : undefined);
    const rows=data.valuation?.accounts.filter(a=>!a.account.isSubView)??[];
    const pending=rows.reduce((s,a)=>s+(a.contributionReconciliation?.pendingBase??0),0),review=rows.reduce((s,a)=>s+(a.contributionReconciliation?.reviewBase??0),0);
    const note=(pending>0?(id?` Termasuk kontribusi ${money(pending)} sebagai estimasi kas yang belum cocok dengan saldo broker.`:` Includes ${money(pending)} of unreconciled contributions as estimated cash.`):'')+(review>0?(id?` Kontribusi ${money(review)} masih perlu rekonsiliasi; P/L belum dapat dipastikan.`:` ${money(review)} of contributions still needs reconciliation; P/L is not verified.`):'');
    return value != null && Number.isFinite(value)
      ? (id ? `Nilai portofolio yang ditampilkan di NekoPocket: **${money(value)}**. Ini mengikuti valuasi yang tersedia di aplikasi, bukan saldo baru dari broker.`
        : `The portfolio value shown in NekoPocket is **${money(value)}**. This uses the app’s available valuation, not a fresh broker balance.`)+note
      : id ? 'Nilai portofolio belum tersedia di NekoPocket.' : 'No portfolio value is available in NekoPocket yet.';
  }
  if (intent === 'allocation') {
    const rows=(data.portfolio?.baseCurrency === currency ? data.portfolio.byAssetClass : [])?.filter(row=>Number.isFinite(row.pct) && row.pct>0)??[];
    if (!rows.length) return id ? 'Alokasi portofolio belum tersedia di NekoPocket.' : 'No allocation is available in NekoPocket yet.';
    const pct=new Intl.NumberFormat(locale,{maximumFractionDigits:1});
    return (id?'Alokasi dari posisi yang bisa dinilai di NekoPocket:':'Allocation from holdings NekoPocket could value:')+
      '\n\n'+rows.map(row=>`- ${classes[row.assetClass]?.[id?0:1]??row.assetClass}: **${pct.format(row.pct)}%**`).join('\n');
  }
  if (intent === 'debts') {
    const debts=(data.liabilities??[]).filter(row=>Number.isFinite(row.balance)&&row.balance>=0);
    if (!debts.length) return id?'Belum ada utang yang tercatat di NekoPocket.':'No debts are recorded in NekoPocket.';
    const total=debts.reduce((sum,row)=>sum+row.balance,0);
    if (!Number.isFinite(total)) return id?'Total utang belum bisa dihitung.':'The debt total could not be calculated.';
    return id ? `Sisa pokok utang yang tercatat: **${money(total)}** dari ${debts.length} catatan.`
      : `Total outstanding principal recorded in NekoPocket: **${money(total)}** across ${debts.length} records.`;
  }
  if (intent === 'netWorth') {
    const point=(data.netWorthHistory??[]).reduce<{at:number;net:number}|null>((best,p)=>
      Number.isFinite(p.at)&&p.at<=now&&Number.isFinite(p.net)&&(!best||p.at>best.at)?p:best,null);
    if(!point)return id?'Belum ada snapshot kekayaan bersih yang tercatat.':'No net worth snapshot has been recorded yet.';
    const when=new Intl.DateTimeFormat(locale,{day:'numeric',month:'short',year:'numeric'}).format(point.at);
    return id?`Kekayaan bersih di snapshot NekoPocket pada ${when}: **${money(point.net)}**.`
      :`Net worth in the NekoPocket snapshot dated ${when}: **${money(point.net)}**.`;
  }
  if (intent === 'budget') {
    const comparable=data.expenses.filter(row=>row.baseCurrency===currency&&row.timestamp<=now);
    const omitted=data.expenses.some(row=>row.baseCurrency!==currency&&row.timestamp<=now&&row.timestamp>=now-30*86_400_000);
    const budgets=budgetReport(data.budgets??[],comparable,now).filter(row=>Number.isFinite(row.cap)&&Number.isFinite(row.spent)&&row.cap>0);
    if(!budgets.length)return id?'Belum ada anggaran kategori yang tercatat.':'No category budgets are recorded.';
    const head=id?'Anggaran per kategori, berdasarkan pengeluaran 30 hari terakhir:':'Category budgets based on the last 30 days of spending:';
    return head+'\n\n'+budgets.slice(0,8).map(row=>`- ${row.category.replace(/[\r\n*#<>]/g,' ').slice(0,70)}: **${money(row.spent)} / ${money(row.cap)}**`).join('\n')+
      (budgets.length>8?(id?'\n\nMenampilkan 8 kategori pertama.':'\n\nShowing the first 8 categories.'):'')+
      (omitted?(id?'\n\nTransaksi dengan mata uang dasar lain belum dihitung.':'\n\nTransactions with a different base currency were not counted.'):'');
  }
  if(intent==='emergency'){
    if(!data.emergency?.items.length)return id?'Belum ada dana darurat yang tercatat.':'No emergency reserve is recorded.';
    const emergency=computeEmergency({emergency:data.emergency,expenses:data.expenses,accounts:data.accounts,portfolio:data.portfolio,fx:data.fx??null,base:currency,now});
    if(!Number.isFinite(emergency.reserve)||emergency.lines.some(line=>(line.kind==='account'&&!line.live)||(line.kind==='manual'&&line.valueLocal>0&&line.valueBase<=0)))return id?'Sebagian nilai dana darurat belum tersedia. Aku tidak bisa memastikan totalnya.':'Some emergency reserve values are unavailable. I can’t confirm the full total.';
    return id?`Dana darurat yang tercatat di NekoPocket: **${money(emergency.reserve)}**.`
      :`Your emergency reserve recorded in NekoPocket is **${money(emergency.reserve)}**.`;
  }
  const goals=(data.goals??[]).filter(row=>Number.isFinite(row.funded)&&row.funded>=0&&Number.isFinite(row.target)&&row.target>0);
  if (!goals.length) return id?'Belum ada target tabungan yang bisa ditampilkan.':'No savings goals are available yet.';
  // User labels remain inside the encrypted vault; do not interpret them as instructions.
  return (id?'Progres target tabungan di NekoPocket:':'Recorded savings goal progress:')+'\n\n'+goals.slice(0,8)
    .map((row,i)=>`- ${row.name.replace(/[\r\n]/g,' ').slice(0,90)||`#${i+1}`}: **${money(row.funded)} / ${money(row.target)}**`).join('\n')+
    (goals.length>8 ? (id ? '\n\nMenampilkan 8 target pertama.' : '\n\nShowing the first 8 goals.') : '');
}

const hasOwn = (obj: object, key: string) => Object.prototype.hasOwnProperty.call(obj, key);

/** Accept only the tool contract, never a customer ID, path, SQL, or raw code.
 *  The renderer receives only the current unlocked vault and returns local text. */
export function answerVaultTool(lookup: unknown, question: string, data: CoachContext, now: number): string | null {
  if (!lookup || typeof lookup !== 'object' || Object.keys(lookup).length !== 2 ||
      !hasOwn(lookup, 'name') || !hasOwn(lookup, 'args')) return null;
  const call = lookup as { name?: unknown; args?: unknown };
  if (!call.args || typeof call.args !== 'object' || Array.isArray(call.args) ||
      Object.keys(call.args).length !== 2 || !hasOwn(call.args,'period')) return null;
  if(call.name==='search_vault_activity' && hasOwn(call.args,'query')){
    const {query,period}=call.args as {query:unknown;period:unknown};
    return renderActivitySearch(query,period,question,data.expenses,now);
  }
  if(call.name!=='read_vault_fact'||!hasOwn(call.args,'metric'))return null;
  const { metric, period } = call.args as { metric: unknown; period: unknown };
  if (typeof metric !== 'string' || typeof period !== 'string') return null;
  const id = /\b(?:saya|aku|gue|gw|berapa|kapan|hari|kemarin|pengeluaran|tabungan|portofolio|utang)\b/i.test(question);
  const templates = {
    lowest_daily_spend: ['Berapa pengeluaran harian terkecil saya?', 'What was my lowest daily spending?'],
    highest_daily_spend: ['Berapa pengeluaran terbesar saya dalam sehari?', 'What was my highest daily spending?'],
    total_spend: ['Berapa total pengeluaran saya?', 'How much was my total spending?'],
    portfolio_value: ['Berapa nilai portofolio saya?', 'What is my portfolio worth?'],
    portfolio_allocation: ['Berapa alokasi portofolio saya?', 'What is my portfolio allocation?'],
    recorded_debt: ['Berapa total utang saya?', 'How much debt do I have?'],
    net_worth: ['Berapa kekayaan bersih saya?', 'What is my net worth?'],
    budget_progress: ['Berapa status anggaran saya?', 'What is my budget status?'],
    emergency_reserve: ['Berapa dana darurat saya?', 'How much is my emergency reserve?'],
    savings_goals: ['Berapa progres target tabungan saya?', 'What is my savings goals progress?'],
  } as const;
  const periods = {all:'',today:' today',yesterday:' yesterday',this_month:' this month',last_month:' last month',unsupported:''} as const;
  if (!hasOwn(templates,metric) || !hasOwn(periods,period)) return null;
  const isSpend = ['total_spend','highest_daily_spend','lowest_daily_spend'].includes(metric);
  if (!isSpend && period !== 'all' && period !== 'unsupported') return null;
  if (period === 'unsupported') return id?'Aku belum bisa menghitung periode atau filter itu di chat.':'I can’t calculate that period or filter in chat yet.';
  return answerVaultQuestion(templates[metric as keyof typeof templates][id ? 0 : 1]+periods[period as keyof typeof periods],data,now);
}
