import {boundedCoachHistory} from './privateThread';
import { formatMoney } from '../domain/enums';
import type { Expense } from '../domain/types';

const spend = /\b(?:expenses?|pengeluaran|belanja|spend(?:ing)?|spent)\b/;
const ranked = /\b(?:highest|largest|biggest|most|terbesar|tertinggi|terbanyak|paling (?:banyak|besar|tinggi|boros))\b/;
const lowest = /\b(?:lowest|smallest|least|minimal|terkecil|terendah|tersedikit|paling (?:dikit|sedikit|kecil|rendah|hemat))\b/;
const daily = /\b(?:daily|harian|sehari|per hari|satu hari|one day|single day|per day|in a day|which day|hari apa|hari mana)\b/;
const totals = /\b(?:total|how much|berapa)\b/;
const self = /\b(?:my|i|saya|aku|gue|gw)\b/;
const recommendation = /\b(?:should|sebaiknya|ideal|maksimal|insight|forecast|prediksi|boleh|recommend(?:ation)?|advice|saran|anggaran|budget)\b/;
const asDate = (d: Date, offset = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset).getTime();

function normalizeExpenseShorthand(question: string): string {
  const q = question.toLowerCase();
  if (!/\b(?:exp|e[\s.\-]+x[\s.\-]+p)\b/.test(q) ||
      !self.test(q) || /\b(?:game|gaming|xp farming|level up|experience points?)\b/.test(q)) return q;
  if (!/\b(?:check|cek|review|lihat|show|berapa|how much|total|terbesar|terkecil)\b/.test(q)) return q;
  const id = /\b(?:saya|aku|gue|gw|cek|berapa|lihat)\b/.test(q);
  const normalized=q.replace(/\b(?:exp|e[\s.\-]+x[\s.\-]+p)\b/g,id?'pengeluaran':'expenses');
  return /\b(?:check|cek|review|lihat|show)\b/.test(q) && !ranked.test(q) && !lowest.test(q)
    ? 'total '+normalized+(spendPeriod(q)==='all' && !/\b(?:all time|semua periode|sepanjang riwayat)\b/.test(q) ? ' this month' : '')
    : normalized;
}

export function localSpendIntent(question: string) {
  const q = normalizeExpenseShorthand(question);
  const colloquialDay = /\bhari (?:apa|mana)\b/.test(q) && /\bpaling (?:boros|hemat)\b/.test(q);
  if ((!spend.test(q) || !self.test(q)) && !colloquialDay) return null;
  if (recommendation.test(q)) return null;
  if (daily.test(q) && !(ranked.test(q) && lowest.test(q))) {
    if (lowest.test(q)) return 'low';
    if (ranked.test(q)) return 'peak';
  }
  if (totals.test(q) && !ranked.test(q) && !lowest.test(q) &&
    !/\b(?:per day|daily|harian|rata-rata|average|estimated|pattern|categories|kategori|at|merchant|invest(?:ment|asi)?)\b/.test(q)) return 'total';
  return null;
}

