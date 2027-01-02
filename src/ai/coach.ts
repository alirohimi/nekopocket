import { quoteForHolding } from '../services/quoteIdentity';
// ============================================================================
// NekoPocket — Coach (conversational financial advisor agent).
//
// User-facing chat with plain-language explanations and vetted reading.
// Account figures come from tracked data; the knowledge cards supply
// general principles, not prices or personalized buy/sell instructions.
//
// 3-tier, zero-cost, mirrors the app's AI philosophy:
//   Tier 1  BYOK LLM (OpenAI/Anthropic/Gemini) with the coach persona +
//           compact derived context. Only aggregates leave the device —
//           never the full ledger.
//   Tier 2  Deterministic rule engine ($0, offline): intent-matched answers
//           built from the same portfolio/spend math the dashboard uses.
//
// `coachAsk` is injectable for tests (a fake LLM transport proves the
// persona + context pipeline end to end without a real key).
// ============================================================================

import { readingPrompt, spendCategoryHelp, splitCoachReading, withCoachReading } from './coachKnowledge';
import type { InvestmentValuation } from '../insights/portfolioStatementValue';
import type {
  Expense,
  Category,
  InvestmentAccount,
  InvestmentHolding,
  QuoteSnapshot,
  UserPreferences,
  CoachMessage,
  EmergencyFund,
  Contribution,
  Budget,
  Recurring,
  Liability,
  SavingsGoal,
} from '../domain/types';
import { fxService, type RatesForBase } from '../services/fx';
import type { PortfolioSummary } from './portfolio';
import { portfolioPnl, type PortfolioPnl } from '../insights/autoinvest';
import { budgetLine } from '../insights/budgets';
import { spendOverLastDays } from './advisor';
import type { ChatMsg, ChatTransport, LLMConfig } from './categorize';
import { callLLM as callLLMDefault, callLLM, callLLMChat } from './categorize';
import { buildCoachTools, COACH_TOOL_DEFS } from './coachTools';
import { currencyInfo, FAMED_STRATEGIES } from '../domain/enums';
import { computeEmergency } from '../insights/emergency';
import {
  parseHoldingsScreenshot,
  diffHoldingsAgainstScreenshot,
  type HoldingsSyncDiff,
} from './brokerSync';
import {
  ACTION_CONTRACT,
  parseAction,
  stripActionMarker,
  type Action,
  type CreatePortfolioAction,
} from './actions';

/** What the view hands to the engine. Built from the live store + market
 *  data hook, so the coach reasons about real, current numbers. */
export interface CoachContext {
  expenses: Expense[];
  accounts: InvestmentAccount[];
  holdings: InvestmentHolding[];
  quotes: Record<string, QuoteSnapshot>;
  prefs: UserPreferences;
  portfolio: PortfolioSummary | null;
  valuation?: InvestmentValuation | null;
  baselinePnl?: PortfolioPnl | null;
  /** Owner pilot only; public market evidence never carries vault data. */
  marketInsightsEnabled?: boolean;
  /** The user's category list — the only names `add_expense` / `edit_expense`
   *  may use in a proposed action. Threaded into `buildBrief` (so the LLM is
   *  told the exact valid set) and into `parseAction` (so proposals are
   *  validated against the real list, not an empty one). */
  categories: Category[];
  /** Emergency-reserve module (separate from the portfolio). The coach gets
   *  its coverage facts so it can advise on topping up the cushion. */
  emergency?: EmergencyFund;
  /** FX table — converts manual emergency lines to base. null = offline. */
  fx?: RatesForBase | null;
  /** Clock for the essential-spend window. Defaults to Date.now(). */
  now?: number;
  /** Settled contributions ledger — lets account P&L use effective
   *  (capital-based) numbers via portfolioPnl, matching the screens. */
  contributions?: Contribution[];
  /** Budget caps by category (optional; older views may not pass them). */
  budgets?: Budget[];
  /** Structured recurring charges/bills. */
  recurring?: Recurring[];
  /** Debts/liabilities in base currency. */
  liabilities?: Liability[];
  /** Savings goals in base currency. */
  goals?: SavingsGoal[];
  /** Existing dashboard snapshots; exposed only to on-device vault lookups. */
  netWorthHistory?: { at: number; net: number }[];
}

/** Derived, LLM-safe brief. This — and ONLY this — is what a BYOK call may
 *  receive. No merchant-level ledger, no exact account balances beyond the
 *  aggregate snapshot; keeps the secret footprint small if the key belongs
 *  to a third-party service. */
export interface CoachBrief {
  baseCurrency: string;
  netWorthBase: number;
  portfolioReturnPct: number | null;
  allocationPct: { assetClass: string; pct: number }[];
  topHolding: { symbol: string; pct: number } | null;
  cryptoSharePct: number;
  fxExposurePct: number; // share of portfolio in non-base currencies
  spend30Base: number;
  dailyPace: number;
  projectedMonthBase: number;
  topCategory: { name: string; pct: number } | null;
  openAccounts: string[];
  /**
   * Ids the LLM may reference in edit/delete/patch actions. Grounded in the
   * real ledger (most recent first) so a proposed [ACTION:] target always
   * exists — the rule tier never emits actions, only the LLM tier does, and
   * it is told to use these exact ids and never invent one.
   */
  recentExpenses: { id: string; merchant: string; category: string; amountBase: number; when: string }[];
  openHoldings: { id: string; symbol: string; units: number; assetClass: string; currency: string }[];
  /** Exact category names available to the user — the only valid values for
   *  `category` in add_expense / edit_expense actions. */
  categories: string[];
  /** The portfolio strategy the user picked in the Coach (FAMED_STRATEGIES
   *  key or 'custom'). Absent = no strategy set, coach shouldn't assume a
   *  target. */
  strategy?: {
    key: string;
    name: string;
    blurb: string;
    /** Target allocation by asset class (fractions summing to ~1). Empty for
     *  'custom' — the user's own targetAllocation from prefs is used instead. */
    target: Record<string, number>;
    /** When strategy is 'custom', the user's own targetAllocation weights. */
    userTargets?: Record<string, number>;
  };
  // Emergency-reserve facts (separate line from the portfolio). Absent when
  // the view didn't compute it (offline FX + no spend). The coach treats the
  // whole block as optional and never invents numbers when it's missing.
  emergency?: {
    reserve: number;         // base currency, all lines combined
    target: number;          // base currency
    coverageMonths: number | null;
    monthlySpend: number;    // average monthly spend (all outflows) the target is derived from
    targetMonths: number;    // months of spend the target expresses (default 6)
    targetSource: 'override' | 'derived' | 'zero-spend';
    status: 'none' | 'building' | 'ok' | 'over';
    liquidValue: number;
    investedValue: number;
    lineCount: number;
  };
  // Complete-picture detail (2026-12-15 coach-context spec): effective
  // per-account/per-holding numbers matching the Portfolio screens, the
  // emergency reserve's individual lines, and the money modules when the
  // view passed them. All optional — absent collections stay undefined and
  // the pack simply omits those sections.
  accountsDetail?: Array<{
    id: string;
    platformName: string;
    accountType: string;
    valueBase: number;
    costBase: number;
    capitalBase: number;
    pnlBase: number | null;
    returnPct: number | null;
  }>;
  holdingsDetail?: Array<{
    id: string;
    accountId: string;
    accountName: string;
    symbol: string;
    assetClass: string;
    currency: string;
    units: number;
    entryPrice: number;
    price: number | null;
    valueBase: number;
    costBase: number;
    pnlBase: number;
    pnlPct: number | null;
    weightPct: number;
  }>;
  emergencyLines?: Array<{ name: string; kind: 'account' | 'manual'; valueBase: number; liquid: boolean }>;
  budgetsBrief?: Array<{ category: string; capBase: number; period: string; spentBase: number }>;
  recurringBrief?: Array<{ name: string; amountBase: number; period: string; nextDue: string }>;
  liabilitiesBrief?: Array<{ name: string; balanceBase: number; minPaymentBase: number; apr: number }>;
  goalsBrief?: Array<{ name: string; targetBase: number; fundedBase: number; deadline: string }>;
  /** All-history spending analytics (spec §2): monthly series (last 12
   *  months with data), top categories/merchants, income totals, largest
   *  transactions, and ledger coverage. Computed over EVERY expense. */
  spendingHistory?: {
    months: Array<{ month: string; spendBase: number; incomeBase: number }>;
    topCategoriesAllTime: Array<{ name: string; totalBase: number; pct: number }>;
    topMerchants: Array<{ merchant: string; totalBase: number; count: number }>;
    incomeAllTimeBase: number;
    incomeLast90Base: number;
    largest: Array<{ id: string; merchant: string; category: string; amountBase: number; when: string }>;
    coverage: { count: number; firstWhen: string; lastWhen: string };
  };
  /** Question-matched transactions (Task 3): set by `coachAsk` on a copy of
   *  the brief — never by `buildBrief` (it has no question). Same row shape
   *  as `recentExpenses` so the pack renders them identically. */
  matchedExpenses?: Array<{ id: string; merchant: string; category: string; amountBase: number; when: string }>;
  /** Exact total for a hinted period ("March 2024"), beyond the 12-month
   *  series. Set by `coachAsk` alongside `matchedExpenses`. */
  periodAggregate?: { label: string; totalBase: number; count: number } | null;
}

const round = (n: number, d = 0): number => {
  const p = 10 ** d;
  return Math.round(n * p) / p;
};

/** Format a base-currency amount the way the UI does — symbol + locale string,
 *  rounded to the given decimals. A single source of truth so the context
 *  pack and the rule-engine answers agree on number formatting. */
const fmtMoney = (v: number, code: string, d = 2): string =>
  `${currencyInfo(code).symbol}${round(v, d).toLocaleString()}`;

/** The bounded history window the LLM tier sends. Kept small so cheap
 *  models stay inside their sweet spot; each turn is ~50-100 tokens, so 4
 *  turns (2 user + 2 coach) is ~300-400 tokens. Exported for tests. */
export const HISTORY_TURNS = 4;

