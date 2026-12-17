import type { InvestmentAccount, StashAwayStatementRecord } from '../domain/types';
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

  if (account.stashAwayStatement) {
    if (!matchesName(account.stashAwayStatement.portfolioName, portfolioName)) {
      return { ok: false, reason: 'different-portfolio' };
    }
    if (account.stashAwayStatement.anchor.asOf >= anchor.asOf) return { ok: false, reason: 'same-or-older' };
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
  return { ok: true, accounts: accounts.map(a => a.id === accountId ? { ...a, stashAwayStatement: record } : a) };
}
