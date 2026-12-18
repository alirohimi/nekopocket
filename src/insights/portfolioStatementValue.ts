import type { Contribution, InvestmentAccount } from '../domain/types';
import type { PortfolioSummary } from '../ai/portfolio';
import type { PnlAccount } from './autoinvest';
import { dailyStashAwayEstimate, type PublicStashAwayMarket } from '../services/stashawayMarket';

export type DisplayPnlAccount = PnlAccount & { statementValuationDate?: string };
const DAY = 86_400_000;
const round = (n: number) => Math.round(n * 100) / 100;

function eligibleStatement(account: InvestmentAccount, base: string, contributions: readonly Contribution[]) {
  const statement = account.stashAwayStatement;
  if (!statement || statement.anchor.noDailyEstimate || account.accountType !== 'robo' || account.isSubView || (base !== 'MYR' && base !== 'USD')) return null;
  const exactDate = statement.anchor.asOf;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(exactDate)) return null;
  const utc = Date.parse(exactDate + 'T00:00:00Z');
  if (!Number.isFinite(utc) || new Date(utc).toISOString().slice(0, 10) !== exactDate) return null;
  const afterClose = Date.parse(exactDate + 'T00:00:00+08:00') + DAY;
  if (contributions.some(c => c.accountId === account.id && c.date >= afterClose && c.amountBase !== 0)) return null;
  return statement;
}

function adjustValue(row: PnlAccount, valueBase: number): PnlAccount {
  return {
    ...row, valueBase,
    pnlBase: row.capitalBase > 0 ? round(valueBase - row.capitalBase) : null,
    returnPct: row.capitalBase > 0 ? (valueBase - row.capitalBase) / row.capitalBase * 100 : null,
    costPnlBase: row.costBase > 0 ? round(valueBase - row.costBase) : null,
    costReturnPct: row.costBase > 0 ? (valueBase - row.costBase) / row.costBase * 100 : null,
  };
}

const brokerAmount = (account: InvestmentAccount) =>
  (account.brokerValueBase ?? 0) > 0 && Number.isFinite(account.brokerValueBase);

function newerManual(account: InvestmentAccount, date: string) {
  const timestamp = account.brokerValueAt;
  const start = Date.parse(date + 'T00:00:00+08:00');
  // A legacy broker snapshot without a date cannot safely be replaced.
  return brokerAmount(account) && (!timestamp || !Number.isFinite(timestamp) || timestamp >= start);
}

/** Display-only, per-account overlay. Aggregate account charts sum these rows;
 * it never writes the estimate into user balances or historical captures. */
export function withStatementAccountValues(
  rows: readonly PnlAccount[], base: string, contributions: readonly Contribution[],
  market: PublicStashAwayMarket | null, now: number,
): DisplayPnlAccount[] {
  if (!market || (base!=='MYR' && base!=='USD')) return [...rows];
  return rows.map(row=>{
    const {account}=row;
    const statement = eligibleStatement(account, base, contributions);
    if (!statement) return row;
    const result=dailyStashAwayEstimate(statement.anchor,market,now);
    const estimate=result.estimate;
    if (!estimate) return row;
    // A manual broker snapshot is preferable when it is at least as recent.
    if (newerManual(account, estimate.asOf)) return row;
    const fx=market.rates.find(rate=>rate.currency==='USD'&&rate.asOf===estimate.asOf);
    const valueBase=base==='MYR' ? estimate.valueMyr : round(estimate.valueMyr/(fx?.myrPerUnit??0));
    if (!Number.isFinite(valueBase) || valueBase<0) return row;
    return { ...adjustValue(row, valueBase), statementValuationDate: estimate.asOf };
  });
}


export type ValuationProvenance = {
  source: 'broker-statement' | 'market-estimate' | 'manual' | 'tracked';
  asOf: string | null;
  stale: boolean;
};
export type ValuedAccount = DisplayPnlAccount & { provenance: ValuationProvenance };
export type InvestmentValuation = { accounts: ValuedAccount[]; totalValueBase: number };

