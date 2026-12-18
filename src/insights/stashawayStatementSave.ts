import type { InvestmentAccount, StashAwayStatementRecord } from '../domain/types';
import { verifiedMonthForAnchor, validStashAwayMonthSummary } from './stashawayMonthlyReport';
import { estimateStatementValue } from './statementValuation';

export type StatementSaveResult =
  | { ok: true; accounts: InvestmentAccount[] }
  | { ok: false; reason: 'invalid-account' | 'same-or-older' | 'different-portfolio' | 'invalid-statement' | 'conflicting-report' };

const normalize = (s: string) => s.replace(/\s+/g, ' ').trim();
const matchesName = (a: string, b: string) => normalize(a).toLowerCase() === normalize(b).toLowerCase();

export function isStashAwayStatementAccount(account: InvestmentAccount, anchor?: StashAwayStatementRecord['anchor']) {
  return account.accountType === 'robo' || (account.accountType === 'cash' && (!anchor || !anchor.holdings.length));
}

export function applyStashAwayStatement(
  accounts: readonly InvestmentAccount[],
  accountId: string,
  input: StashAwayStatementRecord,
): StatementSaveResult {
  const account = accounts.find(a => a.id === accountId);
  if (!account || !isStashAwayStatementAccount(account, input.anchor)) return { ok: false, reason: 'invalid-account' };

  const portfolioName = normalize(input.portfolioName);
  const { anchor, statementUsdMyr } = input;
  // Reuse anchor validation without trying to value from placeholder prices.
  const reportOnly = anchor.statementOnly === true;
  const validation = estimateStatementValue(anchor, { asOf: anchor.asOf, prices: [], rates: [] });
  const currencies = new Set([...anchor.holdings, ...anchor.cash].map(row => row.currency));
  if (!portfolioName || portfolioName.length > 160 ||
    (statementUsdMyr !== null && (!Number.isFinite(statementUsdMyr) || statementUsdMyr <= 0)) ||
    (!reportOnly && (currencies.size !== 1 ||
      [...currencies].some(code => code !== 'USD' && code !== 'MYR') ||
      (statementUsdMyr === null && currencies.has('USD')) ||
      (!validation.estimate && validation.reason === 'invalid-statement') ||
      anchor.holdings.some(h => !/^[A-Z0-9.\-]{1,18}$/.test(h.securityId))))) {
    return { ok: false, reason: 'invalid-statement' };
  }

  const monthly = input.monthSummary === undefined ? undefined : verifiedMonthForAnchor(input.monthSummary, anchor);
  if ((input.monthSummary !== undefined && !monthly) ||
    (reportOnly && (!monthly || !validation.verified || currencies.size !== 0))) return { ok: false, reason: 'invalid-statement' };
  if (account.stashAwayReportPortfolioName && !matchesName(account.stashAwayReportPortfolioName, portfolioName)) {
    return { ok: false, reason: 'different-portfolio' };
  }
  const current = account.stashAwayStatement;
  const newer = !reportOnly && (!current || current.anchor.asOf < anchor.asOf);
  if (current) {
    if (!matchesName(current.portfolioName, portfolioName)) {
      return { ok: false, reason: 'different-portfolio' };
    }
    if (!newer && !monthly) return { ok: false, reason: 'same-or-older' };
    if (current.anchor.asOf === anchor.asOf &&
      (current.anchor.verifiedMyr !== anchor.verifiedMyr || (!reportOnly && current.statementUsdMyr !== statementUsdMyr))) {
      return { ok: false, reason: 'invalid-statement' };
    }
  }

  const existing = Array.isArray(account.stashAwayMonthlyReports)
    ? account.stashAwayMonthlyReports.filter(validStashAwayMonthSummary) : [];
  const existingMonth = monthly && existing.find(m => m.month === monthly.month);
  if (existingMonth && monthly) {
    const same = existingMonth.openingMyrCents === monthly.openingMyrCents &&
      existingMonth.closingMyrCents === monthly.closingMyrCents &&
      existingMonth.netCashFlowMyrCents === monthly.netCashFlowMyrCents &&
      existingMonth.returnMyrCents === monthly.returnMyrCents &&
      existingMonth.feesMyrCents === monthly.feesMyrCents;
    if (!same) return { ok: false, reason: 'conflicting-report' };
    if (!newer) return { ok: false, reason: 'same-or-older' };
  }
  const history = monthly && !existingMonth ? [...existing, monthly]
    .sort((a, b) => b.month.localeCompare(a.month)).slice(0, 24) : undefined;
  if (history && !history.includes(monthly!)) return { ok: false, reason: 'same-or-older' };

  // Project explicitly into the vault shape, without the file, raw PDF text,
  // or unrecognized fields, and keep all existing account values intact.
  const record: StashAwayStatementRecord = {
    portfolioName,
    statementUsdMyr,
    anchor: {
      asOf: anchor.asOf,
      verifiedMyr: anchor.verifiedMyr,
      ...(anchor.noDailyEstimate === true ? { noDailyEstimate: true } : {}),
      holdings: anchor.holdings.map(({ securityId, units, currency }) => ({ securityId, units, currency })),
      cash: anchor.cash.map(({ currency, amount }) => ({ currency, amount })),
    },
  };
  return { ok: true, accounts: accounts.map(a => a.id === accountId ? {
    ...a,
    ...(newer ? { stashAwayStatement: record } : {}),
    ...(history ? { stashAwayMonthlyReports: history, stashAwayReportPortfolioName: portfolioName } : {}),
  } : a) };
}

