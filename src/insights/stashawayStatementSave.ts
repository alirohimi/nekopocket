import type { InvestmentAccount, StashAwayStatementRecord } from '../domain/types';
import { verifiedMonthForAnchor, validStashAwayMonthSummary } from './stashawayMonthlyReport';
import { estimateStatementValue } from './statementValuation';

export type StatementSaveResult =
  | { ok: true; accounts: InvestmentAccount[] }
  | { ok: false; reason: 'invalid-account' | 'same-or-older' | 'different-portfolio' | 'invalid-statement' };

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
  if (existingMonth && (existingMonth.closingMyrCents !== monthly?.closingMyrCents || !newer)) {
    return { ok: false, reason: existingMonth.closingMyrCents !== monthly?.closingMyrCents ? 'invalid-statement' : 'same-or-older' };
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