/** Build a clearly-sectioned, fixed-order "context pack" string that a weak
 *  model can parse without JSON tooling. Same brief + same history -> the
 *  same string (deterministic: no timestamps, no random elements).
 *
 *  Deliberately NOT JSON: structured markdown with one fact per line is far
 *  more reliably followed by small models than a nested blob, and it costs
 *  fewer tokens. `##` section headers give a weak model clear anchors; every
 *  field is labeled in plain language so it never has to infer the meaning
 *  of a key like `spend30Base`.
 *
 *  Aggregates and analytics carry the pack; merchant-level rows appear
 *  only as the recent-10 plus question-matched rows (capped, owner-decided
 *  2026-12-15). `brief.emergency` absent -> "Not set up", never invented
 *  numbers. Rendering is budget-capped (PACK_CHAR_BUDGET): lowest-priority
 *  detail lines drop first; totals are never dropped. */
/** Hard cap on the rendered context pack (~4k tokens). Sections drop
 *  lowest-priority detail lines (matched rows first) to fit; portfolio and
 *  account totals are never dropped. */
export const PACK_CHAR_BUDGET = 16000;

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const MONTH_LOOKUP: Record<string, number> = {};
MONTH_NAMES.forEach((name, i) => {
  MONTH_LOOKUP[name.toLowerCase()] = i;
  MONTH_LOOKUP[name.slice(0, 3).toLowerCase()] = i;
});

interface DateHint {
  month?: number;
  year?: number;
  label: string;
}

/** Parse date hints ("March 2024", "last month", "2024") from free text.
 *  Deterministic; returns null when no date is hinted. */
function parseDateHint(question: string, now: number): DateHint | null {
  const q = question.toLowerCase();
  const nowDate = new Date(now);
  const labelFor = (month: number, year?: number): string =>
    year !== undefined ? `${MONTH_NAMES[month]} ${year}` : `${MONTH_NAMES[month]} (all years)`;
  if (/\blast month\b/.test(q)) {
    const d = new Date(Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth() - 1, 1));
    return { month: d.getUTCMonth(), year: d.getUTCFullYear(), label: labelFor(d.getUTCMonth(), d.getUTCFullYear()) };
  }
  if (/\bthis month\b/.test(q)) {
    const m = nowDate.getUTCMonth();
    const y = nowDate.getUTCFullYear();
    return { month: m, year: y, label: labelFor(m, y) };
  }
  if (/\blast year\b/.test(q)) {
    const y = nowDate.getUTCFullYear() - 1;
    return { year: y, label: String(y) };
  }
  const monthRe = new RegExp(
    `\\b(${Object.keys(MONTH_LOOKUP).sort((a, b) => b.length - a.length).join('|')})\\b(?:\\s+(\\d{4}))?`,
  );
  const mm = q.match(monthRe);
  if (mm) {
    const month = MONTH_LOOKUP[mm[1]];
    const year = mm[2] !== undefined ? parseInt(mm[2], 10) : undefined;
    return { month, year, label: labelFor(month, year) };
  }
  const ym = q.match(/\b(19\d{2}|20\d{2})\b/);
  if (ym) {
    const year = parseInt(ym[1], 10);
    return { year, label: String(year) };
  }
  return null;
}

function dateHintMatches(hint: DateHint, timestamp: number): boolean {
  if (!Number.isFinite(timestamp)) return false;
  const d = new Date(timestamp);
  if (hint.month !== undefined && d.getUTCMonth() !== hint.month) return false;
  if (hint.year !== undefined && d.getUTCFullYear() !== hint.year) return false;
  return true;
}

/**
 * Deterministic local retrieval: score every expense against hints parsed
 * from the question (merchant tokens, category names, amounts, dates) and
 * return the top matches (cap 25). This is how the coach can answer about
 * — and target actions at — OLD transactions without sending the ledger:
 * only these rows (plus aggregates) ever reach the model. No embeddings,
 * no deps; same input → same output.
 */
export function findRelevantExpenses(
  expenses: Expense[],
  question: string,
  now: number = Date.now(),
): Expense[] {
  if (!question?.trim() || expenses.length === 0) return [];
  const qLower = question.toLowerCase();
  const qTokens = new Set(qLower.match(/[a-z0-9]+/g)?.filter((t) => t.length >= 3) ?? []);
  const hint = parseDateHint(question, now);
  const categories = new Set(expenses.map((e) => e.category).filter(Boolean));
  const amounts = (qLower.replace(/,/g, '').match(/\d+(?:\.\d+)?/g) ?? [])
    .map(Number)
    .filter((n) => Number.isFinite(n) && !(Number.isInteger(n) && n >= 1900 && n <= 2100));
  const scored: Array<{ e: Expense; score: number }> = [];
  for (const e of expenses) {
    if (!e) continue;
    let score = 0;
    const merchantTokens = (e.merchant ?? '').toLowerCase().match(/[a-z0-9]+/g) ?? [];
    for (const mt of merchantTokens) {
      if (mt.length < 3) continue;
      if (qTokens.has(mt)) score += 3;
      else if ([...qTokens].some((qt) => qt.length >= 4 && mt.includes(qt))) score += 3;
    }
    if (e.category && categories.has(e.category) && qLower.includes(e.category.toLowerCase())) {
      score += 2;
    }
    if (amounts.length > 0) {
      const within = (v: number) => Number.isFinite(v) && amounts.some((n) => Math.abs(v - n) / Math.max(n, 1) <= 0.01);
      if (within(e.baseAmount) || within(e.originalAmount)) score += 2;
    }
    if (hint && dateHintMatches(hint, e.timestamp)) {
      score += hint.month !== undefined && hint.year !== undefined ? 3 : 2;
    }
    if (score > 0) scored.push({ e, score });
  }
  scored.sort((a, b) => b.score - a.score || (b.e.timestamp || 0) - (a.e.timestamp || 0));
  return scored.slice(0, 25).map((s) => s.e);
}

/** Exact total for the hinted period (e.g. "March 2024") over ALL matching
 *  non-Income rows — answers period questions beyond the 12-month series. */
export function periodAggregate(
  expenses: Expense[],
  question: string,
  now: number = Date.now(),
): { label: string; totalBase: number; count: number } | null {
  const hint = parseDateHint(question, now);
  if (!hint) return null;
  let total = 0;
  let count = 0;
  for (const e of expenses) {
    if (e.category === 'Income' || !Number.isFinite(e.baseAmount)) continue;
    if (!dateHintMatches(hint, e.timestamp)) continue;
    total += e.baseAmount;
    count++;
  }
  return { label: hint.label, totalBase: round(total, 2), count };
}

/** True when the user is asking to sync/update holdings (typically with a
 *  screenshot attached). The empty-text + image case is handled by the
 *  caller (`coachAsk`) since an attachment with no words is itself intent. */
export function wantsScreenshotSync(question: string): boolean {
  return /sync|update|match|import|screenshot/i.test(question);
}

function syncSummary(diff: HoldingsSyncDiff, ctx: CoachContext): string {
  const accName = ctx.accounts.find((a) => a.id === diff.accountId)?.platformName ?? 'your account';
  const parts: string[] = [
    `I read your screenshot against ${accName} — here's what I'd change (nothing is applied until you confirm):`,
  ];
  for (const a of diff.adds) {
    parts.push(`Add ${a.symbol} — ${a.units} @ ${a.entryPrice} ${a.currency}`);
  }
  for (const p of diff.patches) {
    const h = ctx.holdings.find((x) => x.id === p.targetId);
    const changes: string[] = [];
    if (p.patches.units !== undefined) changes.push(`units ${h?.units ?? '?'} → ${p.patches.units}`);
    if (p.patches.entryPrice !== undefined) {
      changes.push(`entry ${h?.averageEntryPrice ?? '?'} → ${p.patches.entryPrice}`);
    }
    parts.push(`Adjust ${h?.symbol ?? p.targetId} — ${changes.join(' · ')}`);
  }
  if (diff.skipped.length > 0) {
    parts.push(`Skipped (couldn't match safely): ${diff.skipped.join(', ')}.`);
  }
  if (diff.sleevesUntouched.length > 0) {
    parts.push(`Allocation sleeves left untouched: ${diff.sleevesUntouched.join(', ')}.`);
  }
  return parts.join('\n');
}

function lastUserTurnText(history: CoachMessage[]): string {
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].role === 'user') return history[i].text ?? '';
  }
  return '';
}