function dayInMalaysia(timestamp: number | undefined, now: number): string | null {
  if (timestamp == null || !Number.isFinite(timestamp) || timestamp <= 0 || timestamp > now) return null;
  return new Date(timestamp + 8 * 3_600_000).toISOString().slice(0, 10);
}

export function valuationLabel(value: ValuationProvenance): string {
  const name = {
    'broker-statement': 'Broker statement',
    'market-estimate': 'Market estimate',
    manual: 'Manual balance',
    tracked: 'Tracked value',
  }[value.source];
  return [name, value.asOf ?? 'date unavailable', value.stale ? 'may be stale' : ''].filter(Boolean).join(' · ');
}

/** The shared, display-only value used by Home, Portfolio, and Coach. */
export function selectInvestmentValuation(
  baseline: readonly PnlAccount[], holdings: PortfolioSummary | null, base: string,
  contributions: readonly Contribution[], market: PublicStashAwayMarket | null, now: number,
): InvestmentValuation {
  const byId = new Map(holdings?.byAccount.map(l => [l.account.id, l.lines]) ?? []);
  const accounts: ValuedAccount[] = withStatementAccountValues(baseline, base, contributions, market, now).map(row => {
    const { account } = row;
    if (row.statementValuationDate) {
      return { ...row, provenance: { source: 'market-estimate', asOf: row.statementValuationDate, stale: false } };
    }

    const statement = eligibleStatement(account, base, contributions);
    if (statement && !newerManual(account, statement.anchor.asOf)) {
      const divisor = base === 'USD' ? statement.statementUsdMyr ?? 0 : 1;
      const officialValue = statement.anchor.verifiedMyr / divisor;
      const statementTime = Date.parse(statement.anchor.asOf + 'T00:00:00+08:00');
      if (Number.isFinite(divisor) && divisor > 0 && Number.isFinite(officialValue) && officialValue >= 0 && statementTime <= now) {
        return { ...adjustValue(row, round(officialValue)),
          provenance: { source: 'broker-statement', asOf: statement.anchor.asOf, stale: now - statementTime >= DAY } };
      }
    }

    const hasBrokerValue = brokerAmount(account) && row.valueBase > 0;
    if (hasBrokerValue) {
      const date = dayInMalaysia(account.brokerValueAt, now);
      // Yield, reference FX and drift can change an entered balance. The
      // timestamp is the broker-anchor date, not a newly synced value.
      const adjusted = round(row.valueBase) !== round(account.brokerValueBase!);
      return { ...row, provenance: { source: adjusted ? 'market-estimate' : 'manual',
        asOf: date, stale: !date || now - account.brokerValueAt! >= DAY } };
    }

    const lines = byId.get(account.id) ?? [];
    const marks = lines.flatMap(line => {
      const q = line.quote;
      if (!line.ok || !q || !['yahoo', 'coingecko', 'cache'].includes(q.source)) return [];
      const date = dayInMalaysia(q.asOf, now);
      return date ? [{ date, recent: q.source !== 'cache' && now - q.asOf < DAY }] : [];
    });
    const earliest = marks.map(mark => mark.date).sort()[0] ?? null;
    const fallbackDate = lines.every(l => l.holding.assetClass === 'cash' || l.holding.assetClass === 'mmf')
      ? dayInMalaysia(account.lastUpdated, now) : null;
    return { ...row, provenance: { source: marks.length ? 'market-estimate' : fallbackDate ? 'manual' : 'tracked',
      asOf: earliest ?? fallbackDate,
      stale: marks.length > 0 ? marks.length !== lines.length || marks.some(m => !m.recent) : !fallbackDate } };
  });
  const totalValueBase = accounts.reduce((sum, row) => sum + (row.account.isSubView ? 0 : row.valueBase), 0);
  return { accounts, totalValueBase };
}
