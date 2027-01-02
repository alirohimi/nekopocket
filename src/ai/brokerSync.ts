// ============================================================================
// OmniFlow — AI Vision Broker / StashAway Screenshot Sync (ai/brokerSync.ts).
//
// Sends a screenshot from StashAway / Moomoo / HATA / broker app to the active
// vision-capable LLM (Gemini / adaCode / OpenAI) and extracts per-account
// Current Value, Profit/Loss, Annual Yield (% p.a.), and Currency so the
// user can calibrate & sync all accounts in one tap without typing manually.
// ============================================================================

import { callLLM, type LLMConfig } from './categorize';
import { baseCoin } from '../services/marketData';
import { ASSET_CLASSES, type HoldingPatch, type ProposedHolding } from './actions';
import type { AssetClass, InvestmentHolding } from '../domain/types';

export interface ParsedBrokerAccountRow {
  matchedAccountId: string | null;
  matchedAccountName: string;
  extractedName: string;
  currentValueBase: number;
  pnlBase: number | null;
  annualYieldPct: number | null;
  currency: string;
}

const STOP_WORDS = new Set(['months', 'month', 'emergency', 'funds', 'fund', 'account', 'portfolio', 'portofolio', 'stashaway']);

function scoreNameMatch(extracted: string, candidate: string): number {
  const a = extracted.toLowerCase().trim();
  const b = candidate.toLowerCase().trim();
  if (!a || !b) return 0;
  if (a === b) return 100;
  if (b.includes(a) || a.includes(b)) return 80;
  const tokA = a.split(/[^a-z0-9]+/).filter((t) => t.length >= 2);
  const tokB = b.split(/[^a-z0-9]+/).filter((t) => t.length >= 2);
  let score = 0;
  for (const t of tokA) {
    if (tokB.includes(t)) score += STOP_WORDS.has(t) ? 5 : 25;
  }
  // Special domain hints for common StashAway nicknames
  if ((a.includes('3.40') || a.includes('simple')) && b.includes('simple')) score += 40;
  if ((a.includes('usd') && a.includes('cash')) && (b.includes('usd') && b.includes('yield'))) score += 45;
  if ((a.includes('monthly')) && (b.includes('monthly'))) score += 45;
  if (a.includes('4') && b.includes('simple')) score += 15;
  if (a.includes('2') && b.includes('usd')) score += 15;
  return score;
}

export function matchBrokerAccount<T extends { id: string; platformName: string }>(
  extractedName: string,
  accounts: T[],
): T | null {
  let best: T | null = null;
  let bestScore = 0;
  for (const acc of accounts) {
    const s = scoreNameMatch(extractedName, acc.platformName);
    if (s > bestScore) {
      bestScore = s;
      best = acc;
    }
  }
  return bestScore >= 20 ? best : null;
}

const normalizeAccountName = (name: string) => name.toLowerCase()
  .replace(/\bstahsaway\b/g, 'stashaway')
  .replace(/\bportfolio\b|\bportofolio\b/g, 'portfolio')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

function matchScreenshotAccount(
  label: string,
  subtitle: string,
  accounts: Array<{ id: string; platformName: string }>,
) {
  const name = normalizeAccountName(label);
  if (!name) return null;
  const candidates = accounts.map((account) => ({ account, name: normalizeAccountName(account.platformName) }));
  const exact = candidates.filter((candidate) =>
    candidate.name === name || candidate.name.replace(/^stashaway /, '') === name,
  );
  if (exact.length) return exact.length === 1 ? exact[0].account : null;

  // StashAway truncates the end of custom names on mobile. Preserve the
  // leading duration so the 2- and 4-month emergency funds stay distinct.
  const fundLabel = name.match(/^(?:stashaway )?(\d+) months? emergency funds?\b/);
  if (fundLabel) {
    const duration = fundLabel[1];
    const sameFund = candidates.filter((candidate) =>
      candidate.name.match(/\b(\d+) months? emergency funds?\b/)?.[1] === duration,
    );
    if (sameFund.length) return sameFund.length === 1 ? sameFund[0].account : null;

    const cardText = `${name} ${normalizeAccountName(subtitle)}`;
    const simple = /\bsimple\b|\bearning \d/.test(cardText);
    const usd = /\busd cash yield\b/.test(cardText);
    const product = usd || (!simple && duration === '2') ? 'usd cash yield'
      : simple || duration === '4' ? 'simple' : null;
    if (!product) return null;
    const aliases = candidates.filter((candidate) =>
      candidate.name === `stashaway ${product}` || candidate.name.startsWith(`stashaway ${product} `),
    );
    return aliases.length === 1 ? aliases[0].account : null;
  }

  // Permit a visible multiword label at a word boundary, including one
  // truncated on screen. A generic word like "Cash" needs an exact name.
  if (!name.includes(' ')) return null;
  const prefixes = candidates.filter((candidate) => candidate.name
    .replace(/^stashaway /, '').startsWith(`${name.replace(/^stashaway /, '')} `));
  return prefixes.length === 1 ? prefixes[0].account : null;
}