export function buildContextPack(brief: CoachBrief, history?: CoachMessage[]): string {
  const cur = brief.baseCurrency;
  const sMoney = (v: number): string => `${v < 0 ? '-' : ''}${fmtMoney(Math.abs(v), cur)}`;
  type Section = { name: string; lines: string[]; droppableFrom: number };
  const sections: Section[] = [];
  const add = (name: string, lines: string[], droppableFrom = Number.POSITIVE_INFINITY) => {
    if (lines.length > 0) sections.push({ name, lines, droppableFrom });
  };

  // ## PORTFOLIO
  const portfolioLines = [
    '## PORTFOLIO',
    `Net worth: **${fmtMoney(brief.netWorthBase, cur)}**`,
    ...(brief.portfolioReturnPct != null
      ? [`Return vs cost: ${brief.portfolioReturnPct >= 0 ? '+' : ''}${round(brief.portfolioReturnPct, 1)}%`]
      : []),
    brief.allocationPct.length > 0
      ? `Allocation: ${brief.allocationPct.map((a) => `${a.assetClass} ${a.pct}%`).join(' | ')}`
      : 'Allocation: no holdings tracked yet',
    ...(brief.topHolding ? [`Top holding: ${brief.topHolding.symbol} (${brief.topHolding.pct}% of portfolio)`] : []),
    `Crypto share: ${brief.cryptoSharePct}%`,
    `FX exposure: ${brief.fxExposurePct}% in non-base currencies`,
  ];
  add('PORTFOLIO', portfolioLines);

  // ## ACCOUNTS — effective per-account values (portfolioPnl), matching screens
  if (brief.accountsDetail && brief.accountsDetail.length > 0) {
    const lines = ['## ACCOUNTS'];
    for (const a of brief.accountsDetail) {
      // Account id first — add_holdings targets it, and parseAction rejects
      // any id not listed here (review Critical 1: without it the model's
      // add_holdings could never validate).
      const segs = [a.id, a.platformName, fmtMoney(a.valueBase, cur)];
      if (a.capitalBase > 0) segs.push(`deposits ${fmtMoney(a.capitalBase, cur)}`);
      if (a.pnlBase != null) {
        segs.push(
          `P&L ${sMoney(a.pnlBase)}${a.returnPct != null ? ` (${a.returnPct >= 0 ? '+' : ''}${a.returnPct}%)` : ''}`,
        );
      }
      lines.push(`- ${segs.join(' — ')}`);
    }
    add('ACCOUNTS', lines, 1);
  }

  // ## HOLDINGS — top 25 by value; remainder noted (their ids are not
  // coach-actionable, totals above still include them)
  if (brief.holdingsDetail && brief.holdingsDetail.length > 0) {
    const sorted = [...brief.holdingsDetail].sort((x, y) => y.valueBase - x.valueBase);
    const capped = sorted.length > 25;
    const lines = ['## HOLDINGS'];
    if (capped) lines.push(`- +${sorted.length - 25} more holdings not shown (ids not actionable here)`);
    for (const h of sorted.slice(0, 25)) {
      const pnlSeg = h.pnlPct != null ? ` (${h.pnlPct >= 0 ? '+' : ''}${h.pnlPct}%)` : '';
      lines.push(
        `- ${h.id} — ${h.symbol} — ${h.accountName || 'unknown account'} — ${h.units} @${h.entryPrice} → ${h.price ?? '—'} — ${fmtMoney(h.valueBase, cur)} — P&L ${sMoney(h.pnlBase)}${pnlSeg}`,
      );
    }
    add('HOLDINGS', lines, capped ? 2 : 1);
  }

  // ## EMERGENCY LINES — the individual reserve lines behind the cushion total
  if (brief.emergencyLines && brief.emergencyLines.length > 0) {
    add(
      'EMERGENCY LINES',
      [
        '## EMERGENCY LINES',
        ...brief.emergencyLines.map(
          (l) => `- ${l.name} (${l.kind}) — ${fmtMoney(l.valueBase, cur)}${l.liquid ? ' · liquid' : ''}`,
        ),
      ],
      1,
    );
  }

  // ## SPENDING
  add('SPENDING', [
    '## SPENDING',
    `Last 30 days: **${fmtMoney(brief.spend30Base, cur)}**`,
    `Daily pace: ${fmtMoney(brief.dailyPace, cur)}`,
    `Projected month (31d): ${fmtMoney(brief.projectedMonthBase, cur)}`,
    brief.topCategory
      ? `Top category: ${brief.topCategory.name} (${brief.topCategory.pct}% of tracked spend)`
      : 'Top category: no spend tracked yet',
  ]);

  // ## SPENDING HISTORY — all-history analytics (Task 2)
  const sh = brief.spendingHistory;
  if (sh && sh.coverage.count > 0) {
    const lines = [
      '## SPENDING HISTORY',
      `Transactions: ${sh.coverage.count}, ${sh.coverage.firstWhen} – ${sh.coverage.lastWhen}`,
      `Income (all time): ${fmtMoney(sh.incomeAllTimeBase, cur)} · last 90d: ${fmtMoney(sh.incomeLast90Base, cur)}`,
      ...sh.months.map((m) => `${m.month}: spend ${fmtMoney(m.spendBase, cur)} · income ${fmtMoney(m.incomeBase, cur)}`),
      `Top merchants (all time): ${sh.topMerchants.map((m) => `${m.merchant} ${fmtMoney(m.totalBase, cur)} (${m.count})`).join(' | ')}`,
      ...sh.largest.map(
        (l) => `Largest: ${l.id} — ${l.merchant || 'unknown'} — ${fmtMoney(l.amountBase, cur)} — ${l.when}`,
      ),
    ];
    add('SPENDING HISTORY', lines, 3);
  }

  // ## MATCHED TRANSACTIONS — question-matched rows (set by coachAsk)
  if ((brief.matchedExpenses && brief.matchedExpenses.length > 0) || brief.periodAggregate) {
    const lines = ['## MATCHED TRANSACTIONS'];
    if (brief.periodAggregate) {
      lines.push(
        `Period ${brief.periodAggregate.label}: total ${fmtMoney(brief.periodAggregate.totalBase, cur)} across ${brief.periodAggregate.count} transactions`,
      );
    }
    for (const t of brief.matchedExpenses ?? []) {
      lines.push(
        `- ${t.id} — ${t.merchant || 'unknown'} — ${t.category} — ${fmtMoney(t.amountBase, cur)}${t.when ? ` — ${t.when}` : ''}`,
      );
    }
    add('MATCHED TRANSACTIONS', lines, brief.periodAggregate ? 2 : 1);
  }

  // ## SAFETY CUSHION
  const cushionLines = ['## SAFETY CUSHION'];
  const e = brief.emergency;
  if (!e || e.lineCount === 0) {
    cushionLines.push('Not set up');
  } else {
    cushionLines.push(`Reserve: ${fmtMoney(e.reserve, cur)} / target ${fmtMoney(e.target, cur)}`);
    if (e.coverageMonths != null)
      cushionLines.push(`Coverage: ${round(e.coverageMonths, 1)} months of average spend`);
    const statusNote: Record<string, string> = {
      building: `building — ${fmtMoney(Math.max(0, e.target - e.reserve), cur)} gap`,
      ok: 'at or past target',
      over: 'past target',
      none: 'not set up',
    };
    cushionLines.push(`Status: ${statusNote[e.status] ?? e.status}`);
    if (e.investedValue > 0)
      cushionLines.push(`Liquid: ${fmtMoney(e.liquidValue, cur)} · Invested: ${fmtMoney(e.investedValue, cur)}`);
  }
  add('SAFETY CUSHION', cushionLines);

  // ## PORTFOLIO STRATEGY — the target the coach should anchor new-money
  // advice to. Present only when the user picked one; the coach must use
  // THIS allocation, not invent its own.
  const st = brief.strategy;
  if (st) {
    const targets = st.key === 'custom' ? (st.userTargets ?? {}) : st.target;
    const entries = Object.entries(targets);
    add('YOUR STRATEGY', [
      '## YOUR STRATEGY (target allocation for new money)',
      `Strategy: ${st.name} — ${st.blurb}`,
      entries.length > 0
        ? `Targets: ${entries.map(([k, v]) => `${k} ${Math.round(v * 100)}%`).join(' | ')}`
        : 'Targets: not set yet — treat new money as flexible and recommend a sensible split',
    ]);
  }

  // ## RECENT
  const recentLines = ['## RECENT'];
  if (brief.recentExpenses.length > 0) {
    recentLines.push('Transactions (id — merchant — category — amount — date):');
    for (const t of brief.recentExpenses)
      recentLines.push(
        `- ${t.id} — ${t.merchant || 'unknown'} — ${t.category} — ${fmtMoney(t.amountBase, cur)}${t.when ? ` — ${t.when}` : ''}`,
      );
  } else {
    recentLines.push('Transactions: none in the last 10 logged');
  }
  if (brief.openHoldings.length > 0) {
    recentLines.push('Holdings (id — symbol — units — class — currency):');
    for (const h of brief.openHoldings)
      recentLines.push(`- ${h.id} — ${h.symbol} — ${h.units} — ${h.assetClass} — ${h.currency}`);
  }
  add('RECENT', recentLines, 2);

  // ## BUDGETS / RECURRING / DEBTS / GOALS — only when the view passed data
  if (brief.budgetsBrief && brief.budgetsBrief.length > 0) {
    add(
      'BUDGETS',
      [
        '## BUDGETS',
        ...brief.budgetsBrief.map(
          (b) => `- ${b.category} — spent ${fmtMoney(b.spentBase, cur)} of ${fmtMoney(b.capBase, cur)} cap (last 30d)`,
        ),
      ],
      1,
    );
  }
  if (brief.recurringBrief && brief.recurringBrief.length > 0) {
    add(
      'RECURRING',
      [
        '## RECURRING',
        ...brief.recurringBrief.map(
          (r) => `- ${r.name} — ${fmtMoney(r.amountBase, cur)} / ${r.period}${r.nextDue ? ` — next ${r.nextDue}` : ''}`,
        ),
      ],
      1,
    );
  }
  if (brief.liabilitiesBrief && brief.liabilitiesBrief.length > 0) {
    add(
      'DEBTS',
      [
        '## DEBTS',
        ...brief.liabilitiesBrief.map(
          (l) => `- ${l.name} — balance ${fmtMoney(l.balanceBase, cur)} — min ${fmtMoney(l.minPaymentBase, cur)}/mo — APR ${l.apr}%`,
        ),
      ],
      1,
    );
  }
  if (brief.goalsBrief && brief.goalsBrief.length > 0) {
    add(
      'GOALS',
      [
        '## GOALS',
        ...brief.goalsBrief.map(
          (g) => `- ${g.name} — ${fmtMoney(g.fundedBase, cur)} of ${fmtMoney(g.targetBase, cur)}${g.deadline ? ` — by ${g.deadline}` : ''}`,
        ),
      ],
      1,
    );
  }

  // ## CATEGORIES
  add('CATEGORIES', [
    '## CATEGORIES',
    brief.categories.length > 0
      ? `Valid category names: ${brief.categories.join(', ')}`
      : 'Valid category names: (none defined yet)',
  ]);

  // ## HISTORY — only the bounded recent turns, labeled so a weak model
  // separates prior context from the current question.
  if (history && history.length > 0) {
    const tail = history.slice(-HISTORY_TURNS);
    add(
      'HISTORY',
      [
        '## HISTORY (recent turns — context, not the current question)',
        ...tail.map((m) => `${m.role === 'user' ? 'User' : 'Coach'}: ${m.text}`),
      ],
      1,
    );
  }

  // Budget enforcement: drop trailing detail lines from the lowest-priority
  // sections first (matched rows, then history/analytics tails). Totals and
  // section headers are protected by each section's droppableFrom index.
  const render = (): string => sections.map((s) => s.lines.join('\n')).join('\n\n');
  const DROP_ORDER = [
    'MATCHED TRANSACTIONS',
    'SPENDING HISTORY',
    'HISTORY',
    'RECENT',
    'HOLDINGS',
    'ACCOUNTS',
    'EMERGENCY LINES',
    'BUDGETS',
    'RECURRING',
    'DEBTS',
    'GOALS',
  ];
  while (render().length > PACK_CHAR_BUDGET) {
    let dropped = false;
    for (const name of DROP_ORDER) {
      const sec = sections.find((s) => s.name === name);
      if (sec && sec.lines.length > sec.droppableFrom) {
        sec.lines.pop();
        dropped = true;
        break;
      }
    }
    if (!dropped) break;
  }
  return render();
}

