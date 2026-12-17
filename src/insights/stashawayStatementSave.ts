import type { InvestmentAccount, StashAwayStatementRecord } from '../domain/types';
import { verifiedMonthForAnchor, validStashAwayMonthSummary } from './stashawayMonthlyReport';
import { estimateStatementValue } from './statementValuation';

export type StatementSaveResult =
  | { ok: true; accounts: InvestmentAccount[] }
  | { ok: false; reason: 'invalid-account' | 'same-or-older' | 'different-portfolio' | 'invalid-statement' };

const normalize = (s: string) => s.replace(/\s+/g, ' ').trim();
const matchesName = (a: string, b: string) => normalize(a).toLowerCase() === normalize(b).toLowerCase();

export function applyStashAwayStatement(
  accounts: readonly InvestmentAccount[],
  accountId: string,
  input: StashAwayStatementRecord,
): StatementSaveResult {
  const account = accounts.find(a => a.id === accountId);
  if (!account || account.accountType !== 'robo') return { ok: false, reason: 'invalid-account' };

  const portfolioName = normalize(input.portfolioName);
  const { anchor, statementUsdMyr } = input;
  // Reuse anchor validation without trying to value from placeholder prices.
  const validation = estimateStatementValue(anchor, { asOf: anchor.asOf, prices: [], rates: [] });
  if (!portfolioName || portfolioName.length > 160 || !Number.isFinite(statementUsdMyr) || statementUsdMyr <= 0 ||
    (!validation.estimate && validation.reason === 'invalid-statement') ||
    anchor.holdings.some(h => h.currency !== 'USD' || !/^[A-Z0-9.\-]{1,18}$/.test(h.securityId)) ||
    anchor.cash.some(c => c.currency !== 'USD')) return { ok: false, reason: 'invalid-statement' };

  const monthly = input.monthSummary === undefined ? undefined : verifiedMonthForAnchor(input.monthSummary, anchor);
  if (input.monthSummary !== undefined && !monthly) return { ok: false, reason: 'invalid-statement' };
  const current = account.stashAwayStatement;
  const newer = !current || current.anchor.asOf < anchor.asOf;
  if (current) {
    if (!matchesName(current.portfolioName, portfolioName)) {
      return { ok: false, reason: 'different-portfolio' };
    }
    if (!newer && !monthly) return { ok: false, reason: 'same-or-older' };
    if (current.anchor.asOf === anchor.asOf &&
      (current.anchor.verifiedMyr !== anchor.verifiedMyr || current.statementUsdMyr !== statementUsdMyr)) {
      return { ok: false, reason: 'invalid-statement' };
    }
  }

  const existing = Array.isArray(account.stashAwayMonthlyReports)
    ? account.stashAwayMonthlyReports.filter(validStashAwayMonthSummary) : [];
  const history = monthly ? [...existing, monthly]
    .sort((a, b) => b.month.localeCompare(a.month)).slice(0, 24) : undefined;
  if (monthly && (existing.some(m => m.month === monthly.month) || !history?.includes(monthly))) {
    return { ok: false, reason: 'same-or-older' };
  }

  // Project explicitly into the vault shape, without the file, raw PDF text,
  // or unrecognized fields, and keep all existing account values intact.
  const record: StashAwayStatementRecord = {
    portfolioName,
    statementUsdMyr,
    anchor: {
      asOf: anchor.asOf,
      verifiedMyr: anchor.verifiedMyr,
      holdings: anchor.holdings.map(({ securityId, units, currency }) => ({ securityId, units, currency })),
      cash: anchor.cash.map(({ currency, amount }) => ({ currency, amount })),
    },
  };
  return { ok: true, accounts: accounts.map(a => a.id === accountId ? {
    ...a, stashAwayStatement: newer ? record : current,
    ...(history ? { stashAwayMonthlyReports: history } : {}),
  } : a) };
}
