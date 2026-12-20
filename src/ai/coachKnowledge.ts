/** Editorial summaries of primary sources. No scraping, full book text, or provider calls. */
const SOURCES = [
  { id: 'buffett', title: 'Warren Buffett · Berkshire shareholder letter (2013)', url: 'https://www.berkshirehathaway.com/letters/2013ltr.pdf#page=19', principle: 'Keep costs low and think long term. His 90/10 trustee example was specific to his instructions, not a universal allocation.' },
  { id: 'munger', title: 'Charlie Munger · Poor Charlie’s Almanack (Stripe Press)', url: 'https://stripe.press/poor-charlies-almanack/teaser', principle: 'Use more than one lens to evaluate a decision. Check what could go wrong and what evidence could change your mind.' },
  { id: 'graham', title: 'Benjamin Graham · The Intelligent Investor (HarperCollins)', url: 'https://officialharpercollins.shop/products/the-intelligent-investor-3rd-ed-benjamin-grahamjason-zweig', principle: 'A margin of safety means leaving room for mistakes in your estimates. It does not prevent losses.' },
  { id: 'bogle', title: 'John C. Bogle · The Little Book of Common Sense Investing (Wiley)', url: 'https://www.wiley.com/en-sg/the-little-book-of-common-sense-investing-the-only-way-to-guarantee-your-fair-share-of-stock-market-returns-updated-and-revised-p-9781119404514', principle: 'Broad, low-cost index funds can be a simple way to diversify; fees reduce what investors keep. Diversification does not prevent a market loss.' },
  { id: 'sec-crypto', title: 'Investor.gov · Digital Finance Investor Bulletin', url: 'https://www.investor.gov/introduction-investing/general-resources/news-alerts/alerts-bulletins/investor-bulletins/technology-and-digital-finance-world-investor-week-2024-investor-bulletin', principle: 'Crypto can lose its entire value and may lack basic investor protections. Do not treat it as an emergency fund.' },
  { id: 'binance', title: 'Binance Academy · What to Know Before Buying Crypto (industry source)', url: 'https://academy.binance.com/en/articles/what-you-should-know-before-buying-cryptocurrencies', principle: 'Volatility and loss are possible; keep bill money and short-term savings separate. This industry material is not an endorsement or a claim by the founder.' },
  { id: 'cfpb-spend', title: 'CFPB · Spending Tracker', url: 'https://www.consumerfinance.gov/archive/blog/track-your-spending-with-this-easy-tool/', principle: 'Review spending by category over a defined period. Use that record to decide what to change rather than assuming which expenses are unnecessary.' },
] as const;
type Source = (typeof SOURCES)[number];
type SourceId = Source['id'];
function source(id: string): Source | undefined {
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

export function splitCoachReading(text: string): { text: string; sources: Source[] } {
  const match = /\n\n\[\[NEKO_READING:([a-z,-]+)\]\]\s*$/.exec(text);
  const sources = match ? [...new Set(match[1].split(','))].slice(0, 3).flatMap(id => source(id) ?? []) : [];
  return { text: text.replace(MARKER, '').trim(), sources };
}
