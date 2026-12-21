import { formatMoney } from '../domain/enums';
import type { AssetClass } from '../domain/types';
import type { CoachContext } from './coach';
import { answerLocalSpend, localSpendIntent } from './localSpend';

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

export function answerVaultQuestion(question: string, data: CoachContext, now: number): string | null {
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