export type StashAwayStatementPick = { accountId: string; statement: StashAwayStatementRecord };
type BatchResult =
  | { ok: true; accounts: readonly InvestmentAccount[]; saved: number; unchanged: number }
  | { ok: false; reason: Exclude<StatementSaveResult, { ok: true }>['reason'] | 'duplicate-account'; index: number };

export function autoMatchStashAwayStatement(accounts: readonly InvestmentAccount[], statement: StashAwayStatementRecord): string {
  const eligible = accounts.filter(a => isStashAwayStatementAccount(a, statement.anchor));
  const link = (a: InvestmentAccount) => a.stashAwayStatement?.portfolioName ?? a.stashAwayReportPortfolioName;
  const matches = eligible.filter(a => matchesName(link(a) ?? '', statement.portfolioName));
  if (matches.length) return matches.length === 1 ? matches[0].id : '';
  const exact = eligible.filter(a => !link(a) && matchesName(a.platformName, statement.portfolioName));
  return exact.length === 1 ? exact[0].id : '';
}

/** A recognizable broker alias is a suggestion, never an automatic selection. */
export function suggestStashAwayStatementAccount(
  accounts: readonly InvestmentAccount[], statement: StashAwayStatementRecord,
  assigned: ReadonlySet<string> = new Set(),
): string {
  const alias = (name: string) => normalize(name.toLowerCase()
    .replace(/^stash\s*away\b[\s:–—-]*/, '')
    .replace(/\s*\(stash\s*away\)$/, ''));
  const expected = alias(statement.portfolioName);
  if (!expected) return '';
  const matches = accounts.filter(a => !a.stashAwayStatement && !a.stashAwayReportPortfolioName &&
    alias(a.platformName) === expected && applyStashAwayStatement(accounts, a.id, statement).ok);
  return matches.length === 1 && !assigned.has(matches[0].id) ? matches[0].id : '';
}

/** Validate every selection against the current vault before returning any updates. */
export function applyStashAwayStatements(
  accounts: readonly InvestmentAccount[],
  picks: readonly StashAwayStatementPick[],
): BatchResult {
  if (picks.length > 40) return { ok: false, reason: 'invalid-statement', index: 40 };
  const seen = new Set<string>();
  let next = accounts;
  let saved = 0;
  let unchanged = 0;
  for (const [index, pick] of picks.entries()) {
    if (seen.has(pick.accountId)) return { ok: false, reason: 'duplicate-account', index };
    seen.add(pick.accountId);
    const result = applyStashAwayStatement(next, pick.accountId, pick.statement);
    if (!result.ok) {
      if (result.reason !== 'same-or-older') return { ...result, index };
      unchanged++;
    } else {
      next = result.accounts;
      saved++;
    }
  }
  return { ok: true, accounts: next, saved, unchanged };
}
