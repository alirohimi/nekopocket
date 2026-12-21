import { formatMoney } from '../domain/enums';
import type { AssetClass } from '../domain/types';
import type { CoachContext } from './coach';
import { answerLocalSpend, localSpendIntent, resolveSpendFollowup } from './localSpend';

const classes: Record<AssetClass,[string,string]> = {
  cash:['Kas','Cash'], mmf:['Pasar uang','Money market'], gold:['Emas','Gold'], crypto:['Kripto','Crypto'],
  etf:['ETF','ETFs'], 'equity-local':['Saham lokal','Local equities'], 'equity-us':['Saham AS','US equities'],
};

export function localVaultIntent(question: string) {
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
  if (/\b(?:total utang|total hutang|total debt|how much debt|utang saya|hutang saya)\b/.test(q)) return 'debts';
  if (/\b(?:savings goals|target tabungan|tujuan tabungan)\b/.test(q) &&
      /\b(?:progress|status|how much|berapa|progres|total)\b/.test(q)) return 'goals';
  return null;
}

export function answerVaultQuestion(question: string, data: CoachContext, now: number, history: readonly {role:string;text:string}[] = []): string | null {
  const followup = resolveSpendFollowup(question, history);
  if (followup?.clarify) return followup.clarify;
  if (followup?.question) return answerLocalSpend(followup.question, data.expenses, data.prefs.baseCurrency, now);
  const intent = localVaultIntent(question);
  if (!intent) return null;
  const currency=data.prefs.baseCurrency;
  if (intent === 'spending') return answerLocalSpend(question,data.expenses,currency,now);
  const id = /\b(?:saya|aku|gue|gw|berapa|portofolio)\b/i.test(question);
  const locale = id ? 'id-ID' : 'en-US';
  const money = (amount: number) => formatMoney(amount,currency,{locale});
  if (intent === 'portfolio') {
    const value = data.valuation?.totalValueBase ??
      (data.portfolio?.baseCurrency === currency ? data.portfolio.totalValueBase : undefined);
    return value != null && Number.isFinite(value)
      ? id ? `Nilai portofolio yang ditampilkan di NekoPocket: **${money(value)}**. Ini mengikuti valuasi yang tersedia di aplikasi, bukan saldo baru dari broker.`
        : `The portfolio value shown in NekoPocket is **${money(value)}**. This uses the app’s available valuation, not a fresh broker balance.`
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
  if (call.name !== 'read_vault_fact' || !call.args || typeof call.args !== 'object' || Array.isArray(call.args) ||
      Object.keys(call.args).length !== 2 || !hasOwn(call.args,'metric') || !hasOwn(call.args,'period')) return null;
  const { metric, period } = call.args as { metric: unknown; period: unknown };
  if (typeof metric !== 'string' || typeof period !== 'string') return null;
  const id = /\b(?:saya|aku|gue|gw|berapa|kapan|hari|kemarin|pengeluaran|tabungan|portofolio|utang)\b/i.test(question);
  const templates = {
    highest_daily_spend: ['Berapa pengeluaran terbesar saya dalam sehari?', 'What was my highest daily spending?'],
    total_spend: ['Berapa total pengeluaran saya?', 'How much was my total spending?'],
    portfolio_value: ['Berapa nilai portofolio saya?', 'What is my portfolio worth?'],
    portfolio_allocation: ['Berapa alokasi portofolio saya?', 'What is my portfolio allocation?'],
    recorded_debt: ['Berapa total utang saya?', 'How much debt do I have?'],
    savings_goals: ['Berapa progres target tabungan saya?', 'What is my savings goals progress?'],
  } as const;
  const periods = {all:'',today:' today',yesterday:' yesterday',this_month:' this month',last_month:' last month',unsupported:''} as const;
  if (!hasOwn(templates,metric) || !hasOwn(periods,period)) return null;
  const isSpend = metric === 'total_spend' || metric === 'highest_daily_spend';
  if (!isSpend && period !== 'all' && period !== 'unsupported') return null;
  if (period === 'unsupported') return id?'Aku belum bisa menghitung periode atau filter itu di chat.':'I can’t calculate that period or filter in chat yet.';
  return answerVaultQuestion(templates[metric as keyof typeof templates][id ? 0 : 1]+periods[period as keyof typeof periods],data,now);
}