/**
 * Conservative on-device OCR for broker balances. Only an exact known
 * account label (or its unambiguous StashAway alias) and one explicitly
 * denominated unsigned balance on the same line or immediately following
 * "Balance" line are accepted. Never infer P&L, currency or holdings.
 */
export function parseBrokerOcrText(text: string, accounts: Array<{id:string;platformName:string}>): ParsedBrokerAccountRow[] {
  if (text.length > 50000) return [];
  const lines = text.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
  const amount = /^(RM|MYR|USD|SGD|EUR|GBP|JPY|AUD|CAD|HKD|CNY|IDR|THB|PHP|VND|INR|KRW|CHF)\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)$/i;
  const combined = /^(.+?)\s+((?:RM|MYR|USD|SGD|EUR|GBP|JPY|AUD|CAD|HKD|CNY|IDR|THB|PHP|VND|INR|KRW|CHF)\s*\d.*)$/i;
  const rows: ParsedBrokerAccountRow[] = [];
  for (let i=0;i<lines.length;i++) {
    const pair=combined.exec(lines[i]);
    const name=(pair?.[1]??lines[i]).trim();
    const key=normalizeAccountName(name);
    if(!key||/^(?:total|overall|grand total)\b/.test(key))continue;
    const matches=accounts.filter(a=>{
      const candidate=normalizeAccountName(a.platformName);
      return candidate===key||candidate.replace(/^stashaway /,'')===key;
    });
    if(matches.length!==1)continue;
    // Explicit "Balance" is needed on the next line; arbitrary adjacent
    // numbers could instead describe a deposit, yield or P&L.
    const raw=pair?.[2]??/^Balance\s*:?\s+(.+)$/i.exec(lines[i+1]??'')?.[1];
    const match=raw&&amount.exec(raw.trim());
    if(!match)continue;
    const value=Number(match[2].replace(/,/g,''));
    if(!Number.isFinite(value)||value<=0||value>1e12)continue;
    const cur=match[1].toUpperCase();
    rows.push({matchedAccountId:matches[0].id,matchedAccountName:matches[0].platformName,extractedName:name,
      currentValueBase:value,pnlBase:null,annualYieldPct:null,currency:cur==='RM'?'MYR':cur});
    if(!pair)i++;
  }
  const counts=new Map<string,number>();
  for(const row of rows)counts.set(row.matchedAccountId!,1+(counts.get(row.matchedAccountId!)??0));
  return rows.map(row=>counts.get(row.matchedAccountId!)!>1?{...row,matchedAccountId:null,matchedAccountName:row.extractedName}:row);
}

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  const m = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return m ? m[1].trim() : trimmed;
}