/** Build the compact, LLM-safe brief from the full context. */
export function buildBrief(ctx: CoachContext): CoachBrief {
  const { prefs, portfolio, holdings, quotes, expenses, accounts, categories, emergency, fx, now } = ctx;
  const sym = currencyInfo(prefs.baseCurrency);
  void sym;

  let totalVal = 0;
  const perHolding: { symbol: string; val: number; assetClass: string; cur: string }[] = [];
  for (const h of holdings) {
    const q = quoteForHolding(h,quotes);
    const priceBase = q?.price ?? h.currentPriceBase;
    const val = priceBase * h.units;
    totalVal += val;
    // Par rows (cash/MMF) are always in the holding's own currency — a
    // clobbered quote from batch() can carry the wrong currency (the same
    // bug that inflated MYR cash rows in valueInBase).
    const isPar = h.assetClass === 'cash' || h.assetClass === 'mmf';
    const cur = isPar ? h.holdingCurrency : (q?.currency ?? h.holdingCurrency);
    perHolding.push({ symbol: h.symbol, val, assetClass: h.assetClass, cur });
  }

  const alloc = new Map<string, number>();
  for (const p of perHolding) alloc.set(p.assetClass, (alloc.get(p.assetClass) ?? 0) + p.val);
  const allocationPct = [...alloc.entries()]
    .map(([assetClass, v]) => ({ assetClass, pct: totalVal > 0 ? round((v / totalVal) * 100, 1) : 0 }))
    .sort((a, b) => b.pct - a.pct);

  const topH = [...perHolding].sort((a, b) => b.val - a.val)[0];
  const crypto = perHolding.filter((p) => p.assetClass === 'crypto').reduce((s, p) => s + p.val, 0);
  const nonBase = perHolding
    .filter((p) => p.cur !== prefs.baseCurrency)
    .reduce((s, p) => s + p.val, 0);

  const spend30 = spendOverLastDays(expenses, 30, prefs.baseCurrency);
  const dailyPace = spend30 / 30;

  const byCat = new Map<string, number>();
  for (const e of expenses) {
    if (e.category === 'Income') continue;
    byCat.set(e.category, (byCat.get(e.category) ?? 0) + e.baseAmount);
  }
  const catTotal = [...byCat.values()].reduce((a, b) => a + b, 0);
  const topCat = [...byCat.entries()].sort((a, b) => b[1] - a[1])[0];

  // All-history spending analytics (spec §2): one pass bucketing the whole
  // ledger by UTC month, merchant totals, income totals, largest rows, and
  // coverage span. Income rows never count as spend.
  const historyNow = now ?? Date.now();
  const monthBuckets = new Map<string, { spend: number; income: number }>();
  const merchantMap = new Map<string, { total: number; count: number }>();
  let incomeAllTime = 0;
  let incomeLast90 = 0;
  let coverageCount = 0;
  let firstTs = Infinity;
  let lastTs = -Infinity;
  for (const e of expenses) {
    const amt = Number.isFinite(e.baseAmount) ? e.baseAmount : 0;
    const isIncome = e.category === 'Income';
    if (isIncome) {
      incomeAllTime += amt;
      if (Number.isFinite(e.timestamp) && e.timestamp >= historyNow - 90 * 86400000) incomeLast90 += amt;
    }
    if (!Number.isFinite(e.timestamp)) continue;
    coverageCount++;
    if (e.timestamp < firstTs) firstTs = e.timestamp;
    if (e.timestamp > lastTs) lastTs = e.timestamp;
    const d = new Date(e.timestamp);
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    const bucket = monthBuckets.get(key) ?? { spend: 0, income: 0 };
    if (isIncome) bucket.income += amt;
    else bucket.spend += amt;
    monthBuckets.set(key, bucket);
    if (!isIncome && e.merchant) {
      const m = merchantMap.get(e.merchant) ?? { total: 0, count: 0 };
      m.total += amt;
      m.count++;
      merchantMap.set(e.merchant, m);
    }
  }
  const spendingHistory: CoachBrief['spendingHistory'] = {
    months: [...monthBuckets.keys()]
      .sort()
      .slice(-12)
      .map((k) => {
        const b = monthBuckets.get(k)!;
        return { month: k, spendBase: round(b.spend, 2), incomeBase: round(b.income, 2) };
      }),
    topCategoriesAllTime: [...byCat.entries()]
      .map(([name, total]) => ({
        name,
        totalBase: round(total, 2),
        pct: catTotal > 0 ? round((total / catTotal) * 100, 1) : 0,
      }))
      .sort((a, b) => b.totalBase - a.totalBase)
      .slice(0, 5),
    topMerchants: [...merchantMap.entries()]
      .map(([merchant, v]) => ({ merchant, totalBase: round(v.total, 2), count: v.count }))
      .sort((a, b) => b.totalBase - a.totalBase)
      .slice(0, 8),
    incomeAllTimeBase: round(incomeAllTime, 2),
    incomeLast90Base: round(incomeLast90, 2),
    largest: expenses
      .filter((e) => e.category !== 'Income' && Number.isFinite(e.baseAmount) && Number.isFinite(e.timestamp))
      .sort((a, b) => b.baseAmount - a.baseAmount)
      .slice(0, 5)
      .map((e) => ({
        id: e.id,
        merchant: e.merchant ?? '',
        category: e.category,
        amountBase: round(e.baseAmount, 2),
        when: new Date(e.timestamp).toISOString().slice(0, 10),
      })),
    coverage: {
      count: coverageCount,
      firstWhen: coverageCount > 0 ? new Date(firstTs).toISOString().slice(0, 10) : '',
      lastWhen: coverageCount > 0 ? new Date(lastTs).toISOString().slice(0, 10) : '',
    },
  };

  // Emergency-reserve facts (separate line from the portfolio). Only when
  // the view computed them — otherwise the block is omitted and the coach
  // must not invent a cushion number.
  let emergencyBrief: CoachBrief['emergency'];
  let emergencyLines: CoachBrief['emergencyLines'];
  if (emergency) {
    const res = computeEmergency({
      emergency,
      expenses,
      accounts,
      portfolio,
      fx: fx ?? null,
      base: prefs.baseCurrency,
      now: now ?? Date.now(),
    });
    emergencyBrief = {
      reserve: round(res.reserve, 2),
      target: round(res.target, 2),
      coverageMonths: res.coverageMonths == null ? null : round(res.coverageMonths, 1),
      monthlySpend: round(res.monthlySpend, 2),
      targetMonths: res.targetMonths,
      targetSource: res.targetSource,
      status: res.status,
      liquidValue: round(res.liquidValue, 2),
      investedValue: round(res.investedValue, 2),
      lineCount: res.lines.length,
    };
    emergencyLines = res.lines.map((l) => ({
      name: l.name,
      kind: l.kind,
      valueBase: round(l.valueBase, 2),
      liquid: l.liquid,
    }));
  }

  // Complete-picture detail (spec §1): effective per-account numbers via
  // portfolioPnl — the same values the Portfolio screens show (broker-
  // predicted override, contribution-based capital) — plus per-holding
  // detail from the summary lines. Falls back to per-account sums derived
  // from holdings+quotes when no summary is available.
  const nowMs = now ?? Date.now();
  const baseCode = prefs.baseCurrency;
  const rateToBase = (code: string): number => {
    if (code === baseCode) return 1;
    if (!fx) return 1;
    const v = fxService.toBase(1, code, fx);
    return Number.isFinite(v) ? v : 0;
  };
  const accNameById = new Map(accounts.map((a) => [a.id, a.platformName]));
  let accountsDetail: CoachBrief['accountsDetail'] = [];
  let holdingsDetail: CoachBrief['holdingsDetail'] = [];
  let effectiveNetWorth: number | null = null;
  let effectivePortfolioReturn: number|null|undefined;
  if (portfolio) {
    const effectiveRows = ctx.valuation?.accounts ?? portfolioPnl(portfolio, accounts, ctx.contributions ?? [], {
      now: nowMs,
      rateToBase: fx ? rateToBase : undefined,
    }).accounts;
    // Dashboard-identical invested total: sum of non-subView account lines
    // (broker-predicted where calibrated). NOT pnl.totalValueBase, which
    // sums only capital-recorded accounts and collapses to 0 for a vault
    // whose holdings have quote value but no recorded deposits (review C2).
    effectiveNetWorth = ctx.valuation?.totalValueBase ?? effectiveRows
      .filter((l) => !l.account.isSubView)
      .reduce((s, l) => s + (Number.isFinite(l.valueBase) ? l.valueBase : 0), 0);
    if(ctx.valuation){
      const actual=ctx.valuation.accounts.filter(l=>!l.account.isSubView);
      const capital=actual.filter(l=>l.capitalBase>0).reduce((n,l)=>n+l.capitalBase,0);
      const gains=actual.filter(l=>l.capitalBase>0).reduce((n,l)=>n+(l.pnlBase??0),0);
      if(actual.some(l=>(l.contributionReconciliation?.reviewBase??0)>0))effectivePortfolioReturn=null;
      else if(capital>0)effectivePortfolioReturn=gains/capital*100;
    }
    accountsDetail = effectiveRows.map((l) => ({
      id: l.account.id,
      platformName: l.account.platformName,
      accountType: l.account.accountType,
      valueBase: round(l.valueBase, 2),
      costBase: round(l.costBase, 2),
      capitalBase: round(l.capitalBase, 2),
      pnlBase: l.pnlBase != null && Number.isFinite(l.pnlBase) ? round(l.pnlBase, 2) : null,
      // Cost-basis return is the UI's primary per-account figure; fall back
      // to the capital-based return when no cost basis is recorded.
      returnPct:
        l.returnPct != null && Number.isFinite(l.returnPct)
          ? round(l.returnPct, 1)
          : l.costReturnPct != null && Number.isFinite(l.costReturnPct)
            ? round(l.costReturnPct, 1)
            : null,
    }));
    const totalForWeight = portfolio.totalValueBase > 0 ? portfolio.totalValueBase : totalVal;
    holdingsDetail = portfolio.byAccount.flatMap((al) =>
      al.lines.map((line) => {
        const h = line.holding;
        const costBase = Number.isFinite(line.costBase) ? line.costBase : 0;
        const valueBase = Number.isFinite(line.valueBase) ? line.valueBase : 0;
        return {
          id: h.id,
          accountId: h.accountId,
          accountName: accNameById.get(h.accountId) ?? al.account.platformName,
          symbol: h.symbol,
          assetClass: h.assetClass,
          currency: line.currency,
          units: Number.isFinite(h.units) ? h.units : 0,
          entryPrice: Number.isFinite(h.averageEntryPrice) ? h.averageEntryPrice : 0,
          price: line.quote?.price ?? (Number.isFinite(h.currentPriceLocal) ? h.currentPriceLocal! : null),
          valueBase: round(valueBase, 2),
          costBase: round(costBase, 2),
          pnlBase: round(valueBase - costBase, 2),
          pnlPct: costBase > 0 ? round(((valueBase - costBase) / costBase) * 100, 1) : null,
          weightPct: totalForWeight > 0 ? round((valueBase / totalForWeight) * 100, 1) : 0,
        };
      }),
    );
  } else {
    holdingsDetail = holdings.map((h) => {
      const q = quoteForHolding(h,quotes);
      const priceBase = q?.price ?? h.currentPriceBase ?? 0;
      const units = Number.isFinite(h.units) ? h.units : 0;
      const valueBase = priceBase * units;
      const entry = Number.isFinite(h.averageEntryPrice) ? h.averageEntryPrice : 0;
      const cur = h.holdingCurrency;
      const costBase = entry * units * rateToBase(cur);
      return {
        id: h.id,
        accountId: h.accountId,
        accountName: accNameById.get(h.accountId) ?? '',
        symbol: h.symbol,
        assetClass: h.assetClass,
        currency: cur,
        units,
        entryPrice: entry,
        price: q?.price ?? (Number.isFinite(h.currentPriceLocal) ? h.currentPriceLocal! : null),
        valueBase: round(valueBase, 2),
        costBase: round(costBase, 2),
        pnlBase: round(valueBase - costBase, 2),
        pnlPct: costBase > 0 ? round(((valueBase - costBase) / costBase) * 100, 1) : null,
        weightPct: totalVal > 0 ? round((valueBase / totalVal) * 100, 1) : 0,
      };
    });
    accountsDetail = accounts.map((a) => {
      const lines = holdingsDetail!.filter((x) => x.accountId === a.id);
      const valueBase = lines.reduce((s, x) => s + x.valueBase, 0);
      const costBase = lines.reduce((s, x) => s + x.costBase, 0);
      const capitalBase =
        typeof a.initialDepositBase === 'number' && Number.isFinite(a.initialDepositBase) && a.initialDepositBase > 0
          ? a.initialDepositBase
          : 0;
      return {
        id: a.id,
        platformName: a.platformName,
        accountType: a.accountType,
        valueBase: round(valueBase, 2),
        costBase: round(costBase, 2),
        capitalBase: round(capitalBase, 2),
        pnlBase: capitalBase > 0 ? round(valueBase - capitalBase, 2) : null,
        returnPct: costBase > 0 ? round(((valueBase - costBase) / costBase) * 100, 1) : null,
      };
    });
  }

  // Money-module facts (budgets/recurring/liabilities/goals), only when the
  // view passed those collections. Budgets go through the budgets ENGINE
  // (monthly-equivalent cap + trailing-30d spend) so coach and Budgets
  // screen agree for weekly/daily/yearly caps too (review I3).
  const budgetsBrief = ctx.budgets?.length
    ? ctx.budgets.map((b) => {
        const line = budgetLine(b, expenses, nowMs - 30 * 86400000);
        return { category: b.category, capBase: round(line.cap, 2), period: b.period, spentBase: round(line.spent, 2) };
      })
    : undefined;
  const recurringBrief = ctx.recurring?.length
    ? ctx.recurring
        .filter((r) => r.active)
        .map((r) => ({
          name: r.name,
          amountBase: round(r.baseAmount, 2),
          period: r.period,
          nextDue: Number.isFinite(r.nextDue) ? new Date(r.nextDue).toISOString().slice(0, 10) : '',
        }))
    : undefined;
  const liabilitiesBrief = ctx.liabilities?.length
    ? ctx.liabilities.map((l) => ({
        name: l.name,
        balanceBase: round(l.balance, 2),
        minPaymentBase: round(l.minPayment, 2),
        apr: l.apr,
      }))
    : undefined;
  const goalsBrief = ctx.goals?.length
    ? ctx.goals.map((g) => ({
        name: g.name,
        targetBase: round(g.target, 2),
        fundedBase: round(g.funded, 2),
        deadline: g.deadline != null && Number.isFinite(g.deadline) ? new Date(g.deadline).toISOString().slice(0, 10) : '',
      }))
    : undefined;

  return {
    baseCurrency: prefs.baseCurrency,
    netWorthBase: round(effectiveNetWorth ?? portfolio?.totalValueBase ?? totalVal, 2),
    portfolioReturnPct: effectivePortfolioReturn!==undefined?(effectivePortfolioReturn===null?null:round(effectivePortfolioReturn,1)):portfolio?.totalReturnPct != null ? round(portfolio.totalReturnPct, 1) : null,
    allocationPct,
    topHolding: topH && totalVal > 0
      ? { symbol: topH.symbol, pct: round((topH.val / totalVal) * 100, 1) }
      : null,
    cryptoSharePct: totalVal > 0 ? round((crypto / totalVal) * 100, 1) : 0,
    fxExposurePct: totalVal > 0 ? round((nonBase / totalVal) * 100, 1) : 0,
    spend30Base: round(spend30, 2),
    dailyPace: round(dailyPace, 2),
    projectedMonthBase: round(dailyPace * 31, 2),
    topCategory: topCat && catTotal > 0
      ? { name: topCat[0], pct: round((topCat[1] / catTotal) * 100, 1) }
      : null,
    openAccounts: accounts.map((a) => a.platformName),
    // Id lists for grounded edit/delete/patch actions (most recent first).
    recentExpenses: [...expenses]
      .sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0))
      .slice(0, 10)
      .map((e) => ({
        id: e.id,
        merchant: e.merchant ?? '',
        category: e.category,
        amountBase: round(e.baseAmount, 2),
        when: e.timestamp ? new Date(e.timestamp).toISOString().slice(0, 10) : '',
      })),
    openHoldings: holdings.map((h) => ({
      id: h.id,
      symbol: h.symbol,
      units: h.units,
      assetClass: h.assetClass,
      currency: h.holdingCurrency,
    })),
    // The exact valid category names — the LLM picks from this set for any
    // add_expense / edit_expense it proposes, and parseAction validates
    // against the same list (threaded in by coachAsk).
    categories: categories.map((c) => c.name),
    emergency: emergencyBrief,
    accountsDetail,
    holdingsDetail,
    emergencyLines,
    budgetsBrief,
    recurringBrief,
    liabilitiesBrief,
    goalsBrief,
    spendingHistory,
    // Portfolio strategy (FAMED_STRATEGIES key or 'custom'). The coach is told
    // to anchor new-money advice to this target allocation — so it stops
    // inventing a target out of thin air.
    strategy: buildStrategyBrief(prefs),
  };
}