export type LocalSpendFacts={amount:number|null;count:number;excluded:number;day?:number;ties?:number};
export function answerLocalSpend(question: string, rows: readonly Expense[], currency: string, now: number, onFacts?:(f:LocalSpendFacts)=>void): string | null {
  const intent = localSpendIntent(question);
  if (!intent) return null;
  const q = normalizeExpenseShorthand(question);
  const id = /\b(?:saya|aku|gue|gw|berapa|pengeluaran|terbesar|paling|hari)\b/.test(q);
  const locale = id ? 'id-ID' : 'en-US';
  const d = new Date(now);
  const month = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  let end = now;
  let start = -Infinity;
  let range = id ? 'sepanjang riwayat tercatat' : 'across your recorded history';

  switch (spendPeriod(q)) {
    case 'today':
      start = asDate(d); range = id ? 'hari ini' : 'today'; break;
    case 'yesterday':
      start = asDate(d, -1); end = asDate(d) - 1; range = id ? 'kemarin' : 'yesterday'; break;
    case 'thisMonth':
      start = month; range = id ? 'bulan ini' : 'this month'; break;
    case 'lastMonth':
      start = new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime(); end = month - 1; range = id ? 'bulan lalu' : 'last month'; break;
    case 'unsupported':
      return id ? 'Aku belum bisa menghitung periode itu di chat. Coba tanya untuk hari ini, kemarin, bulan ini, atau bulan lalu.'
        : 'I can’t calculate that period in chat yet. Try today, yesterday, this month, or last month.';
  }

  const days = new Map<number, { units: number; count: number }>();
  const digits = /^(JPY|KRW|VND)$/.test(currency) ? 0 : 2;
  const scale = 10 ** digits;
  let total = 0, count = 0, excluded = 0;
  for (const row of rows) {
    if (!Number.isFinite(row.timestamp) || row.timestamp < start || row.timestamp > end ||
        /^(income|transfer|refund|credit card repayment|own account transfer)$/i.test(row.category.trim())) continue;
    const amount = row.baseCurrency === currency ? row.baseAmount : row.originalCurrency === currency ? row.originalAmount : null;
    if (amount == null || !Number.isFinite(amount)) { excluded++; continue; }
    const units = Math.round(amount * scale);
    if (units <= 0) continue;
    if (!Number.isSafeInteger(units) || !Number.isSafeInteger(total + units)) { excluded++; continue; }
    const day = asDate(new Date(row.timestamp));
    const bucket = days.get(day) ?? { units: 0, count: 0 };
    bucket.units += units;
    bucket.count++;
    days.set(day, bucket);
    total += units;
    count++;
  }
  const note = excluded > 0
    ? id ? ` ${excluded} transaksi tidak ikut dihitung karena tidak punya nominal yang bisa dipakai dalam ${currency}.`
      : ` ${excluded} transaction${excluded === 1 ? '' : 's'} not included because no usable amount was available in ${currency}.`
    : '';
  if (!count) onFacts?.({amount:null,count:0,excluded});
  if (!count) return (id ? `Belum ada pengeluaran yang bisa dihitung ${range}.` : `No spending I could total ${range}.`) + note;
  const money = (units: number) => formatMoney(units / scale, currency, { locale, decimals: digits });
  if (intent === 'total') onFacts?.({amount:total/scale,count,excluded});
  if (intent === 'total') return (id ? `Total pengeluaran tercatat ${range}: **${money(total)}** dari ${count} transaksi.`
    : `Total recorded spending ${range}: **${money(total)}** across ${count} transaction${count === 1 ? '' : 's'}.`) + note;
  const sorted = [...days.entries()].sort(([da,a],[db,b]) => (intent === 'low' ? a.units - b.units : b.units - a.units) || db - da);
  const [day, peak] = sorted[0];
  const when = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(day);
  const tie = sorted.filter(([, item]) => item.units === peak.units).length;
  onFacts?.({amount:peak.units/scale,count:peak.count,excluded,day,ties:tie});
  const tied = tie > 1 ? id ? ` Ada ${tie} hari dengan total yang sama; ini tanggal yang terbaru.`
    : ` ${tie} days tied; this is the most recent.` : '';
  if (intent === 'low') return (id
    ? `Pengeluaran harian terendah ${range}: **${money(peak.units)}** pada **${when}**, dari ${peak.count} transaksi. Hanya hari yang ada transaksi pengeluaran yang dihitung.`
    : `Your lowest recorded daily spend ${range} was **${money(peak.units)}** on **${when}**, across ${peak.count} transaction${peak.count === 1 ? '' : 's'}. Only days with recorded spending are counted.`) + tied + note;
  return (id ? `Pengeluaran harian tertinggi yang tercatat ${range}: **${money(peak.units)}** pada **${when}**, dari ${peak.count} transaksi.`
    : `Your highest recorded daily spend ${range} was **${money(peak.units)}** on **${when}**, across ${peak.count} transaction${peak.count === 1 ? '' : 's'}.`) + tied + note;
}