export async function parseBrokerScreenshot(
  cfg: LLMConfig,
  imageDataUrl: string,
  accounts: Array<{ id: string; platformName: string }>,
  baseCurrency: string,
): Promise<ParsedBrokerAccountRow[]> {
  const sys =
    'You extract structured portfolio balances from brokerage app screenshots (e.g. StashAway, HATA, IBKR). Return strict JSON only.';
  const prompt = [
    `Extract every portfolio/account card visible in this screenshot. Base display currency is ${baseCurrency}.`,
    'Return ONLY JSON matching this exact shape:',
    '{"accounts":[{"accountName":"exact label on screen","subtitle":"text underneath the label on that same card","currentValueBase":47171.40,"pnlBase":-2151.99,"annualYieldPct":3.40,"currency":"MYR"}]}',
    'Rules:',
    '- Copy the visible card label and subtitle verbatim, including the leading number and any ellipsis. Do not infer hidden words or substitute another account name.',
    '- Keep each balance, P&L and yield on the same row as its visible card label. The balance is the larger amount on the right, above P&L.',
    '- Use the amounts as displayed, without converting the screenshot totals.',
    '- Preserve negative sign on negative P&L (e.g. -RM2,151.99 -> -2151.99, +RM1,208.16 -> 1208.16).',
    '- If an annual yield rate like "3.40% p.a." is shown for a portfolio, put 3.40 in annualYieldPct; otherwise null.',
    '- Use "USD" in currency if the portfolio is USD Cash Yield / USD-denominated cash fund, else "MYR" (or displayed currency).',
    '- Do NOT include total/header summary numbers (like overall RM78,852.36) as an account row.',
  ]
    .filter(Boolean)
    .join('\n');

  const raw = await callLLM(cfg, sys, prompt, [imageDataUrl], true, 700);
  const cleaned = stripJsonFences(raw);
  const parsed = JSON.parse(cleaned) as { accounts?: unknown[] };
  if (!parsed || !Array.isArray(parsed.accounts)) return [];

  const out: ParsedBrokerAccountRow[] = [];
  for (const item of parsed.accounts) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const val = typeof r.currentValueBase === 'number' ? r.currentValueBase : Number(r.currentValueBase);
    if (!Number.isFinite(val) || val <= 0) continue;
    const rawName = String(r.accountName ?? '').trim();
    if (/^(?:(?:overall|portfolio|account) |grand )?total(?: (?:portfolio )?(?:value|balance))?$/i.test(rawName)) continue;
    const matched = matchScreenshotAccount(rawName, String(r.subtitle ?? ''), accounts);
    const pnlRaw = r.pnlBase == null ? null : Number(r.pnlBase);
    const yieldRaw = r.annualYieldPct == null ? null : Number(r.annualYieldPct);
    const cur = typeof r.currency === 'string' && r.currency.trim() ? r.currency.trim().toUpperCase() : baseCurrency;
    out.push({
      matchedAccountId: matched?.id ?? null,
      matchedAccountName: matched?.platformName ?? rawName,
      extractedName: rawName,
      currentValueBase: Math.round(val * 100) / 100,
      pnlBase: pnlRaw != null && Number.isFinite(pnlRaw) ? Math.round(pnlRaw * 100) / 100 : null,
      annualYieldPct: yieldRaw != null && Number.isFinite(yieldRaw) && yieldRaw > 0 ? yieldRaw : null,
      currency: cur,
    });
  }
  // Repeated candidates need review. Applying them in sequence silently
  // replaced the first balance with the last one from the screenshot.
  const counts = new Map<string, number>();
  for (const row of out) {
    const id = row.matchedAccountId;
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return out.map((row) => row.matchedAccountId && (counts.get(row.matchedAccountId) ?? 0) > 1
    ? { ...row, matchedAccountId: null, matchedAccountName: row.extractedName }
    : row);
}

// ============================================================================
// Holdings screenshot extraction + diff (coach sync flow, spec §6).
//
// `parseBrokerScreenshot` above calibrates account TOTALS. This extracts
// per-holding ROWS so the coach can propose adds/patches against the real
// ledger. The diff is computed locally and deterministically — the model
// only reads numbers off the image; it never decides what changes. The
// resulting proposal travels as a `sync_holdings` action (never via the
// LLM marker contract) and still needs the user's Apply on the confirm
// card. Allocation sleeves are excluded: their value rides
// allocationPct x deposit x price-scale, which units/entry patches can't
// express — sleeves sync through the existing calibration flow instead.
// ============================================================================

export interface ExtractedHoldingRow {
  accountName: string;
  symbol: string;
  assetClass?: string;
  units?: number;
  entryPrice?: number;
  totalCost?: number;
  currentPrice?: number;
  totalValue?: number;
  currency: string;
}