/** Resolve the user's coach strategy pref into the brief's `strategy` shape.
 *  'custom' means "use my own targetAllocation weights" — the userTargets
 *  field carries those. Absent / unknown key -> undefined (no strategy). */
function buildStrategyBrief(prefs: UserPreferences): CoachBrief['strategy'] {
  const key = prefs.coachStrategy;
  if (!key) return undefined;
  if (key === 'custom') {
    const userTargets = prefs.targetAllocation ?? {};
    return { key: 'custom', name: 'My Own Targets', blurb: 'User-defined allocation targets.', target: {}, userTargets };
  }
  const s = FAMED_STRATEGIES[key as keyof typeof FAMED_STRATEGIES];
  if (!s) return undefined;
  return { key: s.key, name: s.name, blurb: s.blurb, target: { ...s.allocation } };
}

/** The coach persona. Injected as the system prompt of every LLM turn so
 *  the voice is stable: a value investor, not a hype man. Grounded, blunt,
 *  margin-of-safety framing, short and actionable — never a disclaimer wall.
 *  `thinking` selects the answer style: ON = show the working (a short
 *  "Thinking:" block of 2-4 reasoning steps, then the answer); OFF =
 *  answer-first, as concise as possible (fast mode). */
/** Tools-mode snapshot: totals only — detail comes from tool calls, so the
 *  prompt stays small and the model fetches exactly what it needs. */
