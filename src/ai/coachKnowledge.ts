/** Editorial summaries of primary sources. No scraping, full book text, or provider calls. */
import { financeKnowledgeSources as SOURCES, type FinanceKnowledgeSource } from '../../supabase/functions/neko-ai/financeKnowledge.mjs';
type Source = FinanceKnowledgeSource;
type SourceId = Source['id'];
export function source(id: string): Source | undefined {
  return SOURCES.find(s => s.id === id);
}
const MARKER = /\[\[NEKO_READING:[^\]\r\n]*\]\]/g;

function spendingCategoryQuestion(text: string): boolean {
  return /(?:categ|cateog|kategori)/i.test(text)
    && /\b(spend(?:ing)?|expenses?|pengeluaran|belanja|transaksi)\b/i.test(text)
    && /\b(better|improve|tips|how|rapi\w*|cara|gimana|bagaimana)\b/i.test(text)
    && !/\b(how much|how many|berapa|edit|move|delete|change|set|reclassify|ubah|pindahkan|hapus)\b/i.test(text);
}

export function spendCategoryHelp(question: string): string | null {
  if (!spendingCategoryQuestion(question)) return null;
  if (/\b(tolong|bisa|pengeluaran|belanja|gimana|bagaimana|aku|saya)\b/i.test(question)) {
    return 'Mulai dari **Other** di Activity. Buka transaksi terbesar dulu, lalu pilih kategori berdasarkan barang atau layanan yang dibeli. Contoh: ongkos Grab masuk Transport, pesanan GrabFood masuk Makanan.\n\nKalau keterangannya cuma nama marketplace atau transfer, cek struk sebelum memilih. Belum ada kategori yang diubah.';
  }
  return 'Start with **Other** in Activity. Open the largest transactions first, and categorize what you bought, not just where you paid. A Grab ride goes under Transport; a GrabFood order goes under Food.\n\nIf a line only says “transfer” or shows a marketplace name, check the receipt before picking a category. No categories were changed.';
}

export function coachReading(question: string): Source[] {
  const ids: SourceId[] = [];
  if (/\b(?:saylor|microstrategy)\b/i.test(question)) ids.push('saylor','sec-crypto');
  if (/\b(?:cz|changpeng zhao)\b/i.test(question)) ids.push('cz','cz-principles','sec-crypto');
  if (/\b(?:armstrong|coinbase)\b/i.test(question)) ids.push('armstrong','sec-crypto');
  if (/\b(?:dalio|all weather|bridgewater)\b/i.test(question)) ids.push('dalio','sec-alloc');
  if (/\b(?:howard marks|oaktree)\b/i.test(question)) ids.push('marks');
  if (/\b(?:bank negara|bnm|malaysia financial consumer)\b/i.test(question)) ids.push('bnm');

  if (/\b(?:crypto|kripto|bitcoin|btc|binance|changpeng zhao)\b/i.test(question)) ids.push('sec-crypto', 'binance');
  if (/\bbogle\b|\bindex (?:funds?|investing)\b|dana indeks|biaya investasi/i.test(question)) ids.push('bogle', 'buffett');
  if (/\bbuffett?\b|berkshire|long.term (?:investment|investing)|investasi jangka panjang/i.test(question)) ids.push('buffett', 'bogle');
  if (/\bmunger\b|poor charlie|mental models?/i.test(question)) ids.push('munger');
  if (/\bgraham\b|intelligen[ct] investor|margin of safety/i.test(question)) ids.push('graham');
  if (spendingCategoryQuestion(question) || /budgeting|anggaran|categor(?:ize|ise) spending/i.test(question)) ids.push('cfpb-spend');
  return [...new Set(ids)].slice(0, 3).flatMap(id => source(id) ?? []);
}

export function readingPrompt(question: string): string {
  const rows = coachReading(question);
  return rows.length > 0
    ? ['VERIFIED READING (general education, not customer data):',
       ...rows.map(row => '- ' + row.title + ': ' + row.principle),
       'Use only ideas relevant to the question. Do not invent quotes, page numbers, titles, or links.'].join('\n')
    : 'No reading was selected for this question. Do not invent a source, quotation or page number.';
}

export function withCoachReading(text: string, question: string): string {
  const clean = text.replace(MARKER, '').trim();
  const ids = coachReading(question).map(row => row.id);
  return clean && ids.length > 0 ? clean + '\n\n[[NEKO_READING:' + ids.join(',') + ']]' : clean;
}

// Only known IDs are rendered as links; never accept a URL from the model.
export function attachCoachReadingIds(text:string,ids:readonly string[]):string{
  const clean=text.replace(MARKER,'').trim();
  const known=[...new Set(ids)].filter(id=>source(id)).slice(0,12);
  return clean&&known.length?clean+'\n\n[[NEKO_READING:'+known.join(',')+']]':clean;
}
export function splitCoachReading(text: string): { text: string; sources: Source[] } {
  const match = /\n\n\[\[NEKO_READING:([a-z,-]+)\]\]\s*$/.exec(text);
  const sources = match ? [...new Set(match[1].split(','))].slice(0, 12).flatMap(id => source(id) ?? []) : [];
  return { text: text.replace(MARKER, '').trim(), sources };
}