type HoldingsTransport = (
  cfg: LLMConfig,
  sys: string,
  user: string,
  images?: string[],
) => Promise<string>;

export async function parseHoldingsScreenshot(
  cfg: LLMConfig,
  imageDataUrl: string,
  accounts: Array<{ id: string; platformName: string }>,
  baseCurrency: string,
  transport?: HoldingsTransport,
): Promise<ExtractedHoldingRow[]> {
  const sys =
    'You extract structured holdings rows from portfolio app screenshots (e.g. HATA, StashAway, broker apps). Return strict JSON only.';
  const prompt = [
    'Extract every holding row visible in this screenshot (symbol, units/quantity, average buy price, total cost, current price, total value — whichever fields the screen actually shows).',
    'Return ONLY JSON matching this exact shape:',
    '{"holdings":[{"accountName":"exact account label on screen","symbol":"BTC","assetClass":"crypto","units":0.6,"entryPrice":310000,"totalCost":186000,"currentPrice":320000,"totalValue":192000,"currency":"MYR"}]}',
    'Rules:',
    '- Include ONLY fields actually visible or directly computable from visible totals; use null for fields not shown.',
    '- Preserve negative signs; numbers as numbers (no currency symbols, no thousands separators).',
    '- currency: the ISO code the row is priced in (e.g. MYR, USD); default to the account currency when not shown.',
    '- Do NOT invent rows, and do NOT include account totals or summary headers as holdings.',
  ]
    .filter(Boolean)
    .join('\n');

  let raw: string;
  try {
    raw = await (transport ?? ((c: LLMConfig, s: string, u: string, imgs?: string[]) =>
      callLLM(c, s, u, imgs, true, 900)))(cfg, sys, prompt, [imageDataUrl]);
  } catch {
    return [];
  }
  let parsed: { holdings?: unknown[] } | null = null;
  try {
    parsed = JSON.parse(stripJsonFences(raw)) as { holdings?: unknown[] };
  } catch {
    return [];
  }
  if (!parsed || !Array.isArray(parsed.holdings)) return [];

  const num = (v: unknown): number | undefined => {
    if (v == null) return undefined;
    const n = typeof v === 'number' ? v : Number(v);
    return Number.isFinite(n) ? n : undefined;
  };
  const out: ExtractedHoldingRow[] = [];
  for (const item of parsed.holdings) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const symbol = typeof r.symbol === 'string' ? r.symbol.trim().toUpperCase().slice(0, 16) : '';
    if (!symbol) continue;
    const currencyRaw = typeof r.currency === 'string' ? r.currency.trim().toUpperCase() : '';
    const row: ExtractedHoldingRow = {
      accountName: typeof r.accountName === 'string' ? r.accountName.trim() : '',
      symbol,
      currency: /^[A-Z]{3}$/.test(currencyRaw) ? currencyRaw : baseCurrency,
    };
    const assetClass = typeof r.assetClass === 'string' ? r.assetClass.trim().toLowerCase() : '';
    if (assetClass) row.assetClass = assetClass;
    const units = num(r.units);
    if (units !== undefined) row.units = units;
    const entryPrice = num(r.entryPrice);
    if (entryPrice !== undefined) row.entryPrice = entryPrice;
    const totalCost = num(r.totalCost);
    if (totalCost !== undefined) row.totalCost = totalCost;
    const currentPrice = num(r.currentPrice);
    if (currentPrice !== undefined) row.currentPrice = currentPrice;
    const totalValue = num(r.totalValue);
    if (totalValue !== undefined) row.totalValue = totalValue;
    out.push(row);
  }
  return out;
}

export interface HoldingsSyncDiff {
  accountId: string | null;
  adds: ProposedHolding[];
  patches: Array<{ targetId: string; patches: HoldingPatch }>;
  skipped: string[];
  sleevesUntouched: string[];
}

/**
 * Pure diff of extracted screenshot rows against the current ledger.
 * Single-account v1: the account with the most matched rows is the target;
 * rows for other (or no) accounts are reported skipped, never guessed.
 * Sleeves in the target account are listed untouched. Holdings absent from
 * the screenshot are never proposed for deletion.
 */
