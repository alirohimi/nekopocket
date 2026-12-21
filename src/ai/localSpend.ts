import { formatMoney } from '../domain/enums';
import type { Expense } from '../domain/types';

const spend = /\b(?:expenses?|pengeluaran|belanja|spend(?:ing)?|spent)\b/;
const ranked = /\b(?:highest|largest|biggest|most|terbesar|tertinggi|terbanyak|paling (?:banyak|besar|tinggi))\b/;
const daily = /\b(?:daily|harian|sehari|per hari|satu hari|one day|single day|per day|in a day|which day|hari apa)\b/;
const totals = /\b(?:total|how much|berapa)\b/;
const self = /\b(?:my|i|saya|aku|gue|gw)\b/;
const recommendation = /\b(?:should|sebaiknya|ideal|maksimal|insight|forecast|prediksi|boleh|recommend(?:ation)?|advice|saran|anggaran|budget)\b/;
const asDate = (d: Date, offset = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset).getTime();

export function localSpendIntent(question: string) {
  const q = question.toLowerCase();
  if (!spend.test(q) || !self.test(q) || recommendation.test(q)) return null;
  if (ranked.test(q) && daily.test(q)) return 'peak';
  if (totals.test(q) && !ranked.test(q) &&
    !/\b(?:per day|daily|harian|rata-rata|average|estimated|pattern|categories|kategori|at|merchant|invest(?:ment|asi)?)\b/.test(q)) return 'total';
  return null;
}

export function answerLocalSpend(question: string, rows: readonly Expense[], currency: string, now: number): string | null {
  const intent = localSpendIntent(question);
  if (!intent) return null;
  const q = question.toLowerCase();
  const id = /\b(?:saya|aku|gue|gw|berapa|pengeluaran|terbesar)\b/.test(q);
  const locale = id ? 'id-ID' : 'en-US';
  const d = new Date(now);
  const month = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  let end = now;
  let start = -Infinity;
  let range = id ? 'sepanjang riwayat tercatat' : 'across your recorded history';

  if (/\b(hari ini|today)\b/.test(q)) {
    start = asDate(d); range = id ? 'hari ini' : 'today';
  } else if (/\b(kemarin|yesterday)\b/.test(q)) {
    start = asDate(d, -1); end = asDate(d) - 1; range = id ? 'kemarin' : 'yesterday';
  } else if (/\b(bulan ini|this month)\b/.test(q)) {
    start = month; range = id ? 'bulan ini' : 'this month';
  } else if (/\b(bulan lalu|last month)\b/.test(q)) {
    start = new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime(); end = month - 1; range = id ? 'bulan lalu' : 'last month';
  } else if (/\d|\b(?:week|minggu|bulan|month|quarter|kuartal|tahun|year|since|sejak|between|antara|before|sebelum|after|sesudah|on monday|jumat|january|february|march|april|may|june|july|august|september|october|november|december|januari|februari|maret|mei|juni|juli|agustus|oktober|desember)\b/.test(q)) {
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
  if (!count) return (id ? `Belum ada pengeluaran yang bisa dihitung ${range}.` : `No spending I could total ${range}.`) + note;
  const money = (units: number) => formatMoney(units / scale, currency, { locale, decimals: digits });
  if (intent === 'total') return (id ? `Total pengeluaran tercatat ${range}: **${money(total)}** dari ${count} transaksi.`
    : `Total recorded spending ${range}: **${money(total)}** across ${count} transaction${count === 1 ? '' : 's'}.`) + note;
  const sorted = [...days.entries()].sort(([da,a],[db,b]) => b.units - a.units || db - da);
  const [day, peak] = sorted[0];
  const when = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(day);
  const tie = sorted.filter(([, item]) => item.units === peak.units).length;
  const tied = tie > 1 ? id ? ` Ada ${tie} hari dengan total yang sama; ini tanggal yang terbaru.`
    : ` ${tie} days tied; this is the most recent.` : '';
  return (id ? `Pengeluaran harian tertinggi yang tercatat ${range}: **${money(peak.units)}** pada **${when}**, dari ${peak.count} transaksi.`
    : `Your highest recorded daily spend ${range} was **${money(peak.units)}** on **${when}**, across ${peak.count} transaction${peak.count === 1 ? '' : 's'}.`) + tied + note;
}