const periodLexicon = [
  ['today', /\b(?:hari ini|today)\b/, 'hari ini', 'today'],
  ['yesterday', /\b(?:kemarin|yesterday)\b/, 'kemarin', 'yesterday'],
  ['thisMonth', /\b(?:bulan ini|this month)\b/, 'bulan ini', 'this month'],
  ['lastMonth', /\b(?:bulan lalu|last month)\b/, 'bulan lalu', 'last month'],
  ['all', /\b(?:semua periode|sepanjang riwayat|all time)\b/, '', ''],
] as const;
type SpendPeriod = typeof periodLexicon[number][0] | 'unsupported';
function spendPeriod(q: string): SpendPeriod {
  const hits = periodLexicon.filter(([, pattern]) => pattern.test(q));
  if (hits.length > 1) return 'unsupported';
  const remaining = hits.length ? q.replace(hits[0][1], '') : q;
  if (/\d|\b(?:week|minggu|bulan|month|quarter|kuartal|tahun|year|since|sejak|between|antara|before|sebelum|after|sesudah|monday|tuesday|wednesday|thursday|friday|saturday|sunday|senin|selasa|rabu|kamis|jumat|sabtu|minggu|january|february|march|april|may|june|july|august|september|october|november|december|januari|februari|maret|mei|juni|juli|agustus|oktober|desember)\b/.test(remaining)) return 'unsupported';
  return hits[0]?.[0] ?? 'all';
}

type Turn = { role: string; text: string };
const rankShort = /^(?:(?:kalau|kalo|yang|dan|and|what about|how about|the)\s+)*(paling (?:dikit|sedikit|kecil|rendah|hemat|besar|banyak|tinggi|boros)|terkecil|terendah|tersedikit|terbesar|tertinggi|terbanyak|highest|lowest|largest|biggest|smallest|most|least)(?:\s+nya)?$/;
const periodShort = /^(?:(?:kalau|kalo|dan|and|what about|how about|untuk|for)\s+)*$/;
function shortSpendFollowup(question: string): {mode:'low'|'peak'|null;period?:Exclude<SpendPeriod,'unsupported'>;id:boolean} | null {
  const q = question.trim().toLowerCase().replace(/[?!.,]+$/, '').trim();
  if (!q || q.length > 75) return null;
  const periods = periodLexicon.filter(([, pattern]) => pattern.test(q));
  if (periods.length > 1) return null;
  const x = periods[0];
  const rest = (x ? q.replace(x[1], '') : q).trim();
  const rank = rankShort.exec(rest)?.[1];
  if (!rank && !(x && periodShort.test(rest))) return null;
  const mode: 'low' | 'peak' | null = rank ? (lowest.test(rank) ? 'low' : 'peak') : null;
  return { mode, period: x?.[0],
    id: /\b(?:kalau|kalo|yang|dan|paling|terkecil|terendah|tersedikit|terbesar|tertinggi|terbanyak|bulan|hari|kemarin)\b/.test(q) };
}

export function resolveSpendFollowup(question: string, history: readonly Turn[]) {
  const current = shortSpendFollowup(question);
  if (!current) return null;
  const prior = boundedCoachHistory(history).filter(turn => turn.role === 'user').reverse();
  let mode = current.mode;
  let period: SpendPeriod | undefined = current.period;
  for (const turn of prior) {
    const previous = shortSpendFollowup(turn.text);
    if (previous) {
      mode ??= previous.mode;
      period ??= previous.period;
      continue;
    }
    const base = localSpendIntent(turn.text);
    if (!base || (base === 'total' && mode)) break;
    const language = current.id || /\b(?:saya|berapa|pengeluaran|paling|harian)\b/i.test(turn.text);
    const resolved = mode ?? base;
    const target = period ?? spendPeriod(normalizeExpenseShorthand(turn.text));
    if (target === 'unsupported') return { clarify: language ? 'Periode sebelumnya belum bisa dihitung. Coba sebut hari ini, kemarin, bulan ini, atau bulan lalu.' : 'I can’t calculate the previous period. Try today, yesterday, this month, or last month.' };
    const variants = language
      ? { peak: 'Berapa pengeluaran harian terbesar saya?', low: 'Berapa pengeluaran harian terkecil saya?', total: 'Berapa total pengeluaran saya?' }
      : { peak: 'What was my highest daily spending?', low: 'What was my lowest daily spending?', total: 'What was my total spending?' };
    const suffix = periodLexicon.find(([key])=>key === target)?.[language ? 2 : 3] ?? '';
    return { question: (variants[resolved] + ' ' + suffix).trim() };
  }
  if (!current.mode) return null;
  return { clarify: current.id ? 'Maksudnya pengeluaran harian? Sebutkan pengeluaran terendah atau tertinggi dan periodenya.' :
    'Do you mean daily spending? Ask for your lowest or highest spending day and the period.' };
}