export function diffHoldingsAgainstScreenshot(
  holdings: InvestmentHolding[],
  rows: ExtractedHoldingRow[],
  accounts: Array<{ id: string; platformName: string; accountType?: string }>,
): HoldingsSyncDiff {
  const groups = new Map<string, ExtractedHoldingRow[]>();
  const skipped: string[] = [];
  for (const r of rows) {
    const acc = matchBrokerAccount(r.accountName, accounts);
    if (!acc) {
      skipped.push(r.symbol);
      continue;
    }
    const g = groups.get(acc.id) ?? [];
    g.push(r);
    groups.set(acc.id, g);
  }
  let targetId: string | null = null;
  let targetRows: ExtractedHoldingRow[] = [];
  for (const [id, g] of groups) {
    if (g.length > targetRows.length) {
      targetId = id;
      targetRows = g;
    }
  }
  if (!targetId) {
    return { accountId: null, adds: [], patches: [], skipped, sleevesUntouched: [] };
  }
  const targetAccount = accounts.find((a) => a.id === targetId);
  for (const [id, g] of groups) {
    if (id === targetId) continue;
    const name = accounts.find((a) => a.id === id)?.platformName ?? id;
    for (const r of g) skipped.push(`${r.symbol} (${name})`);
  }
  const sleevesUntouched = holdings
    .filter((h) => h.accountId === targetId && h.isAllocation)
    .map((h) => h.symbol);

  const relDiff = (a: number, b: number): number => (b > 0 ? Math.abs(a - b) / b : Math.abs(a - b));
  const inferredClass = (r: ExtractedHoldingRow): AssetClass => {
    if (r.assetClass && (ASSET_CLASSES as string[]).includes(r.assetClass)) return r.assetClass as AssetClass;
    const t = String(targetAccount?.accountType ?? '').toLowerCase();
    if (t.includes('crypto')) return 'crypto';
    if (t.includes('robo')) return 'etf';
    return 'equity-us';
  };

  const adds: ProposedHolding[] = [];
  const patches: HoldingsSyncDiff['patches'] = [];
  const patchedIds = new Set<string>();
  for (const r of targetRows) {
    const sym = baseCoin(r.symbol);
    const derivedEntry =
      r.entryPrice ??
      (r.totalCost != null && r.units != null && r.units > 0 ? r.totalCost / r.units : undefined);
    const existing = holdings.find(
      (h) => h.accountId === targetId && baseCoin(h.symbol) === sym,
    );
    if (existing?.isAllocation) continue; // listed in sleevesUntouched
    if (existing) {
      if (patchedIds.has(existing.id)) {
        skipped.push(r.symbol);
        continue;
      }
      const p: HoldingPatch = {};
      if (r.units != null && relDiff(r.units, existing.units) > 0.001) p.units = r.units;
      if (derivedEntry != null && relDiff(derivedEntry, existing.averageEntryPrice) > 0.001) {
        p.entryPrice = derivedEntry;
      }
      if (Object.keys(p).length > 0) {
        patches.push({ targetId: existing.id, patches: p });
        patchedIds.add(existing.id);
      }
      continue;
    }
    if (r.units == null || r.units <= 0 || derivedEntry == null) {
      skipped.push(r.symbol);
      continue;
    }
    // Dedupe adds by normalized symbol (e.g. BTCMYR + BTC rows): combine
    // into one weighted-average lot instead of two rows for one position.
    const prevAdd = adds.find((a) => a.symbol === sym);
    if (prevAdd) {
      const totalUnits = prevAdd.units + r.units;
      prevAdd.entryPrice =
        (prevAdd.entryPrice * prevAdd.units + derivedEntry * r.units) / totalUnits;
      prevAdd.units = totalUnits;
      if (r.currentPrice != null) prevAdd.currentPrice = r.currentPrice;
      continue;
    }
    adds.push({
      symbol: sym,
      assetClass: inferredClass(r),
      currency: r.currency,
      units: r.units,
      entryPrice: derivedEntry,
      currentPrice: r.currentPrice,
    });
  }
  return { accountId: targetId, adds, patches, skipped, sleevesUntouched };
}