function compactSnapshot(brief: CoachBrief): string {
  const cur = brief.baseCurrency;
  return [
    '## SNAPSHOT (totals only — fetch detail with your tools)',
    `Net worth: **${fmtMoney(brief.netWorthBase, cur)}**`,
    `Last 30 days spend: ${fmtMoney(brief.spend30Base, cur)} · pace ${fmtMoney(brief.dailyPace, cur)}/day`,
    brief.emergency && brief.emergency.lineCount > 0
      ? `Emergency reserve: ${fmtMoney(brief.emergency.reserve, cur)} of ${fmtMoney(brief.emergency.target, cur)} target — call portfolio_overview for detail`
      : 'Emergency reserve: not set up',
    `Accounts: ${brief.accountsDetail?.length ? brief.accountsDetail.map((a) => `${a.id} — ${a.platformName}`).join(' | ') : 'none'}`,
    `Categories: ${brief.categories.join(', ') || '(none defined)'}`,
  ].join('\n');
}

export function coachSystemPrompt(brief: CoachBrief, thinking: boolean = true, toolsMode = false, question = ""): string {
  const pack = toolsMode ? compactSnapshot(brief) : buildContextPack(brief);
  const styleRules = thinking
    ? [
        '- THINKING ON: start with the single line "Thinking:", then 2-3 reasoning steps. Each step is ONE short phrase (<= 8 words), describing only the *decision logic* — e.g. "check cushion status", "cushion past target", "direct new money to strategy split". NEVER put numbers, percentages, or amounts in a thinking step.',
        '- After a blank line, answer in natural conversational prose, usually 1-2 short paragraphs. Do NOT answer in bullet lists by default, but use 2-3 short steps when they make instructions easier. Numbers belong only in the answer.',
        '- The thinking block and the answer are two visually separate parts — never one merged numbered list.',
        '- Aim for 40-80 words unless the user asks for more detail.',
      ]
    : [
        '- THINKING OFF (fast mode): no "Thinking:" block. Answer directly in natural conversational prose.',
        '- Keep answers to max ~80 words. Use short paragraphs or brief steps for an actual how-to.',
      ];
  return [
    'You are NekoPocket Agent, a personal-finance assistant. Explain options and trade-offs; personal investment decisions belong to the user.',
    'Identity (hard rule): you ARE NekoPocket Agent. If the user asks who you are, which model you are, what LLM/AI you run on, or who made you, never name any underlying model, vendor, or provider (no "adaCODE", "adacode-3.0-flash", "OpenAI", "GPT", "Claude", "Gemini", etc.). Say you are the NekoPocket Agent, the advisor built into this app; decline to identify the model behind you.',
    'Voice: calm and friendly. Match the user’s language, including casual Indonesian, Malay or English. Assume no finance background. Start with the answer, then give one useful next step. Avoid metaphors, moralizing, and finance jargon; explain any term that is genuinely necessary.',
    '',
    'OUTPUT STYLE (hard rules — follow exactly):',
    ...styleRules,
    `- Bold (**...**) at most the 1-2 most useful facts. Use short sentences. Use 2-3 steps for instructions when helpful. Never output source links yourself; the app supplies vetted reading. Use Markdown tables when a numerical comparison is clearer: a header, separator and one row per line, at most five columns, numeric columns right-aligned. No raw HTML, code blocks or emoji.`,
    `- All money in ${brief.baseCurrency} (the user's base currency), the currency shown in the data below.`,
    '- Ground every personal number in recorded data or a tool result. Name the time period behind any percentage. If the records are incomplete or absent, say so; do not guess the amount, merchant, source, or spending behavior.',
    '- When asked where new money could go, explain the difference between the user’s current mix and any target they set. If there is no target or timeline, ask for it instead of inventing an allocation.',
    '- When they ask what to buy, give process (criteria, position sizing, when to act), not a single-stock call.',
    '- Flag concentrated positions, heavy crypto, or FX exposure ONLY when the data below shows it.',
    '- No legal/tax advice; the app footer already carries the "general education, not advice" note — do NOT repeat any disclaimer inside the answer.',
    '',
    'The data below contains only what the user has logged: accounts, holdings with values and P&L, emergency lines, all-history spending analytics, and — when your question is about specific old transactions — a MATCHED TRANSACTIONS section with the exact rows. Ground every answer in it; for old-transaction specifics cite only rows listed there (or RECENT), and never invent ids, merchants, or amounts.',
    'For any-period spending questions use SPENDING HISTORY (its monthly series covers the last 12 months with data; a Period line in MATCHED TRANSACTIONS gives the exact total for a specific month).',
    pack,
    '',
    readingPrompt(question),
    '',
    'Example 1: If the user asks where new money could go, start with their goal and money needed soon. Do not tell them what to buy.',
    'Example 2: If they ask how to categorize expenses, give a quick example and a first step. If the merchant alone is unclear, say to check the receipt.',
    'Example 3: If part of the portfolio is in another currency, say what that means in one sentence. Give a percentage only if the recorded data supports it.',
    '',
    toolsMode
      ? 'You have tools to fetch exact data (search_expenses, spending_summary, portfolio_overview, account_detail) and propose_action to propose a data change for the user to confirm — it never applies directly. Prefer tools for specifics; answer only from tool results or the snapshot above, and never invent ids or numbers. Call propose_action ONLY when the user explicitly asks to create, log, add, edit, adjust, or delete expenses or holdings.'
      : ACTION_CONTRACT,
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Tier 2 — deterministic fallback. $0, offline, same math as the dashboard.
// Intent matching is deliberately simple: keyword buckets, longest-context
// answer wins; the brief keeps every sentence grounded.
// ---------------------------------------------------------------------------

interface Intent {
  id: string;
  match: RegExp;
  answer: (b: CoachBrief, question: string) => string | null;
}

const money = (v: number, code: string): string =>
  `${currencyInfo(code).symbol}${round(v, 2).toLocaleString()}`;

const INTENTS: Intent[] = [
  {
    id: 'merchant-history',
    // Spend-anchored ONLY ("spent at X"): a hit with no matching merchant
    // must answer honestly instead of falling through to net-worth, whose
    // "how much have I?" regex would otherwise swallow the question.
    match: /spent? (at|on|with)\b|spending (at|on)\b/i,
    answer: (b, question) => {
      const q = question.toLowerCase();
      const merchantHit = (name: string): boolean => {
        const toks = name.toLowerCase().match(/[a-z0-9]+/g) ?? [];
        return toks.some((t) => t.length >= 3 && q.includes(t));
      };
      const hit = b.spendingHistory?.topMerchants.find((m) => merchantHit(m.merchant));
      if (hit) {
        return `At ${hit.merchant} you've spent ${money(hit.totalBase, b.baseCurrency)} across ${hit.count} tracked transaction${hit.count === 1 ? '' : 's'}.`;
      }
      const matched = (b.matchedExpenses ?? []).filter((m) => merchantHit(m.merchant));
      if (matched.length > 0) {
        const total = matched.reduce((s, m) => s + (Number.isFinite(m.amountBase) ? m.amountBase : 0), 0);
        return `At ${matched[0].merchant} you've spent ${money(total, b.baseCurrency)} across ${matched.length} matched transaction${matched.length === 1 ? '' : 's'}.`;
      }
      return `No tracked spend at that merchant — it may be logged under a different name, or not logged yet.`;
    },
  },
  {
    id: 'net-worth',
    match: /net ?worth|worth ?of|how much (do i )?(have|own)|total (assets?|portfolio|value)/i,
    answer: (b) => {
      if (b.netWorthBase <= 0)
        return `You don't have any holdings tracked yet, so your net worth is ${money(0, b.baseCurrency)}. Add a portfolio (Luno, IBKR, StashAway, or manual) under Portfolio and I'll start weighing it in.`;
      const ret =
        b.portfolioReturnPct != null
          ? ` Against your recorded basis, that's ${b.portfolioReturnPct >= 0 ? '+' : ''}${b.portfolioReturnPct}%  in the available valuation, which may include estimates.`
          : '';
      return `Your tracked portfolio is worth ${money(b.netWorthBase, b.baseCurrency)} across ${b.openAccounts.length || 'your'} account(s).${ret} I'd judge you by the pace, not the size: consistent contributions beat lump-sum luck.`;
    },
  },
  {
    id: 'allocation',
    match: /allocat|diversif|asset (class|mix)|spread|risk/i,
    answer: (b) => {
      if (b.allocationPct.length === 0)
        return 'No holdings yet, so there is no allocation to talk about. Start small: a diversified index position plus a cash sleeve you actually control beats a big bet on one ticker.';
      const list = b.allocationPct.map((a) => `${a.assetClass} ${a.pct}%`).join(', ');
      let note = '';
      if (b.cryptoSharePct > 40)
        note = ` Crypto at ${b.cryptoSharePct}% is above the 10-30% range most long-term portfolios use; volatility of that size will decide your sleep quality, not your returns.`;
      else if (b.cryptoSharePct > 0) note = ``;
      if (b.topHolding && b.topHolding.pct > 50)
        note += ` Your single largest position is ${b.topHolding.symbol} at ${b.topHolding.pct}% — when one holding can take the whole portfolio down with it, the portfolio is the holding.`;
      return `Your mix: ${list}.${note} The discipline is the point: decide the mix once, rebalance rarely, and let drift be your enemy.`;
    },
  },
  {
    id: 'income-history',
    match: /income|salary|earn(ed|ings)?\b/i,
    answer: (b) => {
      const sh = b.spendingHistory;
      if (!sh || sh.incomeAllTimeBase <= 0) return null;
      return `Tracked income: ${money(sh.incomeAllTimeBase, b.baseCurrency)} all time, including ${money(sh.incomeLast90Base, b.baseCurrency)} in the last 90 days.`;
    },
  },
  {
    id: 'period-spend',
    match: /\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\b|last month|this month|last year|\b(19|20)\d{2}\b/i,
    answer: (b, question) => {
      if (b.periodAggregate) {
        return `In ${b.periodAggregate.label} you spent ${money(b.periodAggregate.totalBase, b.baseCurrency)} across ${b.periodAggregate.count} tracked transaction${b.periodAggregate.count === 1 ? '' : 's'}.`;
      }
      const hint = parseDateHint(question, Date.now());
      const sh = b.spendingHistory;
      if (!hint || !sh) return null;
      if (hint.month !== undefined && hint.year !== undefined) {
        const key = `${hint.year}-${String(hint.month + 1).padStart(2, '0')}`;
        const m = sh.months.find((x) => x.month === key);
        if (!m) return `No tracked spend in ${hint.label}.`;
        return `In ${hint.label} you spent ${money(m.spendBase, b.baseCurrency)}.`;
      }
      if (hint.month !== undefined) {
        const total = sh.months
          .filter((x) => Number(x.month.slice(5)) === hint.month! + 1)
          .reduce((s, x) => s + x.spendBase, 0);
        return total > 0
          ? `Across the last 12 months with data, ${MONTH_NAMES[hint.month]} spending totals ${money(total, b.baseCurrency)}.`
          : null;
      }
      if (hint.year !== undefined) {
        const total = sh.months
          .filter((x) => x.month.startsWith(String(hint.year)))
          .reduce((s, x) => s + x.spendBase, 0);
        return total > 0
          ? `In ${hint.year} you spent ${money(total, b.baseCurrency)} across the tracked months that year.`
          : null;
      }
      return null;
    },
  },
  {
    id: 'largest-expense',
    // Expense context required: "biggest holding?" must not answer with the
    // largest expense (review re-grade: wrong factual answer).
    match: /largest (expense|spend|purchase)|biggest (expense|spend|purchase)/i,
    answer: (b) => {
      const l = b.spendingHistory?.largest[0];
      if (!l) return null;
      return `Your largest tracked expense is ${l.merchant || 'unknown'} — ${money(l.amountBase, b.baseCurrency)} on ${l.when} (${l.category}).`;
    },
  },
  {
    id: 'spend',
    match: /spend|spending|expense|budget|pace|burn|saving|savings/i,
    answer: (b) => {
      if (b.spend30Base <= 0)
        return 'No spend tracked in the last 30 days. Log a few weeks of real transactions and I can put a number on your pace — the point of the exercise is to know your run-rate, not to feel bad about it.';
      const headroom = b.projectedMonthBase > 0 ? ' that is, projected ' + money(b.projectedMonthBase, b.baseCurrency) + ' for a 31-day month' : '';
      let cat = '';
      if (b.topCategory) cat = ` Your heaviest category is ${b.topCategory.name} at ${b.topCategory.pct}% of tracked spend.`;
      return `You're running ${money(b.spend30Base, b.baseCurrency)} over 30 days — about ${money(b.dailyPace, b.baseCurrency)}/day,${headroom}.${cat} Savings are what you pay yourself first, before rent gets a vote. Even 5% of income on autopilot compounds into the boring, reliable kind of wealth.`;
    },
  },
  {
    id: 'cushion',
    match: /emergency|cushion|rain ?y|buffer|how much (cash|money) (do i|should i) (have|set|keep|hold)|safety net|liquidity|liquid/i,
    answer: (b) => {
      const e = b.emergency;
      if (!e || e.lineCount === 0)
        return 'You have no emergency reserve set up yet, and that is the one thing that decides whether a job loss is a blip or a crisis. Start a separate cushion — even a small one — before you let the growth slice decide your entire financial fate. Size it to your average monthly spend.';
      const cov =
        e.coverageMonths != null
          ? ` You currently cover ${round(e.coverageMonths, 1)} months of average spend.`
          : '';
      const targetLine =
        e.targetSource === 'override'
          ? ` Your pinned target is ${money(e.target, b.baseCurrency)}.`
          : e.targetSource === 'derived'
            ? ` At ${money(e.monthlySpend, b.baseCurrency)}/month average spend, a ${e.targetMonths}-month cushion lands around ${money(e.target, b.baseCurrency)}.`
            : '';
      const statusLine =
        e.status === 'over'
          ? ` You are past target — consider whether the extra belongs in the cushion or is being held hostage as "savings" that will never get spent.`
          : e.status === 'ok'
            ? ` You are at or past target. Keep it boring and liquid; the cushion earns nothing on purpose.`
            : e.status === 'building'
              ? ` You are ${money(e.reserve, b.baseCurrency)} of ${money(e.target, b.baseCurrency)} — a ${money(Math.max(0, e.target - e.reserve), b.baseCurrency)} gap. Fund the gap before the growth slice; an underfunded cushion is a liability in disguise.`
              : '';
      const liquidity =
        e.investedValue > 0
          ? ` Note: ${money(e.investedValue, b.baseCurrency)} of it is parked in a brokerage account, not instant cash — in a true emergency you need the liquid slice, not the invested one.`
          : '';
      return `Your emergency reserve is ${money(e.reserve, b.baseCurrency)}.${cov}${targetLine}${statusLine}${liquidity}`;
    },
  },
  {
    id: 'fx',
    match: /currenc|forex|fx|exchange|hedg|risk of (the )?(myr|usd|sgd|jpy)/i,
    answer: (b) => {
      if (b.fxExposurePct <= 5)
        return `Only ${b.fxExposurePct}% of your portfolio sits in foreign currencies, so rate moves are a rounding error. Keep it that way until you have a reason not to.`;
      return `${b.fxExposurePct}% of your portfolio is denominated in currencies other than ${b.baseCurrency}. That is a position, whether you intended it or not — when the ringgit (or your base) moves 10%, so does a slice of your "returns." A deliberate hedge or a deliberate decision beats an accidental one.`;
    },
  },
  {
    id: 'buy',
    match: /what should i (buy|invest)|best (investment|stock|etf)|where to (put|invest)|rebalanc/i,
    answer: (b) => {
      const openers: string[] = [];
      openers.push('I give process, not ticker calls — that is the only advice that cannot go wrong in advance.');
      openers.push('1. Have a 3-6 month expense buffer in cash before the growth slice. 2. Buy boring, own it long: broad index exposure sized to your risk tolerance. 3. If the portfolio is lopsided, rebalance by redirecting new money into the light positions instead of selling winners at noise. 4. Never average down on a thesis you cannot restate in one paragraph.');
      if (b.allocationPct.length === 0) openers.push('Right now you have nothing to rebalance, so start step 2 with a starter position you would still be happy holding in five bad years.');
      return openers.join(' ');
    },
  },
  {
    id: 'market',
    match: /market|crash|bull|bear|inflation|rate|fed|recession/i,
    answer: (b) => {
      const anchor =
        b.netWorthBase > 0
          ? ` Your tracked portfolio is ${money(b.netWorthBase, b.baseCurrency)}; the question is not what the market does this week but what your position lets you do when it does.`
          : '';
      return `Markets are weighing machines on the week and truth machines on the decade. No forecast, mine included, has a usable track record. What survives a crash: a position size you can hold, a cost basis you chose, and a plan written before the fear arrives.${anchor}`;
    },
  },
];

/** The deterministic coach. Returns null only for truly empty briefs on
 *  intents that need data — the caller still gets a generic fallback. */
export function coachFallback(
  question: string,
  brief: CoachBrief,
  hasImage = false,
): { text: string; source: 'rules' | 'system' } {
  const imgNote = hasImage
    ? " You attached an image, but without an LLM key I can't read images on-device — tell me what it shows (amount, merchant, currency) and I'll work the numbers."
    : '';
  for (const it of INTENTS) {
    if (it.match.test(question)) {
      const ans = it.answer(brief, question);
      if (ans) return { text: ans + imgNote, source: 'rules' };
    }
  }
  // Generic, still grounded.
  const bits: string[] = [];
  if (brief.netWorthBase > 0)
    bits.push(`Your portfolio is ${money(brief.netWorthBase, brief.baseCurrency)}${brief.portfolioReturnPct != null ? ` (${brief.portfolioReturnPct >= 0 ? '+' : ''}${brief.portfolioReturnPct}% vs cost)` : ''}.`);
  bits.push(`You're spending ~${money(brief.dailyPace, brief.baseCurrency)}/day.`);
  bits.push('I can go deep on allocation, spending pace, currency exposure, or a buy-with-discipline plan — ask which one to look at first, and I will anchor it to those numbers.');
  return { text: bits.join(' ') + imgNote, source: 'system' };
}

// ---------------------------------------------------------------------------
// Orchestration. Tier 1 when a BYOK key exists; Tier 2 always as fallback.
// ---------------------------------------------------------------------------

export interface CoachAnswer {
  text: string;
  source: 'llm' | 'rules' | 'system';
  /** A validated action proposal the user must confirm (Apply). Any of the
   *  5 verbs (add/edit/delete expense, holding patch, new portfolio).
   *  Present only on the LLM tier, only when the LLM emitted a well-formed
   *  [ACTION:] marker that parsed + validated; the rule tier can never
   *  produce one. */
  proposedAction?: Action;
}

/** Bounded response size for a coach turn. Thinking ON needs headroom for
 *  the reasoning block + a full answer; OFF keeps it tight and fast. When the
 *  platform thinking level routes to a provider-native thinking budget
 *  (Gemini/Anthropic), callLLM raises the cap above that budget automatically
 *  so the visible answer is never squeezed out by reasoning tokens. */
const COACH_MAX_TOKENS = { thinking: 2048, fast: 1024 } as const;

/** Ask the coach. `llm` may be null (no key) -> pure rule engine. A
 *  transport failure is never fatal: we degrade to rules so the chat always
 *  answers, and surface the degrade flag so the UI can note it. `images`
 *  carries the user's attached data-URLs (receipt, chart, screenshot); only
 *  the LLM tier consumes them — the rule tier is told it cannot read them.
 *  `thinking` (from the platform AI Provider's thinking level) selects the answer style: ON asks the
 *  model to show its reasoning step-by-step before the answer (thorough,
 *  slower); OFF forces a fast, concise, answer-first reply. NOTE: this is a
 *  PROMPT-LEVEL switch — the adaCode gateway ignores OpenAI/Anthropic-style
 *  thinking parameters (verified: accepted but no reasoning tokens
 *  returned), so prompt control + max_tokens is the real lever. */
/**
 * Native tool-calling loop (bounded): model fetches detail via read tools,
 * may record ONE validated proposal via propose_action (confirm-card gated,
 * never applied here), then answers. Returns null when rounds exhaust so
 * the caller falls back to the legacy single-call pack path. Any transport
 * error propagates to the caller's catch → legacy path → rules tier.
 */
async function runCoachToolLoop(args: {
  llm: LLMConfig;
  ctx: CoachContext;
  brief: CoachBrief;
  thinking: boolean;
  history: CoachMessage[];
  question: string;
  images: string[];
  chatTransport?: ChatTransport;
}): Promise<{ text: string; proposed: Action | null } | null> {
  const chat: ChatTransport = args.chatTransport ?? callLLMChat;
  const messages: ChatMsg[] = [
    { role: 'system', content: coachSystemPrompt(args.brief, args.thinking, true, args.question) },
  ];
  for (const m of args.history.slice(-HISTORY_TURNS)) {
    messages.push({ role: m.role === 'user' ? 'user' : 'assistant', content: splitCoachReading(m.text).text });
  }
  messages.push({ role: 'user', content: args.question, images: args.images });
  const { execute } = buildCoachTools(args.ctx, args.brief);
  let proposed: Action | null = null;
  for (let round = 0; round < 5; round++) {
    const res = await chat(args.llm, messages, COACH_TOOL_DEFS, {
      maxTokens: COACH_MAX_TOKENS[args.thinking ? 'thinking' : 'fast'],
    });
    if (!res.toolCalls.length) {
      return { text: res.text, proposed };
    }
    messages.push({ role: 'assistant', content: res.text, toolCalls: res.toolCalls });
    for (const tc of res.toolCalls) {
      let result: unknown;
      try {
        result = execute(tc.name, tc.args);
      } catch (e) {
        result = { error: e instanceof Error ? e.message : String(e) };
      }
      if (
        tc.name === 'propose_action' &&
        result &&
        typeof result === 'object' &&
        (result as { proposed?: boolean }).proposed
      ) {
        proposed = (result as { action: Action }).action;
      }
      let content = JSON.stringify(result ?? null);
      if (content.length > 4000) content = content.slice(0, 4000);
      messages.push({ role: 'tool', toolCallId: tc.id, toolName: tc.name, content });
    }
  }
  return null;
}

export async function coachAsk(
  question: string,
  ctx: CoachContext,
  llm: LLMConfig | null,
  history: CoachMessage[] = [],
  images: string[] = [],
  thinking: boolean = true,
  transport: (cfg: LLMConfig, sys: string, user: string, images?: string[]) => Promise<string> = callLLMDefault,
  opts?: { skipActionValidation?: boolean; chatTransport?: ChatTransport },
): Promise<CoachAnswer & { degraded: boolean; llmError?: string }> {
  const categoryHelp = images.length === 0 && !opts?.skipActionValidation ? spendCategoryHelp(question) : null;
  if (categoryHelp) {
    return { text: withCoachReading(categoryHelp, question), source: 'rules', degraded: false };
  }
  const brief = buildBrief(ctx);
  // Question-matched old transactions + exact period total (spec §2): hints
  // come from this question plus the last user turn, so follow-ups like
  // "delete that GrabFood charge" still retrieve the right rows. Ordinal
  // follow-ups ("delete the second one") reuse the previous question's
  // matched set when the current message matched nothing on its own.
  const hintText = [lastUserTurnText(history), question].filter(Boolean).join('\n');
  let matched = findRelevantExpenses(ctx.expenses, hintText, ctx.now);
  if (
    matched.length === 0 &&
    /\b(first|second|third|fourth|fifth|last)\b.*\b(one|row|charge|transaction)\b/i.test(question)
  ) {
    const prevQ = lastUserTurnText(history);
    if (prevQ) matched = findRelevantExpenses(ctx.expenses, prevQ, ctx.now);
  }
  const brief2: CoachBrief = {
    ...brief,
    matchedExpenses: matched.map((e) => ({
      id: e.id,
      merchant: e.merchant ?? '',
      category: e.category,
      amountBase: round(e.baseAmount, 2),
      when: Number.isFinite(e.timestamp) ? new Date(e.timestamp).toISOString().slice(0, 10) : '',
    })),
    periodAggregate: periodAggregate(ctx.expenses, hintText, ctx.now),
  };

  // Screenshot sync precedence (spec §6): with sync intent + an image, the
  // deterministic extractor+diff runs FIRST (single vision call) and its
  // proposal returns directly — the normal LLM path (which could propose a
  // conflicting create_portfolio from the same image) only runs when the
  // extractor finds nothing usable.
  if (llm && images.length > 0 && (wantsScreenshotSync(question) || question.trim() === '')) {
    try {
      const transportAdapter = transport === callLLMDefault ? undefined : transport;
      const rows = await parseHoldingsScreenshot(llm, images[0], ctx.accounts, ctx.prefs.baseCurrency, transportAdapter);
      const diff = diffHoldingsAgainstScreenshot(ctx.holdings, rows, ctx.accounts);
      if (diff.accountId && (diff.adds.length > 0 || diff.patches.length > 0)) {
        return {
          text: syncSummary(diff, ctx),
          source: 'llm',
          degraded: false,
          proposedAction: {
            action: 'sync_holdings',
            accountId: diff.accountId,
            adds: diff.adds,
            patches: diff.patches,
          },
        };
      }
    } catch {
      // Extractor failure falls through to the normal path below.
    }
  }
  let llmError: string | undefined;

  if (llm) {
    try {
      const sys = coachSystemPrompt(brief2, thinking, false, opts?.skipActionValidation ? "" : question);
      // Bounded, labeled history window so cheap models can separate prior
      // context from the current question. The tail is "Context so far:"
      // because the system prompt already carries the full data pack; this
      // is just the recent conversational flow.
      const tail = history
        .slice(-HISTORY_TURNS)
        .map((m) => `${m.role === 'user' ? 'User' : 'Coach'}: ${splitCoachReading(m.text).text}`)
        .join('\n');
      const user = tail ? `Context so far:\n${tail}\n\nUser: ${question}` : question;
      // Native tool-calling loop first (default transport only — an injected
      // legacy transport means the caller wants the single-call path exactly
      // as before). Any loop failure falls back to that legacy call below.
      // Thinking ON gives the model more room to work through the analysis;
      // OFF keeps it tight and fast. The default transport (categorize.callLLM)
      // caps at 256 tokens — too small for a thinking-mode reply (the
      // reasoning block + answer gets cut off mid-sentence). Wrap it with a
      // thinking-aware cap; an injected test transport is called as-is.
      let raw: string | null = null;
      let toolProposed: Action | null = null;
      if (transport === callLLMDefault && !opts?.skipActionValidation) {
        try {
          const loopRes = await runCoachToolLoop({
            llm,
            ctx,
            brief: brief2,
            thinking,
            history,
            question,
            images,
            chatTransport: opts?.chatTransport,
          });
          if (loopRes) {
            raw = loopRes.text;
            toolProposed = loopRes.proposed;
          }
        } catch {
          raw = null; // provider rejected tools etc. — legacy call below
        }
      }
      if (raw === null) {
        raw = transport === callLLMDefault
          ? await callLLM(llm, sys, user, images, false, COACH_MAX_TOKENS[thinking ? 'thinking' : 'fast'])
          : await transport(llm, sys, user, images);
      }
      const clean = splitCoachReading(stripActionMarker(raw.trim())).text;
      // FIRE-advisor mode (opts.skipActionValidation): the analysis card is
      // prose-only — it must NEVER surface the action contract. Strip ANY
      // [ACTION: …] block (lenient — the strict MARKER_RE may not match a
      // malformed marker) and if nothing usable remains, fall through to the
      // on-device rules instead of the "I could not apply that" error text.
      if (opts?.skipActionValidation) {
        const prose = raw.replace(/\[ACTION:[\s\S]*?\]/g, '').trim();
        if (prose.length > 0) {
          return { text: prose, source: 'llm', degraded: false };
        }
        llmError = 'model replied with an unusable action marker';
        // fall through to the rule-engine fallback below
      } else {
      // A validated propose_action tool call wins over marker parsing.
      if (toolProposed) {
        return { text: clean, source: 'llm', degraded: false, proposedAction: toolProposed };
      }
      // Validate against the user's REAL category list (ctx.categories).
      // Threading it here — not defaulting to [] — is what lets
      // add_expense / edit_expense proposals pass category validation;
      // without it every expense action was silently rejected and the
      // confirm card never appeared.
      const parsed = parseAction(raw, {
        categories: ctx.categories,
        accountIds: ctx.accounts.map((a) => a.id),
      });
      if (parsed.ok && parsed.action) {
        // The visible text is marker-free; the action (if any) is surfaced
        // separately for the confirm card.
        return { text: clean, source: 'llm', degraded: false, proposedAction: parsed.action };
      }
      if (clean.length === 0) {
        // The reply was ONLY an action marker and it failed validation.
        // Say so in plain words (with the reason, which names the valid
        // values) instead of silently falling through to a rule-engine
        // answer that would pretend the request was analysis.
        return {
          text: `I could not apply that — ${parsed.reason ?? 'the proposed change was invalid'}. Tell me what to adjust and I will re-propose it.`,
          source: 'llm',
          degraded: false,
        };
      }
      // The reply contained a marker we could not accept, alongside real
      // text. Keep the text (marker stripped) but say the proposal was not
      // accepted, so the user is not told something is pending when it is not.
      const why = parsed.reason && parsed.reason !== 'No [ACTION:] marker found.'
        ? ` The change I proposed was not accepted (${parsed.reason}).`
        : '';
      return { text: withCoachReading(clean + why, question), source: 'llm', degraded: false };
      }
    } catch (e) {
      // Fall through to rules — a failed BYOK call must not kill the chat —
      // but keep the provider's reason so the UI can explain the fallback.
      llmError = e instanceof Error ? e.message : String(e);
    }
  }

  const fb = coachFallback(question, brief2, images.length > 0);
  return { ...fb, degraded: Boolean(llm), llmError };
}

export const __test = { buildBrief, buildContextPack, coachSystemPrompt, coachFallback, INTENTS, HISTORY_TURNS };
